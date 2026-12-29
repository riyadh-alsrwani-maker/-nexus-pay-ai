"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { createBotPasses, PassError } = require("../services/botPasses");

const START = 1_800_000_000_000, mine = { login: "555", server: "Tickmill-Demo" };
const env = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"111","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3" };
const refused = status => error => error instanceof PassError && error.status === status;

// A quiet hour, then a fast rise on three times the volume.
function sample(seconds, { burst = true, balance = 1000 } = {}) {
    const last = Math.floor(seconds / 60) * 60 - 60;
    let close = 4000;
    const candles = Array.from({ length: 70 }, (_, i) => {
        const open = close, moving = burst && i >= 65;
        if (moving) close = open + 2;
        return { time: last - (69 - i) * 60, open, close, high: Math.max(open, close) + 0.5, low: Math.min(open, close) - 0.5, volume: moving ? 300 : 100 };
    });
    return JSON.stringify({ symbol: "XAUUSD", sentAt: seconds, account: { dayStart: balance, lossPercent: 50 }, quote: { bid: close, ask: close + 0.1, time: seconds }, candles });
}
function open(t, prepare = () => {}) {
    const db = new Database(":memory:"), seconds = () => Math.floor(now / 1000);
    let now = START - 20_000;
    prepare(db);
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: () => "task", result: () => ({ status: "completed", text: '{"action":"enter","risk":20,"why":"زخم"}' }) };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => now, ledgerPath: () => ":memory:" });
    const passes = createBotPasses(db, { secret: "s".repeat(40), desk, env, clock: () => now, ledgerPath: () => ":memory:" });
    t.after(() => { passes.close(); desk.close(); db.close(); });
    desk.desks[0].accept(sample(seconds(), { burst: false }));
    now += 20_000;
    const [code] = passes.issue(1, { plan: "day", count: 1 });
    const start = more => passes.activate({ code, ...mine, accepted: true, ...more });
    // The size of the order this customer gets with a given balance.
    const order = balance => {
        const item = passes.find(JSON.stringify(["demo", mine.login, mine.server]));
        item.accept(sample(seconds(), { balance }));
        desk.desks[0].accept(sample(seconds()));
        return item.bridge.orders(1)[0];
    };
    return { passes, code, start, order };
}

test("a customer chooses from 1 to 100 contracts of 0.01 lot, and more than one needs its own agreement", t => {
    const h = open(t);
    for (const contracts of [0, 101, 1.5, "5", -1, null]) assert.throws(() => h.start({ contracts, sizeAccepted: true }), refused(400), String(contracts));
    for (const sizeAccepted of [undefined, false, "true"]) assert.throws(() => h.start({ contracts: 5, sizeAccepted }), refused(400));
    assert.equal(h.passes.status(h.code).state, "unused", "a refused size does not start the clock");
    assert.equal(h.start({ contracts: 5, sizeAccepted: true }).contracts, 5);
    assert.equal(h.order(100_000).volume, 0.05);
});

test("without a choice the size stays one contract", t => {
    const h = open(t);
    assert.equal(h.start().contracts, 1);
    assert.equal(h.order(100_000).volume, 0.01);
});

test("a hundred contracts are one lot when the balance carries them, and fewer when it does not", t => {
    const rich = open(t), small = open(t), tiny = open(t);
    for (const h of [rich, small, tiny]) h.start({ contracts: 100, sizeAccepted: true });
    assert.equal(rich.order(1_000_000).volume, 1);
    const { volume, reference_price: entry, stop_loss: stop } = small.order(2000), loss = volume * 100 * (entry - stop);
    assert.ok(volume > 0.01 && volume < 1);
    assert.ok(loss <= 100 && loss + (entry - stop) > 100, "the most that keeps one loss within 5% of 2000");
    assert.equal(tiny.order(50).volume, 0.01, "one contract is the smallest; the terminal's own limits still decide");
});

test("the size can be changed while the pass runs, for the next trade", t => {
    const h = open(t), change = more => h.passes.resize({ code: h.code, ...more });
    assert.throws(() => change({ contracts: 3, sizeAccepted: true }), refused(409), "not started yet");
    h.start();
    assert.throws(() => change({ contracts: 3 }), refused(400));
    assert.equal(change({ contracts: 3, sizeAccepted: true }).contracts, 3);
    assert.equal(h.start().contracts, 3, "entering the code again keeps the size");
    assert.equal(h.order(100_000).volume, 0.03);
});

test("passes sold before this change keep one contract", t => {
    const h = open(t, db => db.exec(`CREATE TABLE bot_passes (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL,
        salt TEXT NOT NULL, plan TEXT NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL, started_at INTEGER, expires_at INTEGER,
        login TEXT, server TEXT, connected_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0) STRICT`));
    assert.equal(h.start().contracts, 1);
});
