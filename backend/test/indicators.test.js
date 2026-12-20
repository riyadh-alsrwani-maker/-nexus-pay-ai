"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { analyzeTechnicals, rsi, sma, ema, macd, bollinger } = require("../services/indicators");

function series(n, fn, volume = true) {
    return Array.from({ length: n }, (_, i) => {
        const close = fn(i);
        return { open: close, high: close * 1.005, low: close * 0.995, close, ...(volume ? { volume: 1000 + i } : {}) };
    });
}

test("sma and ema basics", () => {
    assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
    const e = ema([2, 2, 2, 2, 2], 3);
    assert.deepEqual(e, [null, null, 2, 2, 2]);
});

test("Wilder RSI is 100 for a strictly rising series and 0 for a falling one", () => {
    const up = Array.from({ length: 40 }, (_, i) => 100 + i);
    const down = Array.from({ length: 40 }, (_, i) => 200 - i);
    assert.equal(rsi(up).at(-1), 100);
    assert.equal(rsi(down).at(-1), 0);
    assert.equal(rsi(Array(40).fill(5)).at(-1), 50);
});

test("MACD histogram is positive in an accelerating uptrend", () => {
    const closes = Array.from({ length: 100 }, (_, i) => 100 * 1.01 ** i);
    assert.ok(macd(closes).histogram.at(-1) > 0);
});

test("Bollinger %B is 0.5 on a flat series", () => {
    assert.equal(bollinger(Array(30).fill(10)).percentB.at(-1), 0.5);
});

test("uptrend is classified as trending up with bullish confluence", () => {
    const result = analyzeTechnicals(series(250, i => 100 * 1.004 ** i));
    assert.equal(result.regime, "trending_up");
    assert.equal(result.confluence.bias, "bullish");
    assert.equal(result.indicators.supertrend.direction, "up");
    assert.ok(result.indicators.adx14.adx > 25);
    assert.equal(result.mode, "research_only");
});

test("downtrend gives bearish confluence", () => {
    const result = analyzeTechnicals(series(250, i => 500 * 0.996 ** i));
    assert.equal(result.regime, "trending_down");
    assert.equal(result.confluence.bias, "bearish");
});

test("volume indicators are omitted without volume", () => {
    const result = analyzeTechnicals(series(120, i => 100 + Math.sin(i / 5) * 3, false));
    assert.equal(result.volumeAvailable, false);
    assert.equal(result.indicators.obv, null);
    assert.equal(result.indicators.vwap20, null);
    assert.ok(result.confluence.score >= -100 && result.confluence.score <= 100);
});

test("rejects invalid candles", () => {
    assert.throws(() => analyzeTechnicals(series(10, () => 1)), RangeError);
    const bad = series(80, () => 10);
    bad[5].close = 20;
    assert.throws(() => analyzeTechnicals(bad), RangeError);
});
