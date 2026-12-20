"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const express = require("express");
const { createBrokerBridge, proposeFromCandles, tokenMatches, bridgeConfig } = require("../services/brokerBridge");
const { createMt5BridgeRouter } = require("../routes/mt5Bridge");

const TOKEN = "t".repeat(40);
const ENV = { NEXUS_LIVE_TRADING_ENABLED: "true", NEXUS_MT5_BRIDGE_TOKEN: TOKEN, NEXUS_LIVE_MAX_RISK: "0.005" };

function trend(n, drift, seed = 3) {
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let p = 2600;
    return Array.from({ length: n }, (_, i) => {
        const open = p;
        p *= 1 + drift + (rand() - 0.5) * 0.01;
        return { time: new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString(), open,
            high: Math.max(open, p) * 1.004, low: Math.min(open, p) * 0.996, close: p, volume: 1000 + rand() * 500 };
    });
}
const buyProposal = { agent: "TECHNICAL_ANALYST", trade: true, side: "buy", referencePrice: 3000, stopDistance: 45, targetDistance: 90 };

test("proposals come from the latest closed candle with cost-aware distances", () => {
    const up = proposeFromCandles(trend(320, 0.004), "TECHNICAL_ANALYST");
    assert.equal(up.trade, true);
    assert.equal(up.side, "buy");
    assert.ok(up.stopDistance >= up.referencePrice * 2 * 0.0015 * 4 - 1e-9);
    assert.equal(up.targetDistance, up.stopDistance * 2);
    assert.throws(() => proposeFromCandles(trend(320, 0), "NOT_AN_AGENT"), RangeError);
    assert.throws(() => proposeFromCandles(trend(100, 0), "TECHNICAL_ANALYST"), RangeError);
});

test("ticket lifecycle: propose, approve with APPROVE, collect once, report", async () => {
    let now = Date.UTC(2026, 11, 20, 10);
    const bridge = createBrokerBridge(new Database(":memory:"), { clock: () => now, env: ENV });
    const { ticket } = bridge.propose(1, buyProposal);
    assert.equal(ticket.status, "proposed");
    assert.equal(ticket.riskFraction, 0.005);
    assert.throws(() => bridge.propose(1, buyProposal), /open ticket/);
    assert.equal(bridge.nextForBridge().length, 0, "unapproved tickets are never served");
    await assert.rejects(bridge.decide(1, ticket.id, "approve", "yes"), /APPROVE/);
    assert.equal(await bridge.decide(2, ticket.id, "approve", "APPROVE"), null, "other owners cannot decide");
    assert.equal((await bridge.decide(1, ticket.id, "approve", "APPROVE")).status, "approved");
    const lines = bridge.nextForBridge();
    assert.deepEqual(lines[0].split("|").slice(0, 5), [ticket.id, "buy", "45.00", "90.00", "0.0050"]);
    assert.equal(bridge.nextForBridge().length, 0, "a ticket is served only once");
    bridge.reportFromBridge({ id: ticket.id, status: "filled", brokerTicket: "123", fillPrice: "3001.5", lots: "0.03", message: "ok" });
    const done = bridge.status(1).tickets[0];
    assert.equal(done.status, "filled");
    assert.equal(done.lots, 0.03);
    assert.throws(() => bridge.reportFromBridge({ id: ticket.id, status: "filled" }), /not awaiting/);
});

test("approved tickets expire after 30 minutes and daily limit holds", async () => {
    let now = Date.UTC(2026, 11, 20, 10);
    const bridge = createBrokerBridge(new Database(":memory:"), { clock: () => now, env: ENV });
    for (let i = 0; i < 3; i++) {
        const { ticket } = bridge.propose(1, buyProposal);
        await bridge.decide(1, ticket.id, i === 0 ? "approve" : "reject", "APPROVE");
        if (i === 0) { now += 31 * 60_000; assert.equal(bridge.nextForBridge().length, 0); assert.equal(bridge.status(1).tickets[0].status, "expired"); }
    }
    assert.throws(() => bridge.propose(1, buyProposal), /Daily ticket limit/);
    assert.equal(bridge.propose(1, { agent: "TECHNICAL_ANALYST", trade: false, reason: "none" }).created, false);
});

test("bridge is off by default and needs a long token", () => {
    assert.equal(bridgeConfig({}).enabled, false);
    assert.equal(bridgeConfig({ NEXUS_LIVE_TRADING_ENABLED: "true", NEXUS_MT5_BRIDGE_TOKEN: "short" }).enabled, false);
    assert.equal(bridgeConfig({ ...ENV, NEXUS_LIVE_MAX_RISK: "0.5" }).maxRisk, 0.005, "risk above 2% is ignored");
    const config = bridgeConfig(ENV);
    assert.equal(tokenMatches(config, TOKEN), true);
    assert.equal(tokenMatches(config, "x".repeat(40)), false);
    assert.equal(tokenMatches(config, undefined), false);
});

test("MT5 endpoint enforces enablement and token", async () => {
    const run = async env => {
        const bridge = createBrokerBridge(new Database(":memory:"), { env });
        const app = express().use("/b", createMt5BridgeRouter(bridge));
        const server = app.listen(0);
        const base = `http://127.0.0.1:${server.address().port}/b`;
        try {
            return {
                bridge,
                off: (await fetch(base + "/next")).status,
                bad: (await fetch(base + "/next", { headers: { "X-Nexus-Bridge-Token": "y".repeat(40) } })).status,
                good: await fetch(base + "/next", { headers: { "X-Nexus-Bridge-Token": TOKEN } }).then(r => r.status),
                result: await fetch(base + "/result", { method: "POST", headers: { "X-Nexus-Bridge-Token": TOKEN,
                    "Content-Type": "application/x-www-form-urlencoded" }, body: "id=bad&status=filled" }).then(r => r.status)
            };
        } finally { server.close(); }
    };
    const disabled = await run({});
    assert.equal(disabled.off, 503);
    const enabled = await run(ENV);
    assert.equal(enabled.bad, 401);
    assert.equal(enabled.good, 200);
    assert.equal(enabled.result, 400);
});
