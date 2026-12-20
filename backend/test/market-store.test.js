"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openMarketStore, keepPerSeries } = require("../services/marketStore");

const hour = 3600000;
const clock = { time: Date.UTC(2026, 0, 10, 12, 0, 5) };
const open = () => openMarketStore(":memory:", { now: () => clock.time });
// Candles opened at 12:00 UTC minus n hours: all closed by 12:00:05.
const bar = (hoursAgo, close = 1.1) => ({ time: Date.UTC(2026, 0, 10, 12) - hoursAgo * hour, open: close - 0.001, high: close + 0.002, low: close - 0.002, close, volume: 100 });
const series = (count, first = count) => Array.from({ length: count }, (_, index) => bar(first - index));

test("closed candles are stored once per time, updated in place and returned in order", () => {
    const store = open();
    assert.deepEqual(store.ingest({ symbol: " eurusd ", timeframe: "1h", candles: series(60) }), { symbol: "EURUSD", timeframe: "1h", stored: 60, lastTime: "2026-01-10T11:00:00.000Z" });
    store.ingest({ symbol: "EURUSD", timeframe: "1h", candles: [bar(1, 1.2345)] });
    const result = store.candles({ symbol: "EURUSD", timeframe: "1h", limit: 50 });
    assert.equal(result.count, 50);
    assert.equal(result.candles.at(-1).close, 1.2345);
    assert.equal(result.candles.at(-1).time, "2026-01-10T11:00:00.000Z");
    assert.ok(result.candles.every((candle, index, all) => index === 0 || candle.time > all[index - 1].time));
    assert.equal(store.candles({ symbol: "EURUSD", timeframe: "1h" }).count, 60);
    store.close();
});

test("a candle that is still forming, or in the future, is refused", () => {
    const store = open();
    assert.throws(() => store.ingest({ symbol: "EURUSD", timeframe: "1h", candles: [{ ...bar(0) }] }), /still forming/);
    assert.throws(() => store.ingest({ symbol: "EURUSD", timeframe: "4h", candles: [bar(2)] }), /still forming/);
    assert.equal(store.ingest({ symbol: "EURUSD", timeframe: "4h", candles: [bar(4)] }).stored, 1);
    // A bar that closes within the one-minute clock tolerance is accepted; two minutes early is not.
    const saved = clock.time;
    clock.time = Date.UTC(2026, 0, 10, 11, 59, 30);
    assert.equal(store.ingest({ symbol: "EURUSD", timeframe: "1h", candles: [bar(1)] }).stored, 1);
    clock.time = Date.UTC(2026, 0, 10, 11, 58, 0);
    assert.throws(() => store.ingest({ symbol: "EURUSD", timeframe: "1h", candles: [bar(1)] }), /still forming/);
    clock.time = saved;
    store.close();
});

test("malformed candles are rejected before anything is stored", () => {
    const store = open();
    const push = candles => () => store.ingest({ symbol: "EURUSD", timeframe: "1h", candles });
    assert.throws(push([bar(2), bar(3)]), /increasing/);
    assert.throws(push([bar(2), bar(2)]), /increasing/);
    assert.throws(push([{ ...bar(2), high: 1 }]), /Invalid prices/);
    assert.throws(push([{ ...bar(2), low: 5 }]), /Invalid prices/);
    assert.throws(push([{ ...bar(2), close: -1 }]), /Invalid prices/);
    assert.throws(push([{ ...bar(2), open: Number.NaN }]), /Invalid prices/);
    assert.throws(push([{ ...bar(2), volume: -1 }]), /volume/);
    assert.throws(push([{ ...bar(2), time: 1.5 }]), /increasing/);
    assert.throws(push([]), /1–250/);
    assert.throws(push(series(251, 300)), /1–250/);
    assert.throws(push("nope"), /1–250/);
    assert.throws(() => store.ingest({ symbol: "bad symbol!", timeframe: "1h", candles: [bar(2)] }), RangeError);
    assert.throws(() => store.ingest({ symbol: "EURUSD", timeframe: "2h", candles: [bar(2)] }), RangeError);
    assert.throws(push([bar(3), { ...bar(2), high: 0.5 }]), RangeError);
    assert.deepEqual(store.symbols(), []);
    store.close();
});

test("each series keeps only its newest candles and the number of series is bounded", () => {
    const store = openMarketStore(":memory:", { now: () => Date.UTC(2026, 6, 1) });
    const old = Date.UTC(2026, 0, 1);
    for (let batch = 0; batch < 5; batch++) {
        store.ingest({ symbol: "EURUSD", timeframe: "1h", candles: Array.from({ length: 250 }, (_, index) => {
            const time = old + (batch * 250 + index) * hour;
            return { time, open: 1, high: 1.1, low: 0.9, close: 1.05, volume: 1 };
        }) });
    }
    const [row] = store.symbols();
    assert.equal(row.count, keepPerSeries);
    assert.equal(store.candles({ symbol: "EURUSD", timeframe: "1h", limit: 1 }).candles[0].time, new Date(old + 1249 * hour).toISOString());
    const symbols = Array.from({ length: 60 }, (_, index) => "S" + index);
    for (const symbol of symbols.slice(0, 59)) store.ingest({ symbol, timeframe: "1h", candles: [{ time: old, open: 1, high: 1, low: 1, close: 1, volume: 0 }] });
    assert.throws(() => store.ingest({ symbol: "ONEMORE", timeframe: "1h", candles: [{ time: old, open: 1, high: 1, low: 1, close: 1, volume: 0 }] }), /Too many/);
    assert.equal(store.ingest({ symbol: "S0", timeframe: "1h", candles: [{ time: old + hour, open: 1, high: 1, low: 1, close: 1, volume: 0 }] }).stored, 1);
    store.close();
});

test("staleness is reported against the timeframe, and unknown series are stale and empty", () => {
    const store = open();
    store.ingest({ symbol: "EURUSD", timeframe: "1h", candles: [bar(1)] });
    let result = store.candles({ symbol: "EURUSD", timeframe: "1h" });
    assert.deepEqual({ stale: result.stale, age: result.ageMinutes }, { stale: false, age: 0 });
    clock.time += 1.5 * hour;
    result = store.candles({ symbol: "EURUSD", timeframe: "1h" });
    assert.deepEqual({ stale: result.stale, age: result.ageMinutes }, { stale: false, age: 90 });
    clock.time += hour;
    assert.equal(store.candles({ symbol: "EURUSD", timeframe: "1h" }).stale, true);
    assert.equal(store.symbols()[0].stale, true);
    const none = store.candles({ symbol: "GBPUSD", timeframe: "1h" });
    assert.deepEqual({ count: none.count, stale: none.stale, age: none.ageMinutes }, { count: 0, stale: true, age: null });
    assert.throws(() => store.candles({ symbol: "EURUSD", timeframe: "1h", limit: 0 }), RangeError);
    assert.throws(() => store.candles({ symbol: "EURUSD", timeframe: "1h", limit: 251 }), RangeError);
    clock.time = Date.UTC(2026, 0, 10, 12, 0, 5);
    store.close();
});
