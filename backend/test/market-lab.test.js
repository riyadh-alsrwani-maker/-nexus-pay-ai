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
