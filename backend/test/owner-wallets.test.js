"use strict";

const assert = require("node:assert/strict");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { listWallets, validateAddress } = require("../services/ownerWallets");

const evm = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const eth = { asset: "ETH", network: "ETHEREUM", address: evm };
const bnb = { asset: "BNB", network: "BNB SMART CHAIN BEP20", address: evm };
const invalid = { asset: "BTC", network: "BITCOIN", address: "1BoatSLRHtKNngkdXEeobR76b53LETtpyU" };

test("wallet address validation checks encoding, checksum, and network pairing", () => {
    assert.equal(validateAddress("BTC", "BITCOIN", "1BoatSLRHtKNngkdXEeobR76b53LETtpyT").valid, true);
    assert.match(validateAddress(invalid.asset, invalid.network, invalid.address).reason, /checksum/i);
    assert.match(validateAddress("BTC", "BITCOIN", "mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn").reason, /version/i);
    assert.equal(validateAddress("USDT", "TRON TRC20", "T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb").valid, true);
    assert.equal(validateAddress("SOL", "SOLANA", "11111111111111111111111111111111").valid, true);
    assert.equal(validateAddress("SOL", "SOLANA", "11111111111111111111111111111110").valid, false);
    assert.equal(validateAddress("ETH", "ETHEREUM", evm).valid, true);
    assert.match(validateAddress("ETH", "ETHEREUM", evm.replace("5aA", "5AA")).reason, /EIP-55/);
    assert.equal(validateAddress("BNB", "ETHEREUM", evm).valid, false);
});

test("registry records validation separately from ownership and retrieves per-network balance snapshots", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "nexus-wallet-test-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const registryPath = join(dir, "registry.json");
    const snapshotPath = join(dir, "balances.json");
    const observedAt = "2026-01-02T03:04:05.000Z";
    writeFileSync(registryPath, JSON.stringify([eth, bnb, invalid]));
    writeFileSync(snapshotPath, JSON.stringify([
        { ...eth, amount: "3.25", observedAt },
        { ...bnb, amount: "0", observedAt },
        { ...invalid, amount: "5", observedAt },
        { ...eth, amount: "90", observedAt: "2026-01-01T03:04:05.000Z" }
    ]));

    const wallets = listWallets({ registryPath, snapshotPath });
    assert.deepEqual(wallets.map((wallet) => wallet.registrationStatus), ["registered", "registered", "rejected"]);
    assert.ok(wallets.every((wallet) => wallet.ownershipStatus === "unverified"));
    assert.equal(wallets[0].balance.amount, "3.25");
    assert.equal(wallets[1].balance.amount, "0");
    assert.equal(wallets[2].balance.status, "unavailable");
    assert.ok(listWallets({ registryPath, snapshotPath: null }).every((wallet) => wallet.balance.amount === null));
});
