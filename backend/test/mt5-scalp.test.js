"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { scalpSignals } = require("../services/mt5Scalp");
const { createDemoDesk } = require("../services/mt5DemoDesk");

const START = 1_800_000_000; // exactly on a minute, in seconds
const env = {
    NEXUS_MT5_DEMO_ACCOUNTS: JSON.stringify([{ login: "222", server: "Tickmill-Demo" }]),
    NEXUS_MT5_MAX_SPREAD: "50", NEXUS_MT5_MAX_DRIFT: "100", NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3"
};

// Sixty-nine quiet candles around the base, then the given last one.
function market(last, { base = 4000, unit = 1 } = {}) {
    const quiet = Array.from({ length: 69 }, (_, i) => ({ open: base, close: base + (i % 2 ? 0.1 : -0.1) * unit, high: base + unit / 2, low: base - unit / 2, volume: 100 }));
    const end = { open: base + last.open * unit, close: base + last.close * unit, high: base + last.high * unit, low: base + last.low * unit, volume: last.volume ?? 100 };
    return [...quiet, end].map((bar, i) => ({ ...bar, time: START - (70 - i) * 60 }));
}
const power = { open: 0, close: 2, high: 2.1, low: -0.1, volume: 400 };
const refused = { open: 0, close: 0.3, high: 0.4, low: -1.5 };
const mirror = ({ open, close, high, low, volume }) => ({ open: -open, close: -close, high: -low, low: -high, volume });
const found = (last, options) => scalpSignals(market(last, options)).map(({ rule, side }) => rule + " " + side);

test("a power candle needs size, volume and a close near its end, on both sides", () => {
    assert.deepEqual(found(power), ["powerCandle buy"]);
    assert.deepEqual(found(mirror(power)), ["powerCandle sell"]);
    assert.deepEqual(found({ ...power, volume: 150 }), [], "ordinary volume");
    assert.deepEqual(found({ ...power, high: 3 }), [], "closed far from its high");
    assert.deepEqual(found({ ...power, close: 1, high: 1.1 }), [], "too small");
    const [signal] = scalpSignals(market(power));
    assert.equal(signal.level, 4000);
    assert.ok(signal.atr > 1 && signal.atr < 1.2 && signal.volumeRatio > 3);
});

test("a refused level needs a new extreme of the hour, a long wick and a close back inside", () => {
    assert.deepEqual(found(refused), ["levelReject buy"]);
    assert.deepEqual(found(mirror(refused)), ["levelReject sell"]);
    assert.deepEqual(found({ ...refused, low: -0.4 }), [], "the level was not reached");
    assert.deepEqual(found({ open: -1.4, close: 0.3, high: 0.4, low: -1.5 }), [], "a body, not a wick");
    assert.deepEqual(found({ open: -0.8, close: -0.6, high: -0.5, low: -1.5 }), [], "still below the level");
    assert.equal(scalpSignals(market(refused))[0].level, 3998.5);
});

test("too little history, a market break and missing volume give no scalp", () => {
    const candles = market(power);
    assert.equal(scalpSignals(candles.slice(-61)).length, 0);
    assert.equal(scalpSignals(candles.slice(-62)).length, 1);
    assert.equal(scalpSignals(candles.map((bar, i) => i < 60 ? { ...bar, time: bar.time - 3600 } : bar)).length, 0);
    assert.equal(scalpSignals(candles.map(bar => ({ ...bar, volume: 0 }))).length, 0);
});

function openDesk(text = '{"action":"enter","risk":5,"why":"شمعة قوية"}') {
    const questions = [], db = new Database(":memory:");
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: (_owner, _agent, input) => "task-" + questions.push(input), result: () => ({ status: "completed", text }) };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => START * 1000, ledgerPath: () => ":memory:" });
    const report = (symbol, candles, spread) => {
        const bid = candles.at(-1).close;
        desk.desks[0].accept(JSON.stringify({ symbol, sentAt: START, account: { dayStart: 1000, lossPercent: 5 }, quote: { bid, ask: bid + spread, time: START }, candles }));
        return { note: desk.desks[0].markets().find(item => item.symbol === symbol).decision, orders: desk.desks[0].bridge.orders() };
    };
    return { questions, desk, report, close() { desk.close(); db.close(); } };
}

test("a gold scalp becomes an order only when the agent agrees, and it is told which rule fired", () => {
    const h = openDesk();
    try {
        const { orders: [order] } = h.report("XAUUSD", market(power), 0.1);
        assert.equal(order.status, "approved");
        assert.equal(order.volume, 0.01);
        assert.ok(order.stop_loss < order.reference_price && order.take_profit > order.reference_price);
        assert.match(order.rationale, /شمعة قوية \| M1 powerCandle: /);
        assert.match(h.questions[0], /one large candle on at least double volume/);
        assert.ok(h.questions[0].length <= 4000);
    } finally { h.close(); }
    const waits = openDesk('{"action":"wait","why":"غير واضح"}');
    try {
        const { note, orders } = waits.report("XAUUSD", market(refused), 0.1);
        assert.equal(note, "the AI agent chose to wait: غير واضح");
        assert.equal(orders.length, 0);
        assert.match(waits.questions[0], /low or high of the last hour was pierced and refused/);
    } finally { waits.close(); }
});

test("scalps are not used on bitcoin, and a wide spread stops them before the agent is asked", () => {
    const h = openDesk();
    try {
        assert.equal(h.report("BTCUSDT", market(power, { base: 50000, unit: 40 }), 4).note, "no momentum");
        assert.equal(h.report("XAUUSD", market(power), 0.9).note, "spread too high for this move, or the move has failed");
        assert.equal(h.questions.length, 0);
        assert.equal(h.desk.desks[0].bridge.orders().length, 0);
    } finally { h.close(); }
});
