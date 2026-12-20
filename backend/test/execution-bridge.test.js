"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { test } = require("node:test");
const { openExecutionBridge, loadLimits, ExecutionError } = require("../services/executionBridge");
const { analyzeMarket } = require("../services/tradingProfessors");

const secret = "s".repeat(40);
const limits = { mode: "demo", maxLots: 0.05, maxPending: 3, maxDailyLoss: 10, ttlMinutes: 15 };
const buyOrder = (overrides = {}) => ({ symbol: "EURUSD", side: "buy", volume: 0.01, referencePrice: 1.1, stopLoss: 1.09, takeProfit: 1.12, ...overrides });

function setup(overrides = {}) {
    const clock = { time: Date.UTC(2026, 0, 1, 12) };
    const bridge = openExecutionBridge(":memory:", { limits: { ...limits, ...overrides }, now: () => clock.time, eaSecret: secret });
    return { bridge, clock };
}
const refused = (fn, pattern) => assert.throws(fn, error => error instanceof ExecutionError && pattern.test(error.message));

test("execution starts halted: nothing can be approved or dispatched until the owner resumes it", () => {
    const { bridge } = setup();
    assert.equal(bridge.status().halted, true);
    const order = bridge.propose(buyOrder());
    assert.equal(order.status, "pending_approval");
    refused(() => bridge.approve(order.id), /halted/);
    bridge.setHalted(false);
    assert.equal(bridge.approve(order.id).status, "approved");
    bridge.setHalted(true);
    assert.equal(bridge.claimNext("demo"), null);
    bridge.close();
});

test("an order needs a valid side, a capped volume and a stop loss on the correct side", () => {
    const { bridge } = setup();
    for (const bad of [{ side: "hold" }, { volume: 0.06 }, { volume: 0 }, { volume: Number.NaN }, { stopLoss: undefined }, { stopLoss: 1.1 },
        { stopLoss: 1.11 }, { takeProfit: 1.09 }, { referencePrice: -1 }, { symbol: "bad symbol!" }]) {
        assert.throws(() => bridge.propose(buyOrder(bad)), RangeError, JSON.stringify(bad));
    }
    assert.throws(() => bridge.propose(buyOrder({ side: "sell" })), /above the reference price/);
    assert.equal(bridge.propose({ ...buyOrder({ symbol: "gbpusd", side: "sell", stopLoss: 1.11, takeProfit: 1.08 }) }).symbol, "GBPUSD");
    bridge.close();
});

test("open orders are limited in number and duplicates per symbol and side are refused", () => {
    const { bridge } = setup();
    bridge.propose(buyOrder());
    refused(() => bridge.propose(buyOrder()), /already exists/);
    bridge.propose(buyOrder({ symbol: "GBPUSD" }));
    bridge.propose(buyOrder({ symbol: "USDJPY" }));
    refused(() => bridge.propose(buyOrder({ symbol: "AUDUSD" })), /Too many open orders/);
    bridge.close();
});

test("an approved order is delivered to the EA once, and only to an EA on the matching account type", () => {
    const { bridge } = setup();
    bridge.setHalted(false);
    const { id } = bridge.propose(buyOrder());
    assert.equal(bridge.claimNext("demo"), null);
    bridge.approve(id);
    refused(() => bridge.claimNext("live"), /does not match/);
    assert.throws(() => bridge.claimNext("paper"), error => error.status === 400);
    const claimed = bridge.claimNext("demo");
    assert.equal(claimed.id, id);
    assert.equal(claimed.status, "dispatched");
    assert.equal(bridge.claimNext("demo"), null);
    bridge.close();
});

test("fill and failure reports are idempotent and only valid for dispatched orders", () => {
    const { bridge } = setup();
    bridge.setHalted(false);
    const first = bridge.propose(buyOrder());
    refused(() => bridge.report({ id: first.id, outcome: "filled", fillPrice: 1.1 }), /cannot be reported/);
    bridge.approve(first.id);
    bridge.claimNext("demo");
    assert.throws(() => bridge.report({ id: first.id, outcome: "filled" }), error => error.status === 400);
    assert.throws(() => bridge.report({ id: first.id, outcome: "maybe" }), error => error.status === 400);
    const filled = bridge.report({ id: first.id, outcome: "filled", fillPrice: 1.1002, ticket: 123456 });
    assert.deepEqual({ status: filled.order.status, fill: filled.order.fill_price, ticket: filled.order.ticket, duplicate: filled.duplicate },
        { status: "filled", fill: 1.1002, ticket: "123456", duplicate: false });
    assert.equal(bridge.report({ id: first.id, outcome: "filled", fillPrice: 1.1002 }).duplicate, true);
    refused(() => bridge.report({ id: first.id, outcome: "failed", error: "late" }), /cannot be reported/);

    const second = bridge.propose(buyOrder({ symbol: "GBPUSD" }));
    bridge.approve(second.id);
    bridge.claimNext("demo");
    assert.equal(bridge.report({ id: second.id, outcome: "failed", error: "No money" }).order.error, "No money");
    refused(() => bridge.report({ id: "nope", outcome: "filled", fillPrice: 1 }), /not found/);
    bridge.close();
});

test("reaching the daily loss limit halts execution and blocks new approvals until the next UTC day", () => {
    const { bridge, clock } = setup();
    bridge.setHalted(false);
    const losing = bridge.propose(buyOrder());
    bridge.approve(losing.id);
    bridge.claimNext("demo");
    bridge.report({ id: losing.id, outcome: "filled", fillPrice: 1.1 });
    assert.equal(bridge.reportClosed({ id: losing.id, profit: -4 }).duplicate, false);
    assert.equal(bridge.reportClosed({ id: losing.id, profit: -99 }).duplicate, true);
    assert.equal(bridge.status().halted, false);
    assert.equal(bridge.status().dailyRealizedPnl, -4);

    const second = bridge.propose(buyOrder({ symbol: "GBPUSD" }));
    bridge.approve(second.id);
    bridge.claimNext("demo");
    bridge.report({ id: second.id, outcome: "filled", fillPrice: 1.3 });
    bridge.reportClosed({ id: second.id, profit: -6.5 });
    const state = bridge.status();
    assert.deepEqual({ halted: state.halted, reached: state.dailyLossLimitReached }, { halted: true, reached: true });
    assert.ok(bridge.auditTrail().some(entry => entry.action === "loss_limit_halt"));

    const third = bridge.propose(buyOrder({ symbol: "USDJPY" }));
    bridge.setHalted(false);
    refused(() => bridge.approve(third.id), /daily loss limit/);
    clock.time += 24 * 3600000;
    assert.equal(bridge.status().dailyLossLimitReached, false);
    refused(() => bridge.reportClosed({ id: third.id, profit: 1 }), /Only filled/);
    bridge.close();
});

test("orders expire, and a rejected or cancelled order is never delivered", () => {
    const { bridge, clock } = setup();
    bridge.setHalted(false);
    const stale = bridge.propose(buyOrder());
    clock.time += 16 * 60000;
    refused(() => bridge.approve(stale.id), /expired/);

    const approved = bridge.propose(buyOrder());
    bridge.approve(approved.id);
    clock.time += 16 * 60000;
    assert.equal(bridge.claimNext("demo"), null);
    assert.equal(bridge.orders().find(order => order.id === approved.id).status, "expired");

    const rejected = bridge.propose(buyOrder({ symbol: "GBPUSD" }));
    assert.equal(bridge.reject(rejected.id).status, "rejected");
    refused(() => bridge.cancel(rejected.id), /cannot be cancelled/);
    const cancelled = bridge.propose(buyOrder({ symbol: "USDJPY" }));
    bridge.approve(cancelled.id);
    assert.equal(bridge.cancel(cancelled.id).status, "cancelled");
    assert.equal(bridge.claimNext("demo"), null);
    bridge.close();
});

test("a trading-desk analysis becomes a protected proposal only when the desk has a clear view", () => {
    const { bridge } = setup();
    const candles = Array.from({ length: 80 }, (_, index) => ({ high: 101 + index, low: 99 + index, close: 100 + index }));
    const result = bridge.proposeFromAnalysis(analyzeMarket({ symbol: "DEMO", candles }), { volume: 0.02 });
    assert.equal(result.reason, null);
    assert.equal(result.order.side, "buy");
    assert.equal(result.order.volume, 0.02);
    assert.ok(result.order.stop_loss < result.order.reference_price && result.order.take_profit > result.order.reference_price);
    assert.match(result.order.rationale, /إجماع صاعد/);

    const flat = Array.from({ length: 80 }, () => ({ high: 100, low: 100, close: 100 }));
    assert.deepEqual(bridge.proposeFromAnalysis(analyzeMarket({ symbol: "FLAT", candles: flat })), { order: null, reason: "no_clear_consensus" });
    const falling = Array.from({ length: 80 }, (_, index) => ({ high: 201 - index, low: 199 - index, close: 200 - index }));
    const short = bridge.proposeFromAnalysis(analyzeMarket({ symbol: "DROP", candles: falling }));
    assert.equal(short.order.side, "sell");
    assert.ok(short.order.stop_loss > short.order.reference_price);
    assert.throws(() => bridge.proposeFromAnalysis(analyzeMarket({ symbol: "BIG", candles }), { volume: 1 }), RangeError);
    bridge.close();
});

test("EA requests must be signed, fresh and used once", () => {
    const { bridge, clock } = setup();
    const sign = ({ method = "GET", path = "/api/execution/ea/next", body = "", timestamp = String(clock.time / 1000), nonce = crypto.randomBytes(12).toString("hex"), key = secret }) => ({
        method, path, body, timestamp, nonce,
        signature: crypto.createHmac("sha256", key).update([timestamp, nonce, method, path, crypto.createHash("sha256").update(body).digest("hex")].join("\n")).digest("hex")
    });
    const good = sign({});
    assert.equal(bridge.verifyEaRequest(good), undefined);
    refused(() => bridge.verifyEaRequest(good), /already used/);
    refused(() => bridge.verifyEaRequest({ ...sign({}), path: "/api/execution/ea/report" }), /Invalid signature/);
    refused(() => bridge.verifyEaRequest({ ...sign({ body: "a" }), body: "b" }), /Invalid signature/);
    refused(() => bridge.verifyEaRequest(sign({ key: "x".repeat(40) })), /Invalid signature/);
    refused(() => bridge.verifyEaRequest(sign({ timestamp: String(clock.time / 1000 - 120) })), /time/);
    refused(() => bridge.verifyEaRequest({ ...sign({}), nonce: "short" }), /nonce/);
    refused(() => bridge.verifyEaRequest({ ...sign({}), signature: "zz" }), /Invalid signature/);
    const open = openExecutionBridge(":memory:", { limits, now: () => clock.time });
    assert.throws(() => open.verifyEaRequest(sign({})), error => error.status === 503);
    open.close();
    bridge.close();
});

test("limits come from the environment, default to demo and reject nonsense", () => {
    assert.deepEqual(loadLimits({}), { mode: "demo", maxLots: 0.01, maxPending: 5, maxDailyLoss: 10, ttlMinutes: 15 });
    assert.equal(loadLimits({ NEXUS_EXECUTION_MODE: "live", NEXUS_EXECUTION_MAX_LOTS: "0.5" }).maxLots, 0.5);
    for (const env of [{ NEXUS_EXECUTION_MODE: "paper" }, { NEXUS_EXECUTION_MAX_LOTS: "0" }, { NEXUS_EXECUTION_MAX_LOTS: "abc" },
        { NEXUS_EXECUTION_MAX_DAILY_LOSS: "-5" }, { NEXUS_EXECUTION_TTL_MINUTES: "99999" }]) {
        assert.throws(() => loadLimits(env), RangeError, JSON.stringify(env));
    }
});
