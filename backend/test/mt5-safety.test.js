"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { createAccountGuard } = require("../services/mt5AccountGuard");
const { createMarketState, WILD } = require("../services/mt5MarketState");
const { createSessionBreakout } = require("../services/mt5SessionBreakout");
const { healthOf } = require("../services/mt5TradeHealth");

const DAY = 86_400, MIDNIGHT = Date.UTC(2027, 0, 13, 22) / 1000; // 0:00 broker time on 14 January
const at = (hour, minute = 0) => MIDNIGHT + hour * 3600 + minute * 60;
const open = t => { const db = new Database(":memory:"); t.after(() => db.close()); return db; };

// One bar a minute; the Asia range is 3990 to 4010 and the price leaves it at the given time.
function day(leaves, until) {
    const bars = [];
    for (let time = at(1); time < until; time += 60) {
        const close = time >= leaves ? 4012 : 4000, edge = time === at(5) ? 10 : 1;
        bars.push({ time, open: close, close, high: close + edge, low: close - edge, volume: 100 });
    }
    return bars;
}

test("a fall of 15% from the highest balance stops the account until the owner starts it again", t => {
    const db = open(t), guard = createAccountGuard(db, "a");
    guard.note(10_000);
    guard.note(12_000);
    guard.note(10_300);
    assert.equal(guard.stopped(), false);
    guard.note(10_200);
    assert.equal(guard.stopped(), true);
    guard.note(12_500);
    assert.equal(guard.stopped(), true, "a recovery does not lift it");
    assert.equal(createAccountGuard(db, "a").stopped(), true, "nor does a restart of the server");
    assert.equal(createAccountGuard(db, "b").stopped(), false, "another account is not affected");
    guard.restart();
    guard.note(10_200);
    assert.equal(guard.stopped(), false, "the fall is measured from the new start");
});

test("a break in the hour of the American news is not traded, and the day is over", () => {
    const signals = bars => { const breakout = createSessionBreakout(); return bars.flatMap((bar, i) => { const found = i >= 69 && breakout.observe(bars.slice(i - 69, i + 1)); return found ? [bar.time + 60] : []; }); };
    assert.deepEqual(signals(day(at(14, 40), at(18))), [at(14, 45)]);
    for (const minute of [50, 65, 80, 95]) assert.deepEqual(signals(day(at(14, minute), at(18))), [], "leaves at 14:00 and " + minute + " minutes");
    assert.deepEqual(signals(day(at(15, 50), at(18))), [at(16)]);
});

// Feeds the bars as the terminal does, 70 at a time, and gives the times of the signals.
function feed(breakout, bars, from, until) {
    return bars.flatMap((bar, i) => {
        if (i < 69 || bar.time < from || bar.time >= until) return [];
        return breakout.observe(bars.slice(i - 69, i + 1)) ? [bar.time + 60] : [];
    });
}
const memory = () => { let saved = null; return { read: () => saved, write: value => { saved = value; } }; };

test("a restart of the server does not lose the day's range", () => {
    const bars = day(at(13), at(16)), store = memory();
    assert.deepEqual(feed(createSessionBreakout(store), bars, 0, at(11)), []);
    assert.deepEqual(feed(createSessionBreakout(store), bars, at(11, 40), at(16)), [at(13, 15)]);
    assert.deepEqual(feed(createSessionBreakout(store), bars, at(15), at(16)), [], "and the day's trade is not repeated");
    assert.deepEqual(feed(createSessionBreakout(memory()), bars, at(11, 40), at(16)), [], "without the saved range there is no trade");
});

test("when prices were missing after the range, a break may have been missed, so there is no trade", () => {
    const bars = day(at(13), at(16)), breakout = createSessionBreakout();
    feed(breakout, bars, 0, at(9, 30));
    assert.deepEqual(feed(breakout, bars, at(12), at(16)), []);
});

// Fills the last 40 weekdays: quiet days with a 1% range, and the newest five with the given one.
function history(db, recent, { days = 40, minutes = 1380 } = {}) {
    const today = Math.floor(MIDNIGHT / DAY) + 1, add = db.prepare("INSERT OR REPLACE INTO mt5_gold_days VALUES (?, ?, ?, ?, 0)");
    for (let d = today - 1, n = 0; n < days; d--) {
        if ([0, 6].includes(new Date(d * DAY * 1000).getUTCDay())) continue;
        add.run(d, 4000, 4000 * (1 - (n < 5 ? recent : 0.01)), minutes);
        n++;
    }
}

test("the market is wild when the last five days moved much more than the thirty before", t => {
    const db = open(t), state = createMarketState(db);
    assert.equal(state.heat(at(10)), null, "too few days are known");
    history(db, 0.02);
    assert.ok(Math.abs(state.heat(at(10)) - 2) < 1e-9);
    assert.ok(state.heat(at(10)) > WILD);
    history(db, 0.01);
    assert.ok(Math.abs(state.heat(at(10)) - 1) < 1e-9);
    history(db, 0.02, { minutes: 600 });
    assert.equal(state.heat(at(10)), null, "days that MT5 saw only in part do not count");
});

test("the days are collected from the candles, each minute once", t => {
    const db = open(t), bars = day(at(9, 40), at(10)), state = createMarketState(db);
    for (let i = 70; i <= bars.length; i += 10) state.observe(bars.slice(i - 70, i));
    createMarketState(db).observe(bars.slice(-70));
    const row = db.prepare("SELECT * FROM mt5_gold_days WHERE day = ?").get(Math.floor(MIDNIGHT / DAY) + 1);
    assert.deepEqual([row.high, row.low, row.minutes], [4013, 3990, bars.length]);
});

const closed = (profit, i, extra) => ({ side: "buy", volume: 0.01, reference_price: 4000, stop_loss: 3950, profit, closed_at: new Date(at(i)).toISOString(),
    rationale: "High risk, stop 50 and target 17.5 dollars | AI agent, daily loss up to 5%: x | M1 asiaBreakout: move 1.0 ATR, volume x1.0", ...extra });

test("the alarm sounds when the last 20 trades are worse than 95% of the test's", () => {
    const trades = (losses, count) => Array.from({ length: count }, (_, i) => closed(i < losses ? -50 : 17.5, i));
    assert.deepEqual(healthOf(trades(5, 19)), { trades: 19, result: null, alarm: false });
    assert.deepEqual(healthOf(trades(6, 20)), { trades: 20, result: -1.1, alarm: false });
    assert.equal(healthOf(trades(9, 20)).alarm, true, "nine stops and eleven targets are -5.15 stops");
    assert.equal(healthOf(trades(9, 20).map(order => ({ ...order, volume: 0.1, profit: order.profit * 10 }))).result, -5.15, "a larger size does not change it");
    assert.equal(healthOf([closed(-50, 1, { rationale: "Practice | M1 momentum: move 1.0 ATR, volume x1.0" }), closed(null, 2, { closed_at: null })]).trades, 0);
});

function desk(t, { recent, answer = 1, balance = 10_000 } = {}) {
    const state = { now: 0, asked: [] }, db = open(t);
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: (_owner, _agent, text, options) => "task-" + state.asked.push({ text, options }),
        result: () => ({ status: "completed", text: JSON.stringify({ action: "enter", risk: 5, contracts: answer, why: "كسر" }) }) };
    const env = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"222","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3", NEXUS_MT5_HIGH_RISK: "asia", NEXUS_MT5_AGENT_LOTS: "1" };
    const made = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => state.now, ledgerPath: () => ":memory:" }), [main] = made.desks;
    t.after(() => made.close());
    if (recent) history(db, recent);
    const send = (bars, i, dayStart) => {
        state.now = (bars[i].time + 60) * 1000;
        main.accept(JSON.stringify({ symbol: "XAUUSD", sentAt: bars[i].time + 60, account: { dayStart, lossPercent: 5 }, quote: { bid: bars[i].close, ask: bars[i].close + 0.1, time: bars[i].time + 60 }, candles: bars.slice(i - 69, i + 1) }));
    };
    const run = (dayStart = balance) => { const bars = day(at(9, 40), at(9, 45)); for (let i = 69; i < bars.length; i++) send(bars, i, dayStart); };
    return { made, main, state, run };
}

test("a trade may lose 2% of the wallet at the stop, and 5% only in a wild market", t => {
    const quiet = desk(t, { recent: 0.01 }), wild = desk(t, { recent: 0.02, answer: 10 }), unknown = desk(t);
    for (const item of [quiet, wild, unknown]) item.run();
    assert.deepEqual(quiet.state.asked[0].options.decisionSizes, [1, 2, 5], "200 dollars at about 25 a contract");
    assert.deepEqual(wild.state.asked[0].options.decisionSizes, [1, 2, 5, 10], "500 dollars at about 25 a contract");
    assert.deepEqual(unknown.state.asked[0].options.decisionSizes, [1, 2, 5]);
    assert.equal(wild.main.bridge.orders()[0].volume, 0.1);
    assert.match(wild.state.asked[0].text, /The market is wild now/);
    assert.doesNotMatch(quiet.state.asked[0].text, /The market is wild now/);
});

test("many other orders do not push the breakout's trades out of the alarm's sight", t => {
    const h = desk(t), { bridge } = h.main, plan = { volume: 0.01, referencePrice: 4000, stopLoss: 3950, takeProfit: 4020 };
    bridge.setDailyLoss(1e6);
    const trade = (symbol, rationale, profit) => {
        h.state.now += 60_000;
        const order = bridge.enqueueAgentOrder({ symbol, side: "buy", ...plan, rationale });
        bridge.claimNext("demo");
        bridge.report({ id: order.id, outcome: "filled", fillPrice: 4000, ticket: "1" });
        bridge.reportClosed({ id: order.id, profit });
    };
    h.state.now = at(10) * 1000;
    for (let i = 0; i < 20; i++) trade("XAUUSD", closed(0, 1).rationale, -50);
    for (let i = 0; i < 230; i++) trade("XAUUSD", "AI agent | M1 momentum: move 1.0 ATR, volume x1.0", 1);
    assert.deepEqual(h.main.health(), { trades: 20, result: -20, alarm: true, stopped: false });
});

test("after a 15% fall there is no question and no order, and the owner's stop and start lifts it", t => {
    const h = desk(t);
    h.main.accept(JSON.stringify({ symbol: "XAUUSD", sentAt: (h.state.now = at(0, 30) * 1000) / 1000, account: { dayStart: 12_000, lossPercent: 5 }, quote: { bid: 4000, ask: 4000.1, time: at(0, 30) } }));
    h.run(10_000);
    assert.equal(h.state.asked.length, 0);
    assert.equal(h.main.bridge.orders().length, 0);
    assert.equal(h.main.markets()[0].decision, "the account fell 15% from its highest, so it waits for the owner");
    assert.equal(h.main.health().stopped, true);
    h.made.setHalted(true);
    assert.equal(h.main.health().stopped, true);
    h.made.setHalted(false);
    assert.equal(h.main.health().stopped, false);
});
