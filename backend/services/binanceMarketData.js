"use strict";

// Public, read-only crypto market data (no API key, no orders).
// Uses Binance's market-data-only host. Unfinished candles are dropped so indicators never repaint.

const { readJson } = require("./boundedJson");

const BASE_URL = "https://data-api.binance.vision/api/v3/klines";
const INTERVALS = new Set(["15m", "1h", "4h", "1d"]);

class UpstreamError extends Error {}

function marketDataEnabled(env = process.env) {
    return env.NEXUS_MARKET_DATA_ENABLED === "true";
}

// Exchanges forbid showing their prices to other people without written consent. Enabling the data only feeds the owner's own room;
// visitors see real prices once the owner states that display is licensed.
function marketDisplayLicensed(env = process.env) {
    return marketDataEnabled(env) && env.NEXUS_MARKET_DISPLAY_LICENSED === "true";
}

async function fetchKlines({ symbol, interval = "1h", limit = 300 } = {}, { fetchImpl = globalThis.fetch, now = Date.now } = {}) {
    const pair = typeof symbol === "string" ? symbol.trim().toUpperCase() : "";
    if (!/^[A-Z0-9]{5,20}$/.test(pair)) throw new RangeError("Use a Binance spot symbol such as BTCUSDT");
    if (!INTERVALS.has(interval)) throw new RangeError("Interval must be one of 15m, 1h, 4h, 1d");
    if (!Number.isInteger(limit) || limit < 60 || limit > 999) throw new RangeError("Limit must be 60–999 candles");

    const url = new URL(BASE_URL);
    url.search = new URLSearchParams({ symbol: pair, interval, limit: String(limit + 1) }).toString();
    let response;
    try {
        response = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    } catch {
        throw new UpstreamError("Market data unavailable");
    }
    if (response.status === 400) {
        await response.body?.cancel().catch(() => {});
        throw new RangeError("Unknown symbol");
    }
    if (response.status !== 200) {
        await response.body?.cancel().catch(() => {});
        throw new UpstreamError("Market data unavailable");
    }
    const rows = await readJson(response, 1024 * 1024).catch(() => { throw new UpstreamError("Invalid market data"); });
    if (!Array.isArray(rows)) throw new UpstreamError("Invalid market data");

    const current = now();
    const candles = [];
    for (const row of rows) {
        if (!Array.isArray(row) || row.length < 7) throw new UpstreamError("Invalid market data");
        const [openTime, open, high, low, close, volume, closeTime] = row;
        if (!Number.isFinite(closeTime) || closeTime > current) continue; // unfinished candle
        const candle = { time: new Date(openTime).toISOString(), open: Number(open), high: Number(high),
            low: Number(low), close: Number(close), volume: Number(volume) };
        if (![candle.open, candle.high, candle.low, candle.close, candle.volume].every(Number.isFinite)) {
            throw new UpstreamError("Invalid market data");
        }
        candles.push(candle);
    }
    return { source: "binance_public_market_data", symbol: pair, interval, retrievedAt: new Date(current).toISOString(),
        candles: candles.slice(-limit) };
}

module.exports = { fetchKlines, marketDataEnabled, marketDisplayLicensed, UpstreamError, INTERVALS };
