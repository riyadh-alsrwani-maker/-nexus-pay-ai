"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { runAgentBacktest, ANALYSTS, TEAM, REGIME, BASELINE } = require("../services/agentBacktest");

function market(n, drift, seed = 7) {
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let price = 100;
    return Array.from({ length: n }, (_, i) => {
        const open = price;
        price = Math.max(1, price * (1 + drift + (rand() - 0.5) * 0.02));
        return { time: new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString(), open,
            high: Math.max(open, price) * (1 + rand() * 0.005), low: Math.min(open, price) * (1 - rand() * 0.005),
            close: price, volume: 500 + rand() * 1000 };
    });
}

test("every agent gets its own paper account plus a buy-and-hold baseline", () => {
    const report = runAgentBacktest(market(600, 0.001));
    assert.equal(report.mode, "paper_demo_account");
    assert.deepEqual(new Set(report.ranking.map(r => r.agent)), new Set([TEAM, REGIME, ...Object.keys(ANALYSTS)]));
    assert.equal(report.baseline.agent, BASELINE);
    for (const r of report.ranking) {
        assert.equal(r.startingBalance, 10_000);
        assert.ok(Math.abs(r.finalBalance - r.startingBalance - r.netPnl) < 1e-6);
        assert.ok(r.maxDrawdown <= 0 && r.maxDrawdown > -1);
        assert.ok(r.feesPaid >= 0);
        assert.equal(typeof r.beatsBaseline, "boolean");
        assert.ok(report.equityCurves[r.agent].length <= 240);
    }
    assert.ok(report.ranking.every((r, i, all) => i === 0 || all[i - 1].netPnl >= r.netPnl));
    for (const r of report.ranking) {
        const log = report.tradeLog[r.agent];
        assert.equal(log.length, Math.min(r.trades, 400));
        if (r.trades <= 400) assert.ok(Math.abs(log.reduce((s, t) => s + t.pnl, 0) - r.netPnl) < 1);
    }
});

test("trade P&L adds up to the account result", () => {
    const report = runAgentBacktest(market(700, 0.0008, 11));
    const team = report.ranking.find(r => r.agent === TEAM);
    assert.ok(team.trades > 0);
    const exits = Object.values(team.exits).reduce((s, n) => s + n, 0);
    assert.equal(exits, team.trades);
    assert.ok(report.recentTrades.every(t => ["stop", "trail", "target", "time", "signal_change", "end_of_test"].includes(t.reason)));
});

test("no trades are opened when every bar is vetoed", () => {
    const report = runAgentBacktest(market(500, 0.001), { maxVolatility: 0 });
    for (const r of report.ranking) {
        assert.equal(r.trades, 0);
        assert.equal(r.netPnl, 0);
        assert.equal(r.verdict, "insufficient_sample");
    }
});

test("long-only mode never shorts", () => {
    const report = runAgentBacktest(market(600, -0.0015, 5), { allowShort: false });
    assert.ok(report.recentTrades.every(t => t.side === "long"));
});

test("a falling market makes buy-and-hold lose money", () => {
    const report = runAgentBacktest(market(600, -0.002, 3));
    assert.ok(report.baseline.netPnl < 0);
});

test("rejects bad input", () => {
    assert.throws(() => runAgentBacktest(market(100, 0)), RangeError);
    assert.throws(() => runAgentBacktest(market(400, 0), { riskPerTrade: 0.5 }), RangeError);
    assert.throws(() => runAgentBacktest(market(400, 0), { allowShort: "yes" }), RangeError);
});
