"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { createSessionBreakout } = require("../services/mt5SessionBreakout");
const { parseHighRisk } = require("../services/mt5HighRisk");

const MIDNIGHT = Date.UTC(2027, 0, 13, 22) / 1000; // 0:00 broker time on 14 January: 17:00 in New York
const at = (hour, minute = 0) => MIDNIGHT + hour * 3600 + minute * 60;

// One bar a minute. The range from 2:00 to 9:00 is 3990 to 4010; move changes the close from a given time on.
function day({ until, from = at(1), move = () => 4000, start = 0 }) {
    const bars = [];
    for (let time = from + start; time < until; time += 60) {
        const close = move(time), edge = time === at(5) ? 10 : 1;
        bars.push({ time, open: close, close, high: close + edge, low: close - edge, volume: 100 });
    }
    return bars;
}
const up = time => (time >= at(9, 40) ? 4012 : 4000), down = time => (time >= at(9, 40) ? 3988 : 4000);
// What each minute's report of 70 candles gives, as [time, signal].
function replay(bars, breakout = createSessionBreakout()) {
    return bars.flatMap((bar, i) => { const found = i >= 69 && breakout.observe(bars.slice(i - 69, i + 1)); return found ? [[bar.time, found]] : []; });
}

test("the first quarter-hour close beyond the Asia range is the day's only signal", () => {
    const found = replay(day({ until: at(18), move: up }));
    assert.equal(found.length, 1);
    const [[time, signal]] = found;
    assert.equal(time, at(9, 44), "the candle that ends at 9:45");
    assert.deepEqual([signal.side, signal.level, signal.fixed], ["buy", 4010, { stop: 20, target: 7 }]);
    assert.equal(replay(day({ until: at(18), move: down }))[0][1].side, "sell");
});

test("there is no signal inside the range, after 18:00, or when part of the range was missed", () => {
    assert.deepEqual(replay(day({ until: at(20) })), []);
    assert.deepEqual(replay(day({ until: at(20), move: time => (time >= at(18) ? 4012 : 4000) })), []);
    assert.deepEqual(replay(day({ from: at(4, 30), until: at(18), move: up })), []);
});

test("the hours follow New York in summer as well", () => {
    const shift = Date.UTC(2027, 6, 13, 21) / 1000 - MIDNIGHT;
    const summer = day({ until: at(18), move: up }).map(bar => ({ ...bar, time: bar.time + shift }));
    assert.deepEqual(replay(summer).map(([time]) => time), [at(9, 44) + shift]);
});

test("a break that is seen late is not traded, and the day is over", () => {
    const bars = day({ until: at(12), move: up }), breakout = createSessionBreakout(), gap = bars.findIndex(bar => bar.time === at(9, 30));
    replay(bars.slice(0, gap), breakout);
    assert.equal(breakout.observe(bars.slice(gap - 40, gap + 30)), null);
    assert.deepEqual(replay(bars.slice(gap), breakout), []);
});

test("a break against the move of the last twelve hours is not traded, and one with it is", () => {
    const night = { from: at(-6), until: at(18) }; // the evening before is part of the move
    const start = level => time => (time < at(1) ? level : up(time));
    assert.equal(replay(day({ ...night, move: start(4008) })).length, 0, "the price fell before this upward break");
    assert.deepEqual(replay(day({ ...night, move: start(3992) })).map(([time, { side }]) => [time, side]), [[at(9, 44), "buy"]]);
});

function desk(t, setting) {
    const state = { now: 0, questions: [] }, db = new Database(":memory:");
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: (_owner, _agent, text) => "task-" + state.questions.push(text),
        result: () => ({ status: "completed", text: '{"action":"enter","risk":5,"why":"كسر النطاق"}' }) };
    const env = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"222","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3", NEXUS_MT5_HIGH_RISK: setting };
    const made = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => state.now, ledgerPath: () => ":memory:" }), [main] = made.desks;
    t.after(() => { made.close(); db.close(); });
    const run = bars => bars.forEach((bar, i) => {
        if (i < 69) return;
        state.now = (bar.time + 60) * 1000;
        main.accept(JSON.stringify({ symbol: "XAUUSD", sentAt: bar.time + 60, account: { dayStart: 10_000, lossPercent: 5 }, quote: { bid: bar.close, ask: bar.close + 0.1, time: bar.time + 60 }, candles: bars.slice(i - 69, i + 1) }));
    });
    return { made, main, state, run };
}

test("the setting asia trades only this strategy, on the demo, with the range as its stop", t => {
    assert.deepEqual(parseHighRisk("asia"), { session: true });
    const h = desk(t, "asia");
    h.run(day({ until: at(9, 45), move: up }));
    const orders = h.main.bridge.orders();
    assert.equal(orders.length, 1);
    assert.equal(orders[0].side, "buy");
    assert.ok(Math.abs(orders[0].stop_loss - 3992.1) < 1e-6 && Math.abs(orders[0].take_profit - 4019.1) < 1e-6);
    assert.match(orders[0].rationale, /^High risk, stop 20 and target 7 dollars.*M1 asiaBreakout/);
    assert.match(h.state.questions[0], /Asia/);
    assert.doesNotMatch(h.state.questions[0], /quickBreak/);
    assert.equal(h.main.canSend(orders[0]), true);
    assert.equal(h.made.deciding("XAUUSD"), false, "customers do not copy it");
});

test("before the break the owner's page says what the bot waits for", t => {
    const h = desk(t, "asia");
    h.run(day({ until: at(9, 30) }));
    assert.equal(h.main.markets()[0].decision, "waiting for the day's break of the Asia range");
});
