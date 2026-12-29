"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { parseHighRisk, highRiskPlan, highRiskSafe } = require("../services/mt5HighRisk");

const START = 1_800_000_000_000; // exactly on a minute
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " is not " + b);
const env = {
    NEXUS_MT5_DEMO_ACCOUNTS: JSON.stringify([{ login: "222", server: "Tickmill-Demo" }]),
    NEXUS_MT5_MAX_SPREAD: "50", NEXUS_MT5_MAX_DRIFT: "100", NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3"
};

function sample(symbol, seconds, { shift = 0 } = {}) {
    const [base, unit] = symbol === "XAUUSD" ? [4000, 1] : [50000, 40], last = Math.floor(seconds / 60) * 60 - 60;
    let close = base;
    const candles = Array.from({ length: 70 }, (_, i) => {
        const open = close, moving = i >= 65;
        if (moving) close = open + 2 * unit;
        return { time: last - (69 - i) * 60, open, close, high: Math.max(open, close) + unit / 2, low: Math.min(open, close) - unit / 2, volume: moving ? 300 : 100 };
    });
    const bid = close + shift;
    return JSON.stringify({ symbol, sentAt: seconds, account: { dayStart: 1000, lossPercent: 5 }, quote: { bid, ask: bid + 0.1 * unit, time: seconds }, candles });
}

function open(t, setting, reply = { status: "completed", text: '{"action":"enter","risk":5,"why":"زخم واضح"}' }, more = {}) {
    const state = { now: START, reply, questions: [] }, db = new Database(":memory:");
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: () => state.reply, submit: (_owner, _agent, text) => "task-" + state.questions.push(text) };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime, env: { ...env, ...more, ...(setting ? { NEXUS_MT5_HIGH_RISK: setting } : {}) }, clock: () => state.now, ledgerPath: () => ":memory:" });
    t.after(() => { desk.close(); db.close(); });
    const report = (symbol, options) => desk.desks[0].accept(sample(symbol, state.now / 1000, options));
    return { db, desk, state, report, main: desk.desks[0] };
}

test("the setting is a stop and a target in dollars, and anything unclear is refused", () => {
    assert.equal(parseHighRisk(undefined), null);
    assert.equal(parseHighRisk(""), null);
    assert.deepEqual(parseHighRisk("1:3"), { stop: 1, target: 3 });
    assert.deepEqual(parseHighRisk("1:1.5"), { stop: 1, target: 1.5 });
    for (const bad of ["1", "3:1", "0:3", "0.5:3", "11:33", "1:51", "a:b", "1:3:5", "-1:3", "1:1"]) assert.throws(() => parseHighRisk(bad), RangeError, bad);
});

test("the plan keeps the dollar distances on both sides and refuses a wide spread", () => {
    const fixed = { stop: 1, target: 3 };
    const buy = highRiskPlan("buy", { bid: 4000, ask: 4000.2 }, fixed), sell = highRiskPlan("sell", { bid: 4000, ask: 4000.2 }, fixed);
    near(buy.stopLoss, 3999.2); near(buy.takeProfit, 4003.2);
    near(sell.stopLoss, 4001); near(sell.takeProfit, 3997);
    assert.equal(highRiskPlan("buy", { bid: 4000, ask: 4000.31 }, fixed), null);
});

test("an order is refused when the price has moved a quarter of the stop", () => {
    const plan = highRiskPlan("buy", { bid: 4000, ask: 4000.1 }, { stop: 1, target: 1.5 });
    assert.equal(highRiskSafe(plan, { bid: 4000.2, ask: 4000.3 }), true);
    assert.equal(highRiskSafe(plan, { bid: 4000.3, ask: 4000.4 }), false, "moved up");
    assert.equal(highRiskSafe(plan, { bid: 3999.7, ask: 3999.8 }), false, "moved down");
    assert.equal(highRiskSafe({ ...plan, stopLoss: NaN }, { bid: 4000, ask: 4000.1 }), false);
});

test("a gold order gets the dollar stop and target, and can be sent", t => {
    const { report, main, state } = open(t, "1:3");
    report("XAUUSD");
    const [order] = main.bridge.orders();
    near(order.reference_price - order.stop_loss, 1);
    near(order.take_profit - order.reference_price, 3);
    assert.equal(order.volume, 0.01);
    assert.match(order.rationale, /^High risk, stop 1 and target 3 dollars/);
    assert.match(state.questions[0], /stop \(1 dollars\), target \(3 dollars\)/);
    assert.equal(main.canSend(order), true);
    report("XAUUSD", { shift: 0.5 });
    assert.equal(main.canSend(order), false, "the price has left the entry");
});

test("bitcoin keeps the usual rule", t => {
    const { report, main } = open(t, "1:3");
    report("BTCUSDT");
    const [order] = main.bridge.orders();
    assert.ok(order.reference_price - order.stop_loss > 50);
    assert.doesNotMatch(order.rationale, /^High risk/);
});

test("without the setting, or with a wrong one, nothing changes", t => {
    t.mock.method(console, "error", () => {});
    for (const setting of [undefined, "1:1"]) {
        const { report, main, desk } = open(t, setting);
        report("XAUUSD");
        const [order] = main.bridge.orders();
        assert.ok(order.reference_price - order.stop_loss > 2);
        assert.equal(desk.highRisk, null);
        assert.equal(desk.deciding("XAUUSD"), true);
    }
    assert.equal(console.error.mock.callCount(), 1);
});

test("customers never copy high-risk decisions, and no pass can start on them", t => {
    const { desk, report } = open(t, "1:3"), heard = [];
    desk.onEnter(entry => heard.push(entry.symbol));
    report("XAUUSD");
    assert.deepEqual(heard, []);
    assert.equal(desk.deciding("XAUUSD"), false);
    report("BTCUSDT");
    assert.deepEqual(heard, ["BTCUSDT"]);
});

test("high-risk trades never count towards opening a real account", t => {
    const { report, main } = open(t, "1:3");
    report("XAUUSD");
    const [order] = main.bridge.orders();
    main.bridge.claimNext("demo");
    main.bridge.report({ id: order.id, outcome: "filled", fillPrice: order.reference_price, ticket: "1" });
    main.bridge.reportClosed({ id: order.id, profit: 3 });
    assert.equal(main.bridge.status().dailyRealizedPnl, 3, "the daily loss limit still counts them");
    assert.equal(main.bridge.record().closed.length, 0);
    assert.equal(main.readiness().ready, false);
});

test("practice mode uses the dollar distances and the same label", t => {
    const { desk, report, main } = open(t, "1:3", { status: "running" });
    desk.setPractice(true);
    report("XAUUSD");
    const [order] = main.bridge.orders();
    near(order.reference_price - order.stop_loss, 1);
    assert.match(order.rationale, /^High risk/);
    assert.equal(main.bridge.record().closed.length, 0);
});

test("a price that ran a whole stop while the AI was thinking is not chased", t => {
    const { report, main, state } = open(t, "1:3", { status: "running" });
    report("XAUUSD");
    state.reply = { status: "completed", text: '{"action":"enter","risk":5,"why":"زخم"}' };
    state.now += 10_000;
    report("XAUUSD", { shift: 1.2 });
    assert.equal(main.bridge.orders().length, 0);
    assert.match(main.markets().find(market => market.symbol === "XAUUSD").decision, /moved away/);
});

test("the models are not graded on high-risk trades", t => {
    const reply = { status: "completed", text: JSON.stringify({ answers: ["anthropic", "openai", "kimi"].map(provider => ({ provider, text: '{"action":"enter","risk":5,"why":"زخم"}' })) }) };
    const graded = setting => {
        const { db, report, main } = open(t, setting, reply, { NEXUS_MT5_COUNCIL: "anthropic,openai,kimi" });
        report("XAUUSD");
        assert.equal(main.bridge.orders().length, 1);
        return db.prepare("SELECT COUNT(*) AS n FROM ai_council_questions").get().n;
    };
    assert.equal(graded("1:3"), 0);
    assert.equal(graded(undefined), 1);
});