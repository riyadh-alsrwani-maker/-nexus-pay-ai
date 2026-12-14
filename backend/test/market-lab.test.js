"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { runMarketLab } = require("../services/marketLab");

const candlesFor = prices => prices.map(close => ({ high: close, low: close, close }));
const flat = candlesFor(Array(50).fill(100));
const rising = candlesFor(Array.from({ length: 50 }, (_, index) => 100 + index));

test("combines bounded historical replay, market scanning and separate hypothetical risk and paper calculations", () => {
    const result = runMarketLab({
        series: [{ symbol: " demo/one ", candles: rising }, { symbol: "DEMO.TWO", candles: flat }],
        horizon: 5,
        scenario: { startingCapital: 1000, dailyLoss: 25, riskFraction: 0.01, dailyLossLimit: 0.025 },
        paper: { side: "sell", capital: 1000, entryPrice: 10, exitPrice: 8, stopPrice: 11, quantity: 3 }
    });
    assert.equal(result.mode, "research_only");
    assert.equal(result.basis, "submitted_historical_candles");
    assert.equal(result.observationsPerScenario, 5);
    assert.deepEqual(result.markets.map(market => market.symbol), ["DEMO/ONE", "DEMO.TWO"]);
    const [one, two] = result.markets;
    assert.equal(one.analysis.indicators.rsi14, 100);
    assert.equal(one.scanner.emaRelation, "above");
    assert.equal(one.scenario.method, "historical_replay");
    assert.equal(one.scenario.windows, 45);
    assert.ok(one.scenario.observations[0].illustrativePrice < one.scenario.observations[2].illustrativePrice);
    assert.ok(one.scenario.observations.every(observation => observation.illustrativePrice > one.analysis.price));
    assert.deepEqual(two.scenario.observations.map(observation => observation.illustrativePrice), [100, 100, 100]);
    assert.equal(two.scanner.historicalAtrFraction, 0);
    assert.deepEqual(result.risk, { hypotheticalRiskAmount: 10, dailyLossFraction: 0.025, lossLimitReached: true });
    assert.equal(result.paper.mode, "paper");
    assert.equal(result.paper.estimatedPnlBeforeCosts, 6);
    assert.equal(result.paper.riskLimitPassed, true);
});

test("rejects invalid candles, duplicates, horizons, timestamps, risk and paper inputs", () => {
    const series = [{ symbol: "DEMO", candles: flat }];
    const dated = flat.map((candle, index) => ({ ...candle, time: new Date(Date.UTC(2000, 0, 1 + index)).toISOString() }));
    const inputFor = candles => ({ series: [{ symbol: "DEMO", candles }] });
    assert.equal(runMarketLab(inputFor(dated)).markets[0].analysis.timeline, "explicit_utc");
    assert.equal(runMarketLab({ series }).markets[0].analysis.timeline, "submitted_order");
    assert.equal(runMarketLab({ series }).paper, null);
    assert.equal(runMarketLab({ series }).risk, null);
    for (const input of [
        { series: [] },
        { series: Array.from({ length: 7 }, (_, index) => ({ symbol: String(index), candles: flat })) },
        { series: [...series, { ...series[0], symbol: "demo" }] },
        { series, horizon: 11 },
        { series, scenario: {} },
        { series, paper: {} },
        inputFor(flat.slice(1)),
        inputFor([...flat.slice(1), { high: 10, low: 2, close: 1 }]),
        inputFor([...flat.slice(1), { high: 10, low: 1e-9, close: 1e-9 }]),
        inputFor([dated[1], dated[0], ...dated.slice(2)]),
        inputFor([{ ...dated[0], time: "1999-02-30T00:00:00.000Z" }, ...dated.slice(1)]),
        inputFor([...dated.slice(1), flat[0]])
    ]) assert.throws(() => runMarketLab(input), RangeError);
});

test("measures chronological replay against no change without using future prices", () => {
    const benchmark = (prices, horizon) => runMarketLab({
        series: [{ symbol: "DEMO", candles: candlesFor(prices) }], horizon
    }).markets[0].benchmark;
    const shock = benchmark(Array.from({ length: 50 }, (_, index) => index <= 30 ? 100 : 200), 1);
    assert.equal(shock.samples, 19);
    assert.equal(shock.medianReplayMeanAbsoluteReturnError, 1 / 19);
    assert.equal(shock.noChangeMeanAbsoluteReturnError, 1 / 19);

    const rising = benchmark(Array.from({ length: 50 }, (_, index) => 100 * 1.01 ** index), 5);
    assert.equal(rising.samples, 3);
    assert.ok(rising.medianReplayMeanAbsoluteReturnError < 1e-12);
    assert.ok(Math.abs(rising.noChangeMeanAbsoluteReturnError - (1.01 ** 5 - 1)) < 1e-12);
    assert.deepEqual(benchmark(Array(50).fill(100), 10), { status: "insufficient_observations", samples: 1 });
});

test("Wilder smoothing preserves earlier gaps and losses beyond the rolling window", () => {
    const prices = Array.from({ length: 50 }, (_, index) => index === 1 ? 86 : 100);
    const result = runMarketLab({ series: [{ symbol: "DEMO", candles: candlesFor(prices) }] });
    const { indicators } = result.markets[0].analysis;
    assert.equal(indicators.rsi14, 50);
    assert.equal(indicators.atr14, 0);
    assert.equal(indicators.rsi14Wilder, 50);
    assert.ok(Math.abs(indicators.atr14Wilder - 2 * (13 / 14) ** 35) < 1e-12);
});

test("calculates Williams %R from exactly the last 14 bars and leaves a flat range undefined", () => {
    const range = candles => runMarketLab({ series: [{ symbol: "DEMO", candles }] }).markets[0].scanner.williamsR14;
    const recent = Array.from({ length: 14 }, () => ({ high: 120, low: 80, close: 100 }));
    const older = Array.from({ length: 36 }, () => ({ high: 1000, low: 1, close: 100 }));
    assert.equal(range([...older, ...recent]), -50);
    recent.at(-1).close = 120;
    assert.equal(range([...older, ...recent]), 0);
    recent.at(-1).close = 80;
    assert.equal(range([...older, ...recent]), -100);
    assert.equal(range(flat), null);
});

test("reviews paper milestones in order and discloses jumps and drawdowns", () => {
    const equity = [100, 5000, 2500, 6000].map((equityUsd, index) => ({
        equityUsd, time: new Date(Date.UTC(2025, 0, 1 + index)).toISOString()
    }));
    const evaluate = paperEquity => runMarketLab({ series: [{ symbol: "DEMO", candles: flat }], paperEquity }).paperProgress;
    const progress = evaluate(equity);
    assert.deepEqual(progress.stages.map(stage => stage.targetUsd),
        [1000, 5000, 10000, 20000, 50000, 100000, 150000, 300000, 600000, 1000000]);
    assert.equal(progress.stages[0].firstHit.overshootUsd, 4000);
    assert.equal(progress.stages[0].firstHit.elapsedMs, 86400000);
    assert.equal(progress.stages[1].firstHit.crossedWithPreviousStage, true);
    assert.equal(progress.stages[2].firstHit, null);
    assert.equal(progress.nextTargetUsd, 10000);
    assert.equal(progress.maxDrawdown, 0.5);
    assert.equal(progress.endingEquityUsd, 6000);
    const completed = evaluate([equity[0], { ...equity[1], equityUsd: 1250000 }]);
    assert.equal(completed.nextTargetUsd, null);
    assert.equal(completed.stages.at(-1).firstHit.overshootUsd, 250000);
    for (const invalid of [[equity[0], equity[0]], [{ ...equity[0], equityUsd: 200 }, equity[1]],
        [{ equityUsd: 100 }, { equityUsd: 101 }], [equity[0], { ...equity[1], equityUsd: -1 }]]) {
        assert.throws(() => evaluate(invalid), RangeError);
    }
});
