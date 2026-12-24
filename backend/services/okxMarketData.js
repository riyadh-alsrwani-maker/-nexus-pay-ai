"use strict";

// Public, read-only OKX candles (no API key). Unfinished candles never reach the indicators; only the open of the one now
// forming is returned beside them.
const { readJson } = require("./boundedJson");

const BARS = Object.freeze({ "5m": "5m", "1h": "1H", "4h": "4H", "1d": "1Dutc" });
const PAGE = 300;

function okxBase(env = process.env) {
    try {
        const url = new URL(env.NEXUS_OKX_BASE_URL || "https://www.okx.com");
        if (url.protocol === "https:" && /(^|\.)okx\.com$/.test(url.hostname) && !url.username) return url.origin;
    } catch { /* fall through */ }
    throw new RangeError("NEXUS_OKX_BASE_URL must be an https okx.com address");
}

async function fetchCandles({ symbol, interval = "1h", limit = 500 } = {}, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
    if (!/^[A-Z0-9]{2,12}-USDT$/.test(symbol ?? "") || !Object.hasOwn(BARS, interval) || !Number.isInteger(limit) || limit < 1 || limit > 1200) throw new RangeError("Unknown market, interval or limit");
    const rows = new Map();
    let after = "", forming = null;
    for (let page = 0; page < Math.ceil((limit + 1) / PAGE) + 1 && rows.size < limit; page++) {
        const query = new URLSearchParams({ instId: symbol, bar: BARS[interval], limit: String(PAGE), ...(after ? { after } : {}) });
        const response = await fetchImpl(`${okxBase(env)}/api/v5/market/${after ? "history-candles" : "candles"}?${query}`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
        if (response.status !== 200) { await response.body?.cancel().catch(() => {}); throw Object.assign(new Error("OKX market data unavailable"), { detail: "HTTP " + response.status }); }
        const body = await readJson(response, 1024 * 1024);
        if (body?.code !== "0" || !Array.isArray(body.data)) throw new Error("OKX market data unavailable");
        if (!body.data.length) break;
        for (const row of body.data) { // newest first: [ts, open, high, low, close, volume, …, confirm]
            const [ts, open, high, low, close, volume] = row.map(Number);
            if (![ts, open, high, low, close, volume].every(Number.isFinite)) throw new Error("Invalid OKX market data");
            const candle = { time: new Date(ts).toISOString(), open, high, low, close, volume };
            if (row.at(-1) === "1") rows.set(ts, candle); else if (!forming) forming = { time: candle.time, open };
        }
        const oldest = String(Math.min(...body.data.map(row => Number(row[0]))));
        if (oldest === after) break;
        after = oldest;
    }
    const candles = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c).slice(-limit);
    return { source: "okx_public_market_data", symbol, interval, candles, forming };
}

module.exports = { fetchCandles, okxBase };
