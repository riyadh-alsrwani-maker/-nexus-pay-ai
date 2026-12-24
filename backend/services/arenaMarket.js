"use strict";

// Public OKX prices for the arena: every USDT pair with its bid, ask, daily volume and listing date. No key, no orders.
const { readJson } = require("./boundedJson");
const { okxBase, fetchCandles } = require("./okxMarketData");
const NOT_COINS = /^(USDC|DAI|TUSD|FDUSD|USDE|USDG|PYUSD|USD1|RLUSD|EURC|EURT|XAUT|PAXG|USDP|BUSD|USDD|USDS)-/;

async function get(path, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
    const response = await fetchImpl(okxBase(env) + path, { redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (response.status !== 200) { await response.body?.cancel().catch(() => {}); throw Object.assign(new Error("OKX market data unavailable"), { detail: "HTTP " + response.status }); }
    const body = await readJson(response, 4 * 1024 * 1024);
    if (body?.code !== "0" || !Array.isArray(body.data)) throw new Error("OKX market data unavailable");
    return body.data;
}
async function fetchCoins(options) {
    const [tickers, listed] = await Promise.all([get("/api/v5/market/tickers?instType=SPOT", options), get("/api/v5/public/instruments?instType=SPOT", options)]);
    const born = new Map(listed.filter(row => row.state === "live").map(row => [row.instId, Number(row.listTime)]));
    return tickers.filter(row => /^[A-Z0-9]{2,12}-USDT$/.test(row.instId) && !NOT_COINS.test(row.instId) && born.has(row.instId))
        .map(row => ({ id: row.instId, bid: Number(row.bidPx), ask: Number(row.askPx), volume: Number(row.volCcy24h), change: Number(row.last) / Number(row.open24h) - 1, listed: born.get(row.instId), time: Number(row.ts) || 0 }))
        .filter(c => c.bid > 0 && c.ask >= c.bid && Number.isFinite(c.volume) && Number.isFinite(c.change));
}
// A handful of named markets, one small request each: light enough to ask every minute. One missing market does not hide the others.
async function fetchQuotes(ids, options) {
    const answers = await Promise.allSettled(ids.map(async id => {
        const [row] = await get("/api/v5/market/ticker?instId=" + id, options), quote = { id, bid: Number(row?.bidPx), ask: Number(row?.askPx), volume: Number(row?.volCcy24h), change: Number(row?.last) / Number(row?.open24h) - 1, time: Number(row?.ts) || 0 };
        if (row?.instId !== id || !(quote.bid > 0) || !(quote.ask >= quote.bid) || !Number.isFinite(quote.volume) || !Number.isFinite(quote.change)) throw new Error("Invalid OKX market data");
        return quote;
    })), good = answers.filter(a => a.status === "fulfilled").map(a => a.value);
    if (!good.length) throw answers[0].reason;
    return good;
}
module.exports = { fetchQuotes, fetchCoins, fetchCandles };
