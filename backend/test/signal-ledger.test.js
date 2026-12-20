"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { openSignalLedger, evaluateSignal, weightFor, minimumSettled } = require("../services/signalLedger");

const hour = 3600000;
const base = Date.UTC(2026, 0, 1);
const stamp = index => new Date(base + index * hour).toISOString();
const bars = (start, closes) => closes.map((close, offset) => ({ time: stamp(start + offset), high: close + 1, low: close - 1, close }));
const analysis = (overrides = {}) => ({
    asOf: stamp(0), symbol: "DEMO", timeframe: "1h", price: 100,
    signals: [{ id: "trend", stance: "bullish", confidence: 0.7, invalidation: 90, horizonBars: 2 }], ...overrides
});

test("a signal settles as a hit, a miss, an invalidation or stays waiting", () => {
    const bullish = { stance: "bullish", entryPrice: 100, invalidation: 95, horizonBars: 2 };
    const hit = evaluateSignal(bullish, bars(1, [102, 105]));
    assert.deepEqual({ hit: hit.hit, invalidated: hit.invalidated, exit: hit.exitPrice }, { hit: true, invalidated: false, exit: 105 });
    assert.equal(hit.returnFraction, 0.05);
    const stopped = evaluateSignal(bullish, bars(1, [96, 110]));
    assert.deepEqual({ hit: stopped.hit, invalidated: stopped.invalidated, exit: stopped.exitPrice }, { hit: false, invalidated: true, exit: 95 });
    assert.equal(evaluateSignal(bullish, bars(1, [101])), null);
    const bearish = evaluateSignal({ stance: "bearish", entryPrice: 100, invalidation: 108, horizonBars: 2 }, bars(1, [98, 96]));
    assert.equal(bearish.hit, true);
    assert.equal(bearish.returnFraction, 0.04);
    assert.equal(evaluateSignal({ ...bullish, invalidation: null }, bars(1, [80, 99])).invalidated, false);
});

test("recording keeps only directional signals once per bar and needs timestamps", () => {
    const ledger = openSignalLedger(":memory:");
    const neutral = { id: "risk", stance: "neutral", confidence: 0.4, invalidation: null, horizonBars: 5 };
    const both = analysis({ signals: [...analysis().signals, neutral] });
    assert.deepEqual(ledger.record(both), { recorded: 1 });
    assert.deepEqual(ledger.record(both), { recorded: 0 });
    assert.deepEqual(ledger.record(analysis({ asOf: stamp(1) })), { recorded: 1 });
    assert.throws(() => ledger.record(analysis({ asOf: null })), RangeError);
    ledger.close();
});

test("settlement uses only candles after the signal and leaves incomplete ones waiting", () => {
    const ledger = openSignalLedger(":memory:");
    ledger.record(analysis());
    assert.deepEqual(ledger.settle({ symbol: "demo", timeframe: "1h", candles: bars(-5, [50, 50, 50, 50, 50, 101]) }), { settled: 0, waiting: 1 });
    assert.deepEqual(ledger.settle({ symbol: "DEMO", timeframe: "4h", candles: bars(1, [103, 104]) }), { settled: 0, waiting: 0 });
    assert.deepEqual(ledger.settle({ symbol: "DEMO", timeframe: "1h", candles: bars(1, [103, 104]) }), { settled: 1, waiting: 0 });
    assert.deepEqual(ledger.settle({ symbol: "DEMO", timeframe: "1h", candles: bars(1, [103, 104]) }), { settled: 0, waiting: 0 });
    const [trend] = ledger.scorecard().professors;
    assert.deepEqual({ id: trend.id, settled: trend.settled, hits: trend.hits, hitRate: trend.hitRate, pending: trend.pending },
        { id: "trend", settled: 1, hits: 1, hitRate: 1, pending: 0 });
    assert.throws(() => ledger.settle({ symbol: "DEMO", candles: [{ high: 2, low: 1, close: 1.5 }] }), RangeError);
    assert.throws(() => ledger.settle({ symbol: "DEMO", candles: [] }), RangeError);
    assert.throws(() => ledger.settle({ symbol: "bad symbol!", candles: bars(1, [1]) }), RangeError);
    ledger.close();
});

test("a professor's weight stays neutral until enough signals settle and then follows its hit rate", () => {
    assert.equal(minimumSettled, 10);
    assert.equal(weightFor(9, 9), 1);
    assert.equal(weightFor(10, 8), 1.25);
    assert.equal(weightFor(10, 0), 0.583);
    const ledger = openSignalLedger(":memory:");
    for (let index = 0; index < 10; index++) {
        ledger.record(analysis({ symbol: "S" + index }));
        ledger.settle({ symbol: "S" + index, timeframe: "1h", candles: bars(1, index < 8 ? [105, 106] : [95, 94]) });
    }
    const [trend] = ledger.scorecard().professors;
    assert.equal(trend.settled, 10);
    assert.equal(trend.hitRate, 0.8);
    assert.equal(trend.weight, 1.25);
    assert.deepEqual(ledger.weights(), { trend: 1.25 });
    ledger.record(analysis({ asOf: stamp(50), signals: [{ id: "momentum", stance: "bearish", confidence: 0.5, invalidation: 110, horizonBars: 3 }] }));
    const momentum = ledger.scorecard().professors.find(item => item.id === "momentum");
    assert.deepEqual({ settled: momentum.settled, pending: momentum.pending, hitRate: momentum.hitRate, weight: momentum.weight },
        { settled: 0, pending: 1, hitRate: null, weight: 1 });
    ledger.close();
});

test("a file ledger is private, persists across openings and refuses a missing directory", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-ledger-test-"));
    try {
        const file = path.join(directory, "trading.sqlite");
        const first = openSignalLedger(file);
        first.record(analysis());
        first.close();
        assert.equal(fs.statSync(file).mode & 0o077, 0);
        const second = openSignalLedger(file);
        assert.equal(second.scorecard().professors[0].pending, 1);
        second.close();
        assert.throws(() => openSignalLedger(path.join(directory, "missing", "trading.sqlite")), /directory does not exist/);
    } finally {
        fs.rmSync(directory, { recursive: true });
    }
});
