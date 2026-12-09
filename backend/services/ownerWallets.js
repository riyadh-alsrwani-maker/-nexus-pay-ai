"use strict";

const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const base58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const supportedNetworks = new Map([
    ["USDT", "TRON TRC20"],
    ["BTC", "BITCOIN"],
    ["BNB", "BNB SMART CHAIN BEP20"],
    ["ETH", "ETHEREUM"],
    ["SOL", "SOLANA"]
]);
const roundConstants = [
    0x1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n,
    0x808bn, 0x80000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x8an, 0x88n, 0x80008009n, 0x8000000an,
    0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x80000001n, 0x8000000080008008n
];
const laneRotations = [
    0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43,
    25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14
];

function rotate(word, shift) {
    const bits = BigInt(shift);
    return BigInt.asUintN(64, (word << bits) | (word >> (64n - bits)));
}

// EIP-55 hashes exactly 40 ASCII hex digits with Keccak-256 padding.
function checksumHash(hex) {
    const block = Buffer.alloc(136);
    block.write(hex, "ascii");
    block[hex.length] = 0x01;
    block[135] = 0x80;
    const state = Array(25).fill(0n);
    for (let i = 0; i < 17; i++) state[i] = block.readBigUInt64LE(i * 8);
    for (const round of roundConstants) {
        const parity = Array.from({ length: 5 }, (_, x) =>
            state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20]);
        const permuted = Array(25);
        for (let y = 0; y < 5; y++) {
            for (let x = 0; x < 5; x++) {
                const i = x + 5 * y;
                const lane = state[i] ^ parity[(x + 4) % 5] ^ rotate(parity[(x + 1) % 5], 1);
                permuted[y + 5 * ((2 * x + 3 * y) % 5)] = rotate(lane, laneRotations[i]);
            }
        }
        for (let y = 0; y < 5; y++) {
            const row = 5 * y;
            for (let x = 0; x < 5; x++) {
                state[row + x] = permuted[row + x] ^
                    (~permuted[row + (x + 1) % 5] & permuted[row + (x + 2) % 5]);
            }
        }
        state[0] ^= round;
    }
    const hash = Buffer.alloc(32);
    for (let i = 0; i < 4; i++) hash.writeBigUInt64LE(state[i], i * 8);
    return hash.toString("hex");
}

function decodeBase58(address) {
    let value = 0n;
    for (const char of address) {
        const digit = base58.indexOf(char);
        if (digit < 0) return null;
        value = value * 58n + BigInt(digit);
    }
    let hex = value.toString(16);
    if (hex.length % 2) hex = "0" + hex;
    const leadingZeros = address.match(/^1*/)[0].length;
    return Buffer.concat([
        Buffer.alloc(leadingZeros),
        value === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex")
    ]);
}

function hash256(bytes) {
    return createHash("sha256").update(bytes).digest();
}

function validateAddress(asset, network, address) {
    const failure = (reason) => ({ valid: false, reason });
    if (!supportedNetworks.has(asset) || supportedNetworks.get(asset) !== network) {
        return failure("Unsupported asset and network combination");
    }
    if (typeof address !== "string" || address.length < 1 || address.length > 64) {
        return failure("Invalid address length");
    }
    if (asset === "ETH" || asset === "BNB") {
        if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return failure("Expected 20-byte hexadecimal EVM address");
        const hex = address.slice(2);
        const lower = hex.toLowerCase();
        if (hex !== lower && hex !== hex.toUpperCase()) {
            const hash = checksumHash(lower);
            const expected = Array.from(lower, (char, i) =>
                Number.parseInt(hash[i], 16) >= 8 ? char.toUpperCase() : char).join("");
            if (hex !== expected) return failure("Invalid EIP-55 checksum");
        }
    } else {
        const decoded = decodeBase58(address);
        if (!decoded) return failure("Invalid Base58 encoding");
        if (asset === "SOL") {
            if (decoded.length !== 32) return failure("Expected a 32-byte Solana address");
        } else {
            if (decoded.length !== 25) return failure("Invalid Base58Check address length");
            const versions = asset === "BTC" ? [0x00, 0x05] : [0x41];
            if (!versions.includes(decoded[0])) return failure("Address version does not match the configured network");
            const expected = hash256(hash256(decoded.subarray(0, 21))).subarray(0, 4);
            if (!expected.equals(decoded.subarray(21))) return failure("Invalid Base58Check checksum");
        }
    }
    return { valid: true, reason: null };
}

function readRows(path, optional = false) {
    if (!path) return [];
    try {
        const rows = JSON.parse(readFileSync(path, "utf8"));
        if (!Array.isArray(rows)) throw new Error("Expected an array");
        return rows;
    } catch (error) {
        if (optional && error.code === "ENOENT") return [];
        throw new Error("Unable to read wallet data");
    }
}

function walletKey({ asset, network, address }) {
    return JSON.stringify([asset, network, address]);
}

function listWallets({
    registryPath = process.env.NEXUS_OWNER_WALLET_REGISTRY || join(__dirname, "..", ".env.owner-wallets.json"),
    snapshotPath = process.env.NEXUS_WALLET_BALANCE_SNAPSHOT
} = {}) {
    const registry = readRows(registryPath, !process.env.NEXUS_OWNER_WALLET_REGISTRY);
    const balances = new Map();
    try {
        for (const entry of readRows(snapshotPath)) {
            if (!entry || typeof entry.amount !== "string" || !/^\d+(\.\d+)?$/.test(entry.amount) ||
                typeof entry.observedAt !== "string" || !Number.isFinite(Date.parse(entry.observedAt))) continue;
            const key = walletKey(entry);
            const previous = balances.get(key);
            if (!previous || Date.parse(entry.observedAt) > Date.parse(previous.observedAt)) balances.set(key, entry);
        }
    } catch {
        // The registry remains readable if the balance source is unavailable.
    }
    return registry.map((entry) => {
        const { asset, network, address } = entry || {};
        const addressValidation = validateAddress(asset, network, address);
        const snapshot = addressValidation.valid && balances.get(walletKey(entry));
        return {
            asset,
            network,
            address,
            registrationStatus: addressValidation.valid ? "registered" : "rejected",
            addressValidation,
            ownershipStatus: "unverified",
            balance: snapshot
                ? { status: "available", amount: snapshot.amount, observedAt: snapshot.observedAt }
                : { status: "unavailable", amount: null, observedAt: null }
        };
    });
}

module.exports = { listWallets, validateAddress };
