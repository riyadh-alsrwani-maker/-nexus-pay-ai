"use strict";

// Reads a public Solana address: its balance and latest transactions. Only the two read methods below can be called; nothing here signs or sends.
const { readJson } = require("./boundedJson");
const { validateAddress } = require("./ownerWallets");
const METHODS = Object.freeze({ getBalance: address => [address, { commitment: "finalized" }], getSignaturesForAddress: address => [address, { limit: 8, commitment: "finalized" }] });
const CACHE_MS = 60_000, KEEP = 500;

const validSolana = address => validateAddress("SOL", "SOLANA", address).valid;
function solanaEndpoint(env = process.env) {
    try { const url = new URL(env.NEXUS_SOLANA_RPC_URL); return url.protocol === "https:" && !url.username ? url.href : null; } catch { return null; }
}
function createSolanaReader({ fetchImpl = globalThis.fetch, endpoint = solanaEndpoint(), clock = Date.now } = {}) {
    const cache = new Map();
    async function call(method, address) {
        const response = await fetchImpl(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: METHODS[method](address) }) });
        if (response.status !== 200) { await response.body?.cancel().catch(() => {}); throw new Error("Solana source unavailable"); }
        const body = await readJson(response, 256 * 1024); if (body?.error || body?.result === undefined) throw new Error("Solana source unavailable");
        return body.result;
    }
    // "connected" is said only after the network itself answered for this address.
    async function read(address) {
        if (!validSolana(address)) return { status: "invalid" };
        if (!endpoint) return { status: "no_source" };
        const known = cache.get(address); if (known && clock() - known.at < CACHE_MS) return known.pending;
        const at = clock(), pending = (async () => {
            try {
                const [balance, list] = await Promise.all([call("getBalance", address), call("getSignaturesForAddress", address)]);
                if (!Number.isSafeInteger(balance?.value) || !Array.isArray(list)) throw new Error("Unexpected answer");
                return { status: "connected", sol: balance.value / 1e9, observedAt: at, transactions: list.slice(0, 8).filter(x => typeof x?.signature === "string").map(x => ({ signature: x.signature.slice(0, 100), time: Number.isFinite(x.blockTime) ? x.blockTime * 1000 : null, failed: x.err != null })) };
            } catch { return { status: "unavailable" }; }
        })();
        if (cache.size >= KEEP) cache.delete(cache.keys().next().value);
        cache.set(address, { at, pending }); return pending;
    }
    return { read };
}
module.exports = { createSolanaReader, solanaEndpoint, validSolana };
