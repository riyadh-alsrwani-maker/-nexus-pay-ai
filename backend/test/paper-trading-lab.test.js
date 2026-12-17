"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { reviewPaperOrder } = require("../services/paperTradingLab");

const fixture = {
    brokerReference: "PAPER-BROKER-001",
    instrument: { symbol: "demo", contractSize: "100", lotIncrement: "0.01", priceIncrement: "0.01" },
    order: { side: "buy", lots: "0.25", entryPrice: "10.00", stopPrice: "9.90", exitPrice: "10.50" },
    limits: { startingCapital: "1000", maxNotional: "500", maxRiskFraction: "0.005" }
};

test("reviews synthetic lots and contract size exactly without granting execution", () => {
    const result = reviewPaperOrder(fixture);
    assert.equal(result.mode, "paper_only");
    assert.equal(result.execution, "none");
    assert.equal(result.verification, "submitted_parameters_only");
    assert.equal(result.brokerReference, fixture.brokerReference);
    assert.equal(result.symbol, "DEMO");
    assert.equal(result.eligible, true);
    assert.deepEqual(result.metrics, { units: "25", notional: "250", riskAtStop: "2.5", estimatedPnlBeforeCosts: "12.5" });
    const sell = reviewPaperOrder({ ...fixture, order: { ...fixture.order, side: "sell", stopPrice: "10.10", exitPrice: "10.50" } });
    assert.equal(sell.metrics.estimatedPnlBeforeCosts, "-12.5");
    assert.equal(sell.metrics.riskAtStop, "2.5");
});

test("checks thresholds with exact decimal arithmetic and reports every triggered limit", () => {
    const forLimits = limits => reviewPaperOrder({ ...fixture, limits });
    assert.equal(forLimits({ startingCapital: "500", maxNotional: "250", maxRiskFraction: "0.005" }).eligible, true);
    const blocked = forLimits({
        startingCapital: "249.999999", maxNotional: "249.999999", maxRiskFraction: "0.005",
        dailyLoss: "12.50", dailyLossLimit: "0.05"
    });
    assert.equal(blocked.eligible, false);
    assert.deepEqual(blocked.blockReasons, ["notional_limit", "capital_limit", "risk_limit", "daily_loss_limit"]);
    assert.deepEqual(forLimits({ ...fixture.limits, dailyLoss: "20", dailyLossLimit: "0.02" }).blockReasons, ["daily_loss_limit"]);
    assert.equal(reviewPaperOrder({ ...fixture, order: { ...fixture.order, exitPrice: undefined } }).metrics.estimatedPnlBeforeCosts, null);
});

test("rejects broker URLs, unexpected fields, fractional increments and invalid stops", () => {
    for (const input of [
        { ...fixture, brokerReference: "https://example.test" },
        { ...fixture, instrument: { ...fixture.instrument, contractSize: "0" } },
        { ...fixture, order: { ...fixture.order, lots: "0.001" } },
        { ...fixture, order: { ...fixture.order, stopPrice: "9.901" } },
        { ...fixture, order: { ...fixture.order, stopPrice: "10.10" } },
        { ...fixture, order: { ...fixture.order, orderId: "fixture" } },
        { ...fixture, limits: { ...fixture.limits, dailyLoss: "0" } },
        { ...fixture, limits: { ...fixture.limits, maxRiskFraction: "0.020001" } },
        { ...fixture, limits: null }
    ]) assert.throws(() => reviewPaperOrder(input), RangeError);
});

test("accepts only the broker reference, lots and contract size", () => {
    const result = reviewPaperOrder({
        brokerReference: "003142",
        instrument: { contractSize: "100" },
        order: { lots: "0.25" }
    });
    assert.equal(result.brokerReference, "003142");
    assert.equal(result.execution, "none");
    assert.equal(result.eligible, null);
    assert.deepEqual(result.metrics, { units: "25", notional: null, riskAtStop: null, estimatedPnlBeforeCosts: null });
});

test("calculates available metrics and checks supplied limits without inventing inputs", () => {
    const result = reviewPaperOrder({
        ...fixture,
        instrument: { contractSize: "100" },
        order: { lots: "0.25", entryPrice: "10" },
        limits: { maxNotional: "200" }
    });
    assert.equal(result.metrics.notional, "250");
    assert.equal(result.metrics.riskAtStop, null);
    assert.equal(result.eligible, false);
    assert.deepEqual(result.blockReasons, ["notional_limit"]);
});
