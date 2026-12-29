"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { highRiskSignals } = require("../services/mt5HighRiskSetups");

const NOON = Date.UTC(2027, 0, 13, 17) / 1000, NIGHT = Date.UTC(2027, 0, 14, 2) / 1000; // 12:00 and 21:00 in New York
const SUMMER_EIGHT = Date.UTC(2027, 6, 14, 12, 1) / 1000; // 8:01 in New York, so the last candle opened at 8:00
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " is not " + b);

// A calm fall, then a candle that swallows the last one. sign -1 mirrors it.
function engulfed(end, sign = 1) {
    const prices = Array.from({ length: 69 }, (_, i) => [4000 - sign * i * 0.5, 4000 - sign * (i + 1) * 0.5]);
    return [...prices, [4000 - sign * 34.6, 4000 - sign * 32]].map(([open, close], i) => ({ time: end - (70 - i) * 60, open, close,
        high: Math.max(open, close) + 0.1, low: Math.min(open, close) - 0.1, volume: 100 }));
}
// A slow rise above the average, then a dip to it that is bought.
function bounced(end) {
    return Array.from({ length: 70 }, (_, i) => {
        const open = 4000 + i * 0.1, close = open + 0.1;
        return { time: end - (70 - i) * 60, open, close, high: close + 0.05, low: i === 69 ? open - 6 : open - 0.05, volume: 100 };
    });
}

test("the two entries fire on both sides, with their own stop and target", () => {
    const [buy] = highRiskSignals(engulfed(NOON)), [sell] = highRiskSignals(engulfed(NOON, -1)), [bounce] = highRiskSignals(bounced(NOON));
    assert.deepEqual([buy.rule, buy.side, sell.rule, sell.side], ["engulfing", "buy", "engulfing", "sell"]);
    assert.deepEqual([bounce.rule, bounce.side], ["vwapBounce", "buy"]);
    assert.deepEqual(buy.fixed, { stop: 5, target: 15 });
    assert.ok(buy.level < engulfed(NOON).at(-1).close && sell.level > engulfed(NOON, -1).at(-1).close);
});

test("they follow New York time in summer and winter, and stay quiet at night", () => {
    assert.equal(highRiskSignals(engulfed(SUMMER_EIGHT)).length, 1);
    assert.deepEqual(highRiskSignals(engulfed(SUMMER_EIGHT - 60)), []);
    assert.deepEqual(highRiskSignals(engulfed(NIGHT)), []);
});

test("they stay quiet after a gap, on little history and without volume", () => {
    const bars = engulfed(NOON);
    assert.deepEqual(highRiskSignals(bars.slice(1)), []);
    assert.deepEqual(highRiskSignals(bars.map((bar, i) => (i < 60 ? { ...bar, time: bar.time - 3600 } : bar))), []);
    assert.deepEqual(highRiskSignals(bars.map(bar => ({ ...bar, volume: 0 }))), []);
});

test("an extra entry becomes an order with a 5 dollar stop, only in the high-risk mode", t => {
    const orders = setting => {
        const db = new Database(":memory:"), questions = [], bars = engulfed(NOON), bid = bars.at(-1).close;
        const runtime = { activeOwnerId: () => 1, ready: () => true, submit: (_owner, _agent, text) => "task-" + questions.push(text),
            result: () => ({ status: "completed", text: '{"action":"enter","risk":5,"why":"زخم"}' }) };
        const env = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"222","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3", ...setting };
        const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => NOON * 1000, ledgerPath: () => ":memory:" });
        t.after(() => { desk.close(); db.close(); });
        desk.desks[0].accept(JSON.stringify({ symbol: "XAUUSD", sentAt: NOON, account: { dayStart: 1000, lossPercent: 5 }, quote: { bid, ask: bid + 0.1, time: NOON }, candles: bars }));
        return { list: desk.desks[0].bridge.orders(), canSend: desk.desks[0].canSend, questions };
    };
    const { list: [order], canSend, questions } = orders({ NEXUS_MT5_HIGH_RISK: "1:3" });
    near(order.reference_price - order.stop_loss, 5);
    near(order.take_profit - order.reference_price, 15);
    assert.match(order.rationale, /^High risk, stop 5 and target 15 dollars.*engulfing/);
    assert.match(questions[0], /swallowed the one before/);
    assert.equal(canSend(order), true);
    assert.equal(orders({}).list.length, 0);
});
