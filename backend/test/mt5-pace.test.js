"use strict";

// The paced demo mode: a gold trade every two, three or five minutes, whatever the market does.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { parseHighRisk } = require("../services/mt5HighRisk");
const { paceSignal } = require("../services/mt5HighRiskSetups");

const START = Date.UTC(2027, 0, 14, 2), MINUTE = 60_000;
const bars = (end, step) => Array.from({ length: 70 }, (_, i) => {
    const open = 4000 + (i - 70) * step, close = open + step;
    return { time: end - (70 - i) * 60, open, close, high: Math.max(open, close) + 0.3, low: Math.min(open, close) - 0.3, volume: 100 };
});

function open(t, { setting = "every2:1:3", ready = true } = {}) {
    const state = { now: START, questions: 0 }, db = new Database(":memory:");
    const runtime = { activeOwnerId: () => 1, ready: () => ready, submit: () => "task-" + ++state.questions, result: () => ({ status: "failed" }) };
    const env = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"222","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3", NEXUS_MT5_HIGH_RISK: setting };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => state.now, ledgerPath: () => ":memory:" });
    t.after(() => { desk.close(); db.close(); });
    const main = desk.desks[0];
    const report = (step = 0.2) => {
        const candles = bars(Math.floor(state.now / MINUTE) * 60, step), bid = candles.at(-1).close;
        main.accept(JSON.stringify({ symbol: "XAUUSD", sentAt: state.now / 1000, account: { dayStart: 1000, lossPercent: 5 }, quote: { bid, ask: bid + 0.1, time: state.now / 1000 }, candles }));
        return main.markets()[0].decision;
    };
    const fill = () => {
        const [order] = main.bridge.orders();
        assert.ok(main.bridge.claimNext("demo"));
        main.bridge.report({ id: order.id, outcome: "filled", fillPrice: order.reference_price, ticket: String(state.now) });
        return order;
    };
    const close = (order, profit) => main.bridge.reportClosed({ id: order.id, profit });
    return { state, desk, main, report, fill, close };
}

test("the pace is two, three or five minutes, with the usual limits on the stop and the target", () => {
    assert.deepEqual(parseHighRisk("every2:1:3"), { stop: 1, target: 3, every: 2 });
    assert.deepEqual(parseHighRisk("every3:2:3"), { stop: 2, target: 3, every: 3 });
    assert.deepEqual(parseHighRisk("every5:1:3"), { stop: 1, target: 3, every: 5 });
    for (const bad of ["every1:1:3", "every4:1:3", "every10:1:3", "every2", "every2:3:1", "every2:11:33", "every:1:3"]) assert.throws(() => parseHighRisk(bad), RangeError, bad);
});

test("the side is against the last three minutes, and a gap or a flat market gives none", () => {
    const end = START / 1000, up = bars(end, 0.2);
    assert.equal(paceSignal(up).side, "sell");
    assert.equal(paceSignal(bars(end, -0.2)).side, "buy");
    assert.equal(paceSignal(bars(end, 0)), null);
    assert.equal(paceSignal(up.slice(-10)), null, "too few candles");
    assert.equal(paceSignal(up.map((bar, i) => (i < 68 ? { ...bar, time: bar.time - 3600 } : bar))), null);
});

test("it trades at once, even when no AI model can be asked, and asks none", t => {
    const { main, state, report } = open(t, { ready: false });
    assert.equal(report(), "paced sell order queued");
    const [order] = main.bridge.orders();
    assert.equal(order.volume, 0.01);
    assert.equal(Number((order.stop_loss - order.reference_price).toFixed(2)), 1);
    assert.equal(Number((order.reference_price - order.take_profit).toFixed(2)), 3);
    assert.match(order.rationale, /^High risk, stop 1 and target 3 dollars \| .*M1 pace: move /);
    assert.equal(state.questions, 0);
});

test("the next trade comes two minutes after the last one opened, late reports included", t => {
    const { state, report, fill, close } = open(t);
    state.now += 9_000; // the terminal reports up to ten seconds after the candle
    report();
    close(fill(), -1);
    state.now += MINUTE - 5_000;
    assert.equal(report(), "resting after the last trade");
    state.now += MINUTE - 3_000;
    assert.equal(report(), "paced sell order queued");
});

test("at a pace of five minutes the fourth minute still rests", t => {
    const { state, report, fill, close } = open(t, { setting: "every5:1:3" });
    report();
    close(fill(), 3);
    state.now += 4 * MINUTE;
    assert.equal(report(), "resting after the last trade");
    state.now += MINUTE;
    assert.equal(report(), "paced sell order queued");
});

test("losses in a row do not rest it, and an open trade is never doubled", t => {
    const { state, main, report, fill, close } = open(t);
    for (let i = 0; i < 6; i++) { assert.equal(report(), "paced sell order queued"); close(fill(), -1); state.now += 2 * MINUTE; }
    report();
    fill();
    state.now += 2 * MINUTE;
    assert.equal(report(), "a trade is already open");
    assert.equal(main.bridge.orders().length, 7);
});

test("it stops at a daily loss of five percent", t => {
    const { state, report, fill, close } = open(t);
    report();
    close(fill(), -50);
    state.now += 2 * MINUTE;
    assert.doesNotMatch(report(), /queued/);
});

test("customers never copy it and it does not count towards a real account", t => {
    const { desk, main } = open(t);
    assert.equal(desk.deciding("XAUUSD"), false);
    assert.equal(main.readiness().ready, false);
});

test("up to four trades may be open at once when the setting says so, one new trade every five minutes", t => {
    assert.deepEqual(parseHighRisk("every5:5:10:4"), { stop: 5, target: 10, every: 5, open: 4 });
    for (const bad of ["5:10:4", "every5:5:10:1", "every5:5:10:5", "every5:5:10:", "every5:5:10:4-3", "every5:5:10:4-11", "5:10:4-10"]) assert.throws(() => parseHighRisk(bad), RangeError, bad);
    const { state, main, report, fill, close } = open(t, { setting: "every5:5:10:4" }), orders = [];
    for (let i = 0; i < 4; i++) {
        assert.equal(report(), "paced sell order queued");
        assert.equal(main.bridge.symbolBusy("XAUUSD"), true, "one order at a time is on its way");
        orders.push(fill());
        state.now += MINUTE;
        assert.equal(report(), i < 3 ? "resting after the last trade" : "a trade is already open");
        state.now += 4 * MINUTE;
    }
    assert.equal(main.bridge.status().openPositions, 4);
    assert.equal(report(), "a trade is already open", "no fifth");
    close(orders[1], -5);
    state.now += MINUTE;
    assert.equal(report(), "paced sell order queued", "a closed one makes room");
    assert.equal(main.bridge.symbolBusy("BTCUSD"), false);
});

test("it never buys while a sell is open, or sells while a buy is open", t => {
    for (const [first, second, sides] of [[0.2, -0.2, ["sell", "buy"]], [-0.2, 0.2, ["buy", "sell"]]]) {
        const { state, main, report, fill, close } = open(t, { setting: "every5:5:10:4" });
        assert.equal(report(first), "paced " + sides[0] + " order queued");
        const order = fill();
        state.now += 5 * MINUTE;
        assert.equal(report(second), "a trade the other way is open");
        assert.equal(main.bridge.orders().length, 1);
        state.now += MINUTE;
        assert.equal(report(first), "paced " + sides[0] + " order queued", "the same way is still allowed");
        const again = fill();
        close(order, -5);
        state.now += 5 * MINUTE;
        assert.equal(report(second), "a trade the other way is open", "until the last one has closed");
        close(again, 10);
        state.now += MINUTE;
        assert.equal(report(second), "paced " + sides[1] + " order queued");
    }
});

test("the queue itself refuses an opposite order, whoever asks", t => {
    const { state, main, report, fill } = open(t, { setting: "every5:5:10:4" });
    report(0.2);
    fill();
    state.now += 5 * MINUTE;
    const order = side => ({ symbol: "XAUUSD", side, volume: 0.01, referencePrice: 4000, stopLoss: side === "buy" ? 3995 : 4005, takeProfit: side === "buy" ? 4010 : 3990 });
    assert.equal(main.bridge.enqueueAgentOrder(order("buy")), null);
    assert.equal(main.bridge.enqueueAgentOrder(order("sell")).status, "approved");
});
