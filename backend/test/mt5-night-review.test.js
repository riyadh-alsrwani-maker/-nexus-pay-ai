"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { nightReview } = require("../services/mt5NightReview");
const { createDemoDesk } = require("../services/mt5DemoDesk");

const NOW = Date.UTC(2027, 0, 14, 4), HOUR = 3_600_000;
const closed = (rule, side, profit, hoursAgo) => ({ side, profit, closed_at: new Date(NOW - hoursAgo * HOUR).toISOString(),
    rationale: "High risk, stop 1 and target 3 dollars | Practice, daily loss up to 5% | M1 " + rule + ": move 1.2 ATR, volume x1.0" });
const many = (count, rule, side, results, hoursAgo) => Array.from({ length: count }, (_, i) => closed(rule, side, results[i % results.length], hoursAgo));

test("nothing closed yet gives an empty review that waits", () => {
    const review = nightReview([], NOW);
    assert.deepEqual([review.day, review.setups, review.next], [{ trades: 0, won: 0, net: 0 }, [], "wait"]);
});

test("the last day, the week and the week before are counted apart", () => {
    const review = nightReview([closed("pace", "buy", 3, 1), closed("pace", "buy", -1, 23), closed("pace", "buy", -1, 25), closed("pace", "buy", -1, 8 * 24), closed("pace", "buy", -9, 15 * 24),
        { ...closed("pace", "buy", 50, 1), closed_at: null }], NOW);
    assert.deepEqual([review.day, review.week, review.before], [{ trades: 2, won: 1, net: 2 }, { trades: 3, won: 1, net: 1 }, { trades: 1, won: 0, net: -1 }]);
    assert.deepEqual([review.setups[0].verdict, review.next], ["few", "collect"]);
});

test("a setup is judged on enough trades, and one that loses two weeks in a row is marked", () => {
    const losing = [-1, -1, -1, -1, 1], winning = [1, 1, 1, -1];
    const review = nightReview([...many(40, "pace", "buy", losing, 5), ...many(40, "pace", "buy", losing, 9 * 24), ...many(40, "pace", "sell", winning, 5), ...many(19, "quickBreak", "sell", [-1], 5)], NOW);
    assert.deepEqual(review.setups.map(({ rule, side, verdict, again }) => [rule, side, verdict, again]),
        [["pace", "buy", "losing", true], ["quickBreak", "sell", "few", false], ["pace", "sell", "winning", false]]);
    assert.equal(review.next, "stop");
});

test("a gain that comes from its best few trades is not called a winner", () => {
    const lucky = [...many(3, "pace", "buy", [30], 5), ...many(30, "pace", "buy", [-1, 0.9], 5)];
    assert.equal(nightReview(lucky, NOW).setups[0].verdict, "unproven");
});

test("the desk reviews more trades than the page lists", t => {
    const db = new Database(":memory:"), state = { now: NOW };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime: { activeOwnerId: () => 1, ready: () => false }, clock: () => state.now, ledgerPath: () => ":memory:",
        env: { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"222","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3", NEXUS_MT5_HIGH_RISK: "every2:1:3" } }).desks[0];
    t.after(() => { desk.bridge.close(); db.close(); });
    desk.bridge.setDailyLoss(10_000);
    for (let i = 0; i < 230; i++) {
        const order = desk.bridge.enqueueAgentOrder({ symbol: "XAUUSD", side: "buy", volume: 0.01, referencePrice: 4000, stopLoss: 3999, takeProfit: 4003,
            rationale: "High risk, stop 1 and target 3 dollars | Practice | M1 pace: move 1.0 ATR, volume x1.0" });
        desk.bridge.claimNext("demo");
        desk.bridge.report({ id: order.id, outcome: "filled", fillPrice: 4000, ticket: String(i) });
        desk.bridge.reportClosed({ id: order.id, profit: -1 });
        state.now += 120_000;
    }
    assert.deepEqual(desk.review().week, { trades: 230, won: 0, net: -230 });
});
