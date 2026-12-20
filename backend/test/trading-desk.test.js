"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const indicators = require("../services/indicators");
const { analyzeMarket, buildConsensus, listProfessors } = require("../services/tradingProfessors");

const build = closeAt => Array.from({ length: 80 }, (_, index) => {
    const close = closeAt(index);
    return { high: close + 1, low: close - 1, close };
});
const rising = build(index => 100 + index);
const falling = build(index => 200 - index);
const flat = Array.from({ length: 80 }, () => ({ high: 100, low: 100, close: 100 }));
const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance, actual + " is not near " + expected);

test("moving averages align with their input and stay null until they have enough data", () => {
    assert.deepEqual(indicators.sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
    assert.deepEqual(indicators.ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
    assert.deepEqual(indicators.ema([1, 2], 3), [null, null]);
    assert.throws(() => indicators.sma([1, 2, 3], 0), RangeError);
});

test("RSI follows Wilder's smoothing and handles one-sided and flat markets", () => {
    const wilder = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
    near(indicators.rsi(wilder, 14)[14], 70.46, 0.15);
    assert.equal(indicators.rsi(rising.map(c => c.close), 14).at(-1), 100);
    assert.equal(indicators.rsi(falling.map(c => c.close), 14).at(-1), 0);
    assert.equal(indicators.rsi(flat.map(c => c.close), 14).at(-1), 50);
    assert.equal(indicators.rsi([1, 2, 3], 14).every(value => value === null), true);
});

test("MACD, Bollinger, ATR, stochastic and drawdown produce the expected shapes and values", () => {
    const closes = rising.map(c => c.close);
    const macd = indicators.macd(closes);
    assert.equal(macd.histogram.findIndex(value => value !== null), 33);
    assert.ok(macd.line.at(-1) > 0);
    const constant = indicators.bollinger(flat.map(c => c.close), 20, 2);
    assert.equal(constant.percentB.at(-1), 0.5);
    assert.equal(constant.bandwidth.at(-1), 0);
    near(indicators.atr(rising, 14).at(-1), 2);
    assert.equal(indicators.stochastic(rising.map(c => ({ ...c, high: c.close })), 14, 3).k.at(-1), 100);
    near(indicators.maxDrawdown([100, 50, 75]), 0.5);
});

test("the professors read a rising market as bullish and publish structured signals", () => {
    const result = analyzeMarket({ symbol: " demo ", timeframe: "1h", candles: rising });
    assert.equal(result.symbol, "DEMO");
    assert.equal(result.mode, "research_only");
    assert.equal(result.consensus.stance, "bullish");
    assert.equal(result.signals.find(signal => signal.id === "trend").stance, "bullish");
    // A stretched RSI warns but does not turn a clean uptrend into a sell call.
    assert.equal(result.signals.find(signal => signal.id === "momentum").stance, "neutral");
    assert.equal(result.signals.find(signal => signal.id === "risk").stance, "neutral");
    assert.deepEqual(result.skipped.map(item => item.id), ["macro", "sentiment"]);
    for (const signal of result.signals) {
        assert.ok(["bullish", "bearish", "neutral"].includes(signal.stance));
        assert.ok(signal.confidence >= 0 && signal.confidence <= 1);
        assert.ok(signal.name.ar && signal.name.en && signal.rationale.length > 0);
        assert.ok(signal.rationale.every(line => line.ar && line.en));
    }
    const trend = result.signals.find(signal => signal.id === "trend");
    assert.ok(trend.invalidation < result.price);
    assert.ok(result.riskPlan.longStop < result.price && result.riskPlan.shortStop > result.price);
    assert.equal(result.chart.close.length, 80);
    assert.match(result.notice.ar, /ليس توصية/);
});

test("a falling market is bearish and a flat market has no directional view", () => {
    const down = analyzeMarket({ symbol: "DEMO", candles: falling });
    assert.equal(down.consensus.stance, "bearish");
    const trend = down.signals.find(signal => signal.id === "trend");
    assert.equal(trend.stance, "bearish");
    assert.ok(trend.invalidation > down.price);

    const still = analyzeMarket({ symbol: "DEMO", candles: flat });
    assert.equal(still.consensus.stance, "neutral");
    assert.equal(still.consensus.agreement, null);
    assert.ok(still.signals.every(signal => signal.stance === "neutral"));
    assert.ok(Number.isFinite(still.indicators.rsi14) && Number.isFinite(still.indicators.atrFraction));
});

test("supplied macro and sentiment scores join the desk and are strictly validated", () => {
    const result = analyzeMarket({ symbol: "DEMO", candles: rising, context: { macro: { score: -0.9, note: "Rates rising" }, sentiment: { score: 0.1 } } });
    const macro = result.signals.find(signal => signal.id === "macro");
    assert.equal(macro.stance, "bearish");
    assert.equal(macro.source, "supplied_context");
    assert.ok(macro.confidence <= 0.8);
    assert.equal(result.signals.find(signal => signal.id === "sentiment").stance, "neutral");
    assert.deepEqual(result.skipped, []);
    for (const context of [{ macro: { score: 2 } }, { macro: { score: "1" } }, { macro: { score: 0, extra: 1 } },
        { macro: { score: 0, note: "x".repeat(201) } }, { other: { score: 0 } }, []]) {
        assert.throws(() => analyzeMarket({ symbol: "DEMO", candles: rising, context }), RangeError);
    }
});

test("input is rejected unless it is a bounded, well-formed analysis request", () => {
    assert.throws(() => analyzeMarket({ symbol: "bad symbol!", candles: rising }), RangeError);
    assert.throws(() => analyzeMarket({ symbol: "DEMO", timeframe: "2d", candles: rising }), RangeError);
    assert.throws(() => analyzeMarket({ symbol: "DEMO", candles: rising.slice(0, 49) }), RangeError);
    assert.throws(() => analyzeMarket({ symbol: "DEMO", candles: rising, record: true }), RangeError);
    assert.throws(() => analyzeMarket(null), RangeError);
    const stamped = rising.map((candle, index) => ({ ...candle, time: new Date(Date.UTC(2026, 0, 1) + index * 3600000).toISOString() }));
    assert.equal(analyzeMarket({ symbol: "DEMO", candles: stamped }).asOf, stamped.at(-1).time);
    assert.throws(() => analyzeMarket({ symbol: "DEMO", candles: [...stamped].reverse() }), RangeError);
});

test("consensus weighs each professor by track record and flags strong disagreement", () => {
    const signals = [
        { id: "trend", stance: "bullish", confidence: 0.8 },
        { id: "momentum", stance: "bearish", confidence: 0.8 }
    ];
    const equal = buildConsensus(signals);
    assert.equal(equal.stance, "neutral");
    assert.equal(equal.conflict, true);
    const trusted = buildConsensus(signals, { momentum: 2, trend: 1 });
    assert.equal(trusted.stance, "bearish");
    assert.deepEqual(trusted.weightsUsed, { trend: 1, momentum: 2 });
    assert.equal(buildConsensus(signals, { trend: -5, momentum: Number.NaN }).weightsUsed.trend, 1);
    assert.equal(buildConsensus([]).stance, "neutral");
});

test("the professor directory lists every specialty and which ones need supplied scores", () => {
    const directory = listProfessors();
    assert.deepEqual(directory.map(item => item.id), ["trend", "momentum", "risk", "macro", "sentiment"]);
    assert.deepEqual(directory.filter(item => item.requiresContext).map(item => item.id), ["macro", "sentiment"]);
});
