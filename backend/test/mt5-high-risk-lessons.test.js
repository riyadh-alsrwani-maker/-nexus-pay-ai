"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { highRiskEntries } = require("../services/mt5HighRiskSetups");
const { lessons, keepsLosing } = require("../services/mt5HighRiskLessons");

const START = Date.UTC(2027, 0, 14, 2), MINUTE = 60_000; // night in New York, so only the all-day entries fire

// A calm rise whose last candles leave the range of five minutes, too small for a momentum burst.
function rising(end) {
    return Array.from({ length: 70 }, (_, i) => {
        const open = 4000 + (i < 68 ? (i % 2) * 0.4 : (i - 67) * 0.7), close = i < 68 ? 4000 + ((i + 1) % 2) * 0.4 : open + 0.7;
        return { time: end - (70 - i) * 60, open, close, high: Math.max(open, close) + 0.3, low: Math.min(open, close) - 0.3, volume: 100 };
    });
}
function open(t, setting = { NEXUS_MT5_HIGH_RISK: "1:3" }) {
    const state = { now: START, questions: [] }, db = new Database(":memory:");
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: (_owner, _agent, text) => "task-" + state.questions.push(text),
        result: () => ({ status: "completed", text: '{"action":"enter","risk":5,"why":"كسر"}' }) };
    const env = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"222","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3", ...setting };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => state.now, ledgerPath: () => ":memory:" });
    t.after(() => { desk.close(); db.close(); });
    const main = desk.desks[0];
    const report = () => {
        const candles = rising(state.now / 1000), bid = candles.at(-1).close;
        main.accept(JSON.stringify({ symbol: "XAUUSD", sentAt: state.now / 1000, account: { dayStart: 1000, lossPercent: 5 }, quote: { bid, ask: bid + 0.1, time: state.now / 1000 }, candles }));
        return main.markets()[0].decision;
    };
    // Fills the newest order and closes it with this result.
    const finish = profit => {
        const [order] = main.bridge.orders();
        main.bridge.claimNext("demo");
        main.bridge.report({ id: order.id, outcome: "filled", fillPrice: order.reference_price, ticket: String(state.now) });
        main.bridge.reportClosed({ id: order.id, profit });
        state.now += 6 * MINUTE; // past the rest after a trade
    };
    return { state, main, report, finish };
}
const closed = (rule, side, profit, minute) => ({ side, profit, closed_at: new Date(START + minute * MINUTE).toISOString(),
    rationale: "High risk, stop 1 and target 3 dollars | Practice, daily loss up to 5% | M1 " + rule + ": move 1.2 ATR, volume x1.0" });

test("a small break is an entry of the high-risk mode only", t => {
    assert.deepEqual(highRiskEntries(rising(START / 1000)).map(({ rule, side }) => [rule, side]), [["quickBreak", "buy"]]);
    const daring = open(t), usual = open(t, {});
    assert.match(daring.report(), /order queued/);
    assert.match(daring.main.bridge.orders()[0].rationale, /^High risk, stop 1 and target 3 dollars.*M1 quickBreak/);
    assert.equal(usual.report(), "no momentum");
});

test("results are counted for each setup and side, newest first", () => {
    const orders = [closed("quickBreak", "buy", -1.1, 3), closed("quickBreak", "buy", -1, 2), closed("quickBreak", "sell", 3, 2), closed("quickBreak", "buy", 2.9, 1), closed("quickBreak", "buy", -1, 0)];
    const [buy, sell] = lessons(orders);
    assert.deepEqual({ ...buy, lastClosed: 0 }, { setup: "quickBreak", side: "buy", trades: 4, won: 1, net: -0.2, lossesInARow: 2, lastClosed: 0 });
    assert.deepEqual([sell.won, sell.lossesInARow], [1, 0]);
    const other = { ...orders[0], rationale: "AI agent | M1 momentum: move 2.0 ATR, volume x1.5" };
    assert.deepEqual(lessons([other, { ...orders[0], closed_at: null }]), [], "other modes and open trades teach nothing");
});

test("a kind rests for half an hour after every second loss in a row", () => {
    const now = START + 10 * MINUTE, buy = { rule: "quickBreak", side: "buy" };
    const after = (...results) => lessons(results.map((profit, i) => closed("quickBreak", "buy", profit, -i)));
    assert.equal(keepsLosing(after(-1), buy, now), false);
    assert.equal(keepsLosing(after(-1, -1), buy, now), true);
    assert.equal(keepsLosing(after(-1, -1), buy, START + 31 * MINUTE), false, "the rest is over");
    assert.equal(keepsLosing(after(-1, -1, -1), buy, now), false, "one more try after the rest");
    assert.equal(keepsLosing(after(3, -1, -1), buy, now), false, "a win clears it");
    assert.equal(keepsLosing(after(-1, -1), { ...buy, side: "sell" }, now), false);
    assert.equal(keepsLosing(after(-1, -1), { side: "buy" }, now), false, "a momentum burst is another kind");
});

test("gold rests three minutes after a high-risk trade", t => {
    const { state, report, finish } = open(t);
    assert.match(report(), /order queued/);
    finish(3);
    state.now -= 4 * MINUTE; // two minutes after the close
    assert.equal(report(), "resting after the last trade");
    state.now += MINUTE;
    assert.match(report(), /order queued/);
});

test("the desk stops repeating a losing trade and shows the agent why", t => {
    const { state, main, report, finish } = open(t);
    for (const profit of [-1, -1]) { assert.match(report(), /order queued/); finish(profit); }
    assert.equal(report(), "this kind of trade lost twice in a row, so it rests");
    assert.equal(main.bridge.orders().length, 2);
    state.now += 30 * MINUTE;
    assert.match(report(), /order queued/);
    assert.match(state.questions[0], /high-risk gold scalper of a demo account/);
    assert.match(state.questions[0], /Your job is to trade, not to study the chart/);
    assert.match(state.questions[0], /which one fact in this data would most likely make this trade lose/);
    assert.match(state.questions.at(-1), /"setup":"quickBreak","side":"buy","trades":2,"won":0,"net":-2,"lossesInARow":2/);
    assert.ok(state.questions.every(text => text.length <= 4000));
});
