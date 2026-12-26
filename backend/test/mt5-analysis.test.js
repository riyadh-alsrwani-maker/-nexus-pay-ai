"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { analyzeMt5 } = require("../services/mt5Analysis");
const { indicators, TRIGGERS } = require("../services/strategyLab");
const { simulate } = require("../public/academy/engine");

function bars(price = () => 100, length = 100) {
    return Array.from({ length }, (_, i) => {
        const close = price(i);
        return { time: (i + 1) * 3600, open: close, high: close + 1, low: close - 1, close, volume: 10 };
    });
}

test("flat H1 prices are neutral and the input is read only", () => {
    const input = Object.freeze(bars().map(Object.freeze));
    const { atr, ...result } = analyzeMt5(input);
    assert.ok(Math.abs(atr - 2) < 1e-12);
    assert.deepEqual(result, { channel: 0, reentry: 0, pullback: 0, rsi: 50, breakout: false, cross: null, bounce: false });
    assert.equal(analyzeMt5(bars(undefined, 300)).cross, false);
});

test("breakout and EMA cross use the last closed bar, RSI recovery is independent", () => {
    const jump = analyzeMt5(bars(i => i === 299 ? 110 : 100, 300));
    assert.equal(jump.breakout, true);
    assert.equal(jump.cross, true);
    assert.equal(jump.bounce, false);
    const recovery = analyzeMt5(bars(i => i === 299 ? 110 : 400 - i, 300));
    assert.equal(recovery.bounce, true);
    assert.equal(recovery.breakout, false);
    assert.equal(recovery.cross, false);
});

test("the EMA cross is withheld until 200 bars have warmed the averages up", () => {
    const jump = length => analyzeMt5(bars(i => i === length - 1 ? 110 : 100, length));
    for (const length of [100, 199]) {
        assert.equal(jump(length).cross, null);
        assert.equal(jump(length).breakout, true);
    }
    for (const length of [200, 300]) assert.equal(jump(length).cross, true);
});

test("a 300-bar window reports the same EMA crosses as the full history", () => {
    let crosses = 0;
    for (const seed of [101, 202, 303]) {
        const candles = simulate(1500, seed, 2500).map((bar, i) => ({ ...bar, time: (i + 1) * 3600 }));
        const full = indicators(candles);
        for (let i = 600; i < candles.length; i++) {
            const expected = TRIGGERS.cross.at(full, i);
            if (expected) crosses++;
            assert.equal(analyzeMt5(candles.slice(i - 299, i + 1)).cross, expected, `seed ${seed}, bar ${i}`);
        }
    }
    assert.ok(crosses >= 10, `only ${crosses} crosses were compared`);
});

test("refuses short, oversized, unordered, nonfinite or malformed feeds", () => {
    assert.throws(() => analyzeMt5(bars().slice(1)), RangeError);
    assert.throws(() => analyzeMt5(bars(undefined, 301)), RangeError);
    for (const change of [{ time: 3600 }, { low: 101 }, { high: 99 }, { close: NaN }, { volume: -1 }]) {
        const input = bars();
        Object.assign(input[40], change);
        assert.throws(() => analyzeMt5(input), RangeError);
    }
});

test("Donchian uses preceding highs and lows and requires a strict break", () => {
    for (const sign of [-1,1]) {
        assert.equal(analyzeMt5(bars(i => i === 99 ? 100 + sign : 100)).channel, 0);
        assert.equal(analyzeMt5(bars(i => i === 99 ? 100 + sign*2 : 100)).channel, sign);
    }
});

test("Bollinger reentry and trend resumption work in both directions", () => {
    for (const sign of [-1,1]) {
        const reversal = bars(i => i === 98 ? 100 - 10*sign : 100);
        assert.equal(analyzeMt5(reversal).reentry, sign);
        const retrace = bars(i => 200 + sign*(i === 98 ? 84 : i));
        assert.equal(analyzeMt5(retrace).pullback, sign);
        assert.equal(analyzeMt5(bars(i => 200 + sign*i)).pullback, 0);
    }
});
