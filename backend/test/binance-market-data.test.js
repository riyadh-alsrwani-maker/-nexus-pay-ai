"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { fetchKlines, UpstreamError, marketDataEnabled } = require("../services/binanceMarketData");

const hour = 3_600_000;
function rows(n, start = 0) {
    return Array.from({ length: n }, (_, i) => {
        const t = start + i * hour;
        const c = 100 + i;
        return [t, String(c - 0.5), String(c + 1), String(c - 1), String(c), "12.5", t + hour - 1];
    });
}
const reply = (status, body) => async () => new Response(JSON.stringify(body), { status });

test("parses closed candles and drops the unfinished one", async () => {
    const data = rows(301);
    const now = () => data[299][6] + 1; // last row not closed yet
    const result = await fetchKlines({ symbol: "btcusdt", interval: "1h", limit: 300 }, { fetchImpl: reply(200, data), now });
    assert.equal(result.symbol, "BTCUSDT");
    assert.equal(result.candles.length, 300);
    assert.deepEqual(result.candles[0], { time: new Date(0).toISOString(), open: 99.5, high: 101, low: 99, close: 100, volume: 12.5 });
});

test("validates input before any request", async () => {
    let called = false;
    const fetchImpl = async () => { called = true; };
    await assert.rejects(fetchKlines({ symbol: "BTC/USDT" }, { fetchImpl }), RangeError);
    await assert.rejects(fetchKlines({ symbol: "BTCUSDT", interval: "1m" }, { fetchImpl }), RangeError);
    await assert.rejects(fetchKlines({ symbol: "BTCUSDT", limit: 10 }, { fetchImpl }), RangeError);
    assert.equal(called, false);
});

test("maps upstream failures", async () => {
    await assert.rejects(fetchKlines({ symbol: "NOPEUSDT" }, { fetchImpl: reply(400, {}) }), RangeError);
    await assert.rejects(fetchKlines({ symbol: "BTCUSDT" }, { fetchImpl: reply(503, {}) }), UpstreamError);
    await assert.rejects(fetchKlines({ symbol: "BTCUSDT" }, { fetchImpl: reply(200, { bad: true }) }), UpstreamError);
    await assert.rejects(fetchKlines({ symbol: "BTCUSDT" }, { fetchImpl: async () => { throw new Error("offline"); } }), UpstreamError);
});

test("market data is opt-in", () => {
    assert.equal(marketDataEnabled({}), false);
    assert.equal(marketDataEnabled({ NEXUS_MARKET_DATA_ENABLED: "true" }), true);
});
