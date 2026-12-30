"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { createHmac, createHash } = require("node:crypto");
const express = require("express");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { createBotPasses, PassError, PASS_PLANS, CAPACITY } = require("../services/botPasses");
const { createEaRouter } = require("../routes/executionEa");
const { createBotPassRouters } = require("../routes/botPasses");
const { checkClaims } = require("../services/claimCheck");

const HOUR = 3_600_000, START = 1_800_000_000_000; // exactly on a minute
const secret = "bot-pass-test-" + "a".repeat(40);
const ownerAccount = { login: "111", server: "Tickmill-Demo" };
const mine = { login: "555", server: "Tickmill-Demo" };
const real = { login: "777", server: "Tickmill-Live" };
const REAL_ON = { NEXUS_BOT_PASS_REAL_ENABLED: "true", NEXUS_BOT_PASS_LICENCE: "test-licence" };
const env = { NEXUS_MT5_DEMO_ACCOUNTS: JSON.stringify([ownerAccount]), NEXUS_MT5_MAX_SPREAD: "50", NEXUS_MT5_MAX_DRIFT: "100",
    NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3" };

// A quiet hour, then five candles of two dollars each on three times the volume.
function sample(seconds, { burst = true, bid, symbol = "XAUUSD", spread = 0.1, lossPercent = 50 } = {}) {
    const last = Math.floor(seconds / 60) * 60 - 60;
    let close = 4000;
    const candles = Array.from({ length: 70 }, (_, i) => {
        const open = close, moving = burst && i >= 65;
        if (moving) close = open + 2;
        return { time: last - (69 - i) * 60, open, close, high: Math.max(open, close) + 0.5, low: Math.min(open, close) - 0.5, volume: moving ? 300 : 100 };
    });
    const price = bid ?? close;
    return JSON.stringify({ symbol, sentAt: seconds, account: { dayStart: 1000, lossPercent }, quote: { bid: price, ask: price + spread, time: seconds }, candles });
}

function open(t, { text = '{"action":"enter","risk":20,"why":"زخم واضح"}', extra = {} } = {}) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bot-pass-")), db = new Database(":memory:");
    let now = START - 20_000; // the main bot reports in the minute before, so its next report brings a new candle
    const clock = () => now, model = { status: "completed", text }, asked = [];
    const runtime = { activeOwnerId: () => 1, ready: () => h.ready, result: () => model, submit: (_owner, _agent, input) => "task-" + asked.push(input) };
    const desk = createDemoDesk({ db, secret, runtime, env, clock, ledgerPath: () => ":memory:" });
    const make = () => createBotPasses(db, { secret, desk, env: { ...env, ...extra }, clock, ledgerPath: key => path.join(folder, key + ".sqlite") });
    const h = { db, desk, folder, model, asked, ready: true, passes: make(), advance: ms => { now += ms; }, seconds: () => Math.floor(now / 1000),
        main: options => desk.desks[0].accept(sample(Math.floor(now / 1000), options)),
        restart() { h.passes.close(); h.passes = make(); },
        code: (plan = "day") => h.passes.issue(1, { plan, count: 1 })[0],
        start: (code, account = mine) => h.passes.activate({ code, ...account, accepted: true }),
        testPassed: ready => { desk.desks[0].readiness = () => ({ ready, checks: [] }); },
        startReal: (code, account = real, agreed = { realMoney: true }) => h.passes.activate({ code, ...account, accepted: true, ...agreed }),
        terminal: (account = mine) => h.passes.find(JSON.stringify([account.server.endsWith("-Live") ? "live" : "demo", account.login, account.server])) };
    t.after(() => { h.passes.close(); desk.close(); db.close(); fs.rmSync(folder, { recursive: true, force: true }); });
    h.main({ burst: false });
    h.advance(20_000);
    return h;
}
const refused = status => error => error instanceof PassError && error.status === status;

test("a trial day is 20 SAR, a day 100 SAR and a week 500 SAR", () => {
    assert.deepEqual(PASS_PLANS.map(({ id, hours, price }) => [id, hours, price]), [["trial", 24, 20], ["day", 24, 100], ["week", 168, 500]]);
});

test("the clock starts on activation, not on purchase, and ends by itself", t => {
    const h = open(t), code = h.code();
    h.advance(30 * 24 * HOUR);
    h.main({ burst: false });
    assert.equal(h.passes.status(code).state, "unused");
    const pass = h.start(code);
    assert.equal(pass.state, "active");
    assert.equal(Date.parse(pass.expiresAt) - Date.parse(pass.now), 24 * HOUR);
    h.advance(24 * HOUR - 1);
    assert.equal(h.passes.status(code).state, "active");
    h.advance(1);
    const ended = h.passes.status(code);
    assert.equal(ended.state, "expired");
    assert.equal(ended.secret, undefined, "no key after the end");
    assert.throws(() => h.start(code), refused(410), "the same code cannot start again");
});

test("the trial is a full day, once for each MT5 account", t => {
    const h = open(t), first = h.code("trial"), second = h.code("trial"), pass = h.start(first);
    assert.equal(Date.parse(pass.expiresAt) - Date.parse(pass.now), 24 * HOUR);
    h.advance(25 * HOUR);
    h.main({ burst: false });
    assert.throws(() => h.start(second), refused(409), "the same account again");
    assert.equal(h.passes.status(second).state, "unused", "the refused code is not used up");
    assert.equal(h.start(second, { ...mine, login: "556" }).state, "active", "another account");
    assert.throws(() => h.start(second), refused(409), "nor by correcting the account afterwards");
    assert.equal(h.start(h.code("day")).state, "active", "a normal day is always possible");
});

test("a mistyped account does not use up its trial", t => {
    const h = open(t), code = h.code("trial");
    h.start(code, { ...mine, login: "999" });
    h.start(code);
    assert.equal(h.start(h.code("trial"), { ...mine, login: "999" }).state, "active");
});

test("a week lasts seven days", t => {
    const h = open(t), pass = h.start(h.code("week"));
    assert.equal(Date.parse(pass.expiresAt) - Date.parse(pass.now), 7 * 24 * HOUR);
});

test("entering the code again shows the same pass and never adds time", t => {
    const h = open(t), code = h.code(), first = h.start(code);
    h.advance(5 * HOUR);
    const again = h.start(code.toLowerCase().replaceAll("-", " "));
    assert.equal(again.expiresAt, first.expiresAt);
    assert.equal(again.secret, first.secret);
    assert.match(first.secret, /^[a-f0-9]{64}$/);
});

test("an unknown server is refused, and the risk must be read and agreed", t => {
    const h = open(t), code = h.code();
    for (const bad of [{ login: "555", server: "GTCGlobalTrade-Server" }, { login: "0", server: "Tickmill-Demo" },
        { login: 555, server: "Tickmill-Demo" }, { login: "555" }, {}]) assert.throws(() => h.start(code, bad), refused(400), JSON.stringify(bad));
    for (const accepted of [undefined, false, "true"]) assert.throws(() => h.passes.activate({ code, ...mine, accepted }), refused(400));
    assert.equal(h.passes.status(code).state, "unused", "a refused activation does not start the clock");
    assert.equal(h.passes.find(JSON.stringify(["live", mine.login, mine.server])), null);
});

test("a real account needs the owner's switch, the licence and a passed demo, all three", t => {
    for (const [extra, ready, locks] of [[{}, true, ["switch", "licence"]], [{ NEXUS_BOT_PASS_REAL_ENABLED: "true" }, true, ["licence"]],
        [{ ...REAL_ON, NEXUS_BOT_PASS_LICENCE: "  " }, true, ["licence"]], [REAL_ON, false, ["demo"]]]) {
        const h = open(t, { extra }), code = h.code();
        h.testPassed(ready);
        assert.throws(() => h.startReal(code), refused(503));
        assert.equal(h.passes.status(code).state, "unused", "the clock does not start");
        assert.equal(h.passes.overview().real, false);
        assert.deepEqual(h.passes.ownerView(1).real, { open: false, locks });
        assert.equal(h.start(code).kind, "demo", "the same code still works on a demo account");
    }
});

test("the public overview does not read the demo's trades while real accounts are switched off", t => {
    const h = open(t);
    h.desk.desks[0].readiness = () => { throw new Error("read"); };
    assert.equal(h.passes.overview().real, false);
});

test("a real pass starts only with its own agreement to use real money", t => {
    const h = open(t, { extra: REAL_ON }), code = h.code();
    h.testPassed(true);
    assert.equal(h.passes.overview().real, true);
    for (const agreed of [{}, { realMoney: false }, { realMoney: "true" }]) assert.throws(() => h.startReal(code, real, agreed), refused(400));
    assert.equal(h.passes.status(code).state, "unused");
    assert.equal(h.startReal(code).kind, "real");
    assert.equal(h.passes.ownerView(1).passes[0].kind, "real");
});

test("a real pass follows the decision with 0.01 lots and 5%, and only as a real account", t => {
    const h = open(t, { extra: REAL_ON });
    h.testPassed(true);
    h.startReal(h.code());
    assert.equal(h.passes.find(JSON.stringify(["demo", real.login, real.server])), null, "a terminal cannot name the other kind");
    h.terminal(real).accept(sample(h.seconds(), { bid: 4010 }));
    h.main();
    const { bridge, canSend, account } = h.terminal(real);
    assert.equal(account.mode, "live");
    assert.throws(() => bridge.claimNext("demo", canSend), "a demo terminal gets nothing from a real queue");
    const order = bridge.claimNext("live", canSend);
    assert.equal(order.volume, 0.01);
    assert.ok(order.stop_loss < 4010);
    bridge.report({ id: order.id, outcome: "filled", fillPrice: 4010.1, ticket: "1" });
    bridge.reportClosed({ id: order.id, profit: -50 });
    assert.equal(bridge.status().dailyLossLimitReached, true, "5% of 1000");
});

test("a running real pass gets no orders once the demo stops passing, and a demo pass goes on", t => {
    const h = open(t, { extra: REAL_ON }), code = h.code();
    h.testPassed(true);
    h.startReal(code);
    h.start(h.code());
    for (const account of [real, mine]) h.terminal(account).accept(sample(h.seconds(), { bid: 4010 }));
    h.main();
    h.testPassed(false);
    assert.equal(h.terminal(real).bridge.claimNext("live"), null, "a waiting order is withheld");
    assert.equal(h.passes.status(code).source, true, "the main bot itself still runs");
    assert.equal(h.passes.status(code).locked, true, "the customer sees the true reason");
    assert.ok(h.terminal(mine).bridge.claimNext("demo"));
    assert.equal(h.startReal(code).state, "active", "entering the code again still shows the pass");
});

test("a demo pass moves to a real account only through the same checks", t => {
    const h = open(t, { extra: REAL_ON }), code = h.code(), first = h.start(code);
    h.testPassed(false);
    assert.throws(() => h.startReal(code), refused(503));
    h.testPassed(true);
    assert.throws(() => h.startReal(code, real, {}), refused(400));
    const moved = h.startReal(code);
    assert.equal(moved.kind, "real");
    assert.equal(moved.expiresAt, first.expiresAt, "without new time");
    assert.equal(h.terminal(), null);
});

test("wrong codes are refused", t => {
    const h = open(t);
    for (const bad of [undefined, 5, "", "BOT-AAAAA-AAAAA-AAAAA", "x".repeat(500)]) {
        assert.throws(() => h.passes.status(bad), refused(401));
        assert.throws(() => h.start(bad), refused(401));
    }
});

test("codes and terminal keys are not kept in the database", t => {
    const h = open(t), code = h.code(), { secret: key } = h.start(code);
    const saved = JSON.stringify(h.db.prepare("SELECT * FROM bot_passes").all());
    assert.ok(!saved.includes(code) && !saved.includes(key));
});

test("one account at a time, and never the owner's", t => {
    const h = open(t);
    h.start(h.code());
    assert.throws(() => h.start(h.code()), refused(409), "this account already has a running pass");
    assert.throws(() => h.start(h.code(), ownerAccount), refused(409));
    h.start(h.code(), { ...mine, login: "556" });
});

test("a mistyped account can be corrected until MT5 connects, without new time", t => {
    const h = open(t), code = h.code(), first = h.start(code, { ...mine, login: "999" });
    h.advance(HOUR);
    const fixed = h.start(code);
    assert.equal(fixed.login, mine.login);
    assert.equal(fixed.expiresAt, first.expiresAt);
    assert.equal(h.terminal({ ...mine, login: "999" }), null);
    h.terminal().accept(sample(h.seconds()));
    assert.throws(() => h.start(code, { ...mine, login: "777" }), refused(409));
});

test("the time does not start while the main bot is not running", t => {
    const h = open(t), code = h.code();
    h.desk.setHalted(true);
    assert.throws(() => h.start(code), refused(503));
    h.desk.setHalted(false);
    h.desk.setMarket("gold", false);
    assert.throws(() => h.start(code), refused(503));
    h.desk.setMarket("gold", true);
    h.advance(60_000);
    assert.throws(() => h.start(code), refused(503), "the main terminal stopped reporting");
    assert.equal(h.passes.status(code).state, "unused");
    h.main({ burst: false });
    assert.equal(h.start(code).state, "active");
});

test("the places are limited and an ended pass frees its place", t => {
    const h = open(t);
    for (let i = 0; i < CAPACITY; i++) h.start(h.code(), { ...mine, login: String(1000 + i) });
    const code = h.code();
    assert.throws(() => h.start(code), refused(503));
    h.advance(24 * HOUR);
    h.main({ burst: false });
    assert.equal(h.start(code).state, "active");
});

test("a running pass follows the main bot's decision with 0.01 lots and 5% at most", t => {
    const h = open(t);
    h.start(h.code());
    h.terminal().accept(sample(h.seconds(), { bid: 4010 }));
    assert.equal(h.main(), "OK\n");
    const { bridge, canSend } = h.terminal(), order = bridge.claimNext("demo", canSend);
    assert.equal(order.symbol, "XAUUSD");
    assert.equal(order.side, "buy");
    assert.equal(order.volume, 0.01);
    assert.ok(order.stop_loss < 4010 && order.take_profit > 4010.1);
    assert.equal(h.terminal().riskOf(order.id), 5);
    bridge.report({ id: order.id, outcome: "filled", fillPrice: 4010.1, ticket: "1" });
    bridge.reportClosed({ id: order.id, profit: -50 });
    assert.equal(bridge.status().dailyLossLimitReached, true, "5% of 1000, although the terminal allows 50%");
    assert.equal(h.asked.length, 1, "passes ask the model nothing");
});

test("a customer's prices never reach the model or the owner's account", t => {
    const h = open(t);
    h.start(h.code());
    h.terminal().accept(sample(h.seconds()));
    assert.equal(h.asked.length, 0);
    assert.equal(h.desk.desks[0].bridge.orders().length, 0);
});

test("no order without a decision, a fresh price, or a price near the main bot's", t => {
    const wait = open(t, { text: '{"action":"wait","why":"غير واضح"}' });
    wait.start(wait.code());
    wait.terminal().accept(sample(wait.seconds()));
    wait.main();
    assert.equal(wait.terminal().bridge.orders().length, 0);

    const h = open(t);
    h.start(h.code());
    h.main();
    assert.equal(h.terminal().bridge.orders().length, 0, "the customer's MT5 is not connected");

    const far = open(t);
    far.start(far.code());
    far.terminal().accept(sample(far.seconds(), { bid: 4020 }));
    far.main();
    assert.equal(far.terminal().bridge.orders().length, 0);
});

test("at the end a waiting order is withheld, while an open trade can still be reported", t => {
    const h = open(t);
    h.start(h.code());
    h.advance(24 * HOUR - 20_000);
    h.main({ burst: false });
    h.terminal().accept(sample(h.seconds(), { bid: 4010 }));
    h.advance(1000);
    const desk = h.terminal();
    const order = desk.bridge.enqueueAgentOrder({ symbol: "XAUUSD", side: "buy", volume: 0.01, referencePrice: 4010.1, stopLoss: 4004, takeProfit: 4040 });
    assert.equal(order.status, "approved");
    assert.equal(desk.ended(), false);
    h.advance(19_000);
    assert.equal(desk.ended(), true);
    assert.equal(desk.bridge.claimNext("demo"), null);
    assert.equal(desk.bridge.enqueueAgentOrder({ symbol: "XAUUSD", side: "sell", volume: 0.01, referencePrice: 4010, stopLoss: 4020 }), null);
    assert.ok(h.terminal(), "results are still accepted after the end");
    h.advance(8 * 24 * HOUR);
    assert.equal(h.terminal(), null, "and refused a week later");
});

test("the owner's stop and a revoked code end new orders at once", t => {
    const h = open(t), code = h.code();
    h.start(code);
    h.terminal().accept(sample(h.seconds()));
    h.desk.setHalted(true);
    assert.equal(h.terminal().bridge.locked(), true);
    h.desk.setHalted(false);
    assert.equal(h.terminal().bridge.locked(), false);
    const [{ id }] = h.passes.ownerView(1).passes;
    assert.equal(h.passes.revoke(2, id), false, "another owner");
    assert.equal(h.passes.revoke(1, id), true);
    assert.equal(h.terminal().bridge.locked(), true);
    assert.equal(h.passes.status(code).state, "revoked");
    assert.throws(() => h.start(code), refused(403));
});

test("a restart keeps the remaining time and the trades", t => {
    const h = open(t), code = h.code(), before = h.start(code);
    h.terminal().accept(sample(h.seconds(), { bid: 4010 }));
    h.main();
    const { id } = h.terminal().bridge.claimNext("demo");
    h.terminal().bridge.report({ id, outcome: "filled", fillPrice: 4010.1, ticket: "1" });
    h.restart();
    const after = h.passes.status(code);
    assert.equal(after.expiresAt, before.expiresAt);
    assert.equal(after.secret, before.secret);
    assert.equal(after.terminal, "waiting");
    assert.equal(after.openTrades, 1);
    assert.equal(h.terminal().bridge.symbolBusy("XAUUSD"), true);
});

// Leaves the pass with an order its terminal has taken.
function takeOrder(h) {
    h.terminal().accept(sample(h.seconds(), { bid: 4010 }));
    h.main();
    return h.terminal().bridge.claimNext("demo").id;
}

test("a second pass on the same account starts clean, whatever the first one left behind", t => {
    const h = open(t), first = h.code("day");
    h.start(first);
    const id = takeOrder(h); // never confirmed
    h.advance(25 * HOUR);
    h.main({ burst: false });
    const next = h.code();
    h.start(next);
    assert.equal(h.terminal().bridge.symbolBusy("XAUUSD"), false);
    assert.equal(h.terminal().bridge.awaitingBroker(), undefined);
    assert.equal(h.terminal().bridge.reportClosed({ id, profit: 3 }).duplicate, true, "a late result of the first pass is taken, so MT5 stops sending it");
    assert.equal(h.passes.status(next).closedTrades, 0);
});

test("looking up an old code does not disturb the pass that runs on its account, or show its trades", t => {
    const h = open(t), old = h.code();
    h.start(old);
    h.advance(25 * HOUR);
    h.main({ burst: false });
    const code = h.code();
    h.start(code);
    h.advance(60_000); // the main bot decides only on a new candle
    const id = takeOrder(h);
    h.terminal().bridge.report({ id, outcome: "filled", fillPrice: 4010.1, ticket: "1" });
    const seen = h.passes.status(old);
    assert.equal(seen.state, "expired");
    assert.equal(seen.openTrades, 0);
    const now = h.passes.status(code);
    assert.equal(now.terminal, "connected");
    assert.equal(now.openTrades, 1);
});

test("a corrected account works even when a later pass on it has ended", t => {
    const h = open(t), week = h.code("week"), day = h.code();
    h.start(week, { ...mine, login: "999" });
    h.advance(HOUR);
    h.main({ burst: false });
    h.start(day);
    h.advance(25 * HOUR);
    const fixed = h.start(week);
    assert.equal(h.terminal().ended(), false);
    h.terminal().accept(sample(h.seconds()));
    assert.equal(h.passes.status(week).terminal, "connected");
    assert.equal(fixed.login, mine.login);
});

test("changing the account again and again leaves one ledger file for the code", t => {
    const h = open(t), code = h.code();
    for (let i = 1; i <= 30; i++) h.start(code, { ...mine, login: String(2000 + i) });
    assert.equal(fs.readdirSync(h.folder).filter(name => name.endsWith(".sqlite")).length, 1);
});

test("an order MT5 never confirmed is shown, and only the owner can settle it", t => {
    const h = open(t), code = h.code();
    h.start(code);
    const id = takeOrder(h), pass = () => h.passes.ownerView(1).passes[0];
    assert.equal(pass().stuck, false, "it may still be confirmed");
    h.advance(6 * 60_000);
    assert.equal(pass().stuck, true);
    assert.equal(h.passes.status(code).stuck, true);
    assert.equal(h.passes.settle(2, pass().id), false, "another owner");
    assert.equal(h.passes.settle(1, pass().id), true);
    assert.equal(h.passes.settle(1, pass().id), false, "nothing is left to settle");
    assert.equal(h.terminal().bridge.orders().find(order => order.id === id).status, "failed");
    assert.equal(h.passes.status(code).stuck, false);
    assert.equal(h.terminal().bridge.symbolBusy("XAUUSD"), false);
});

test("the time does not start while the main bot cannot take a decision", t => {
    const h = open(t), code = h.code();
    h.ready = false;
    assert.throws(() => h.start(code), refused(503), "the AI model is not available");
    h.ready = true;
    const { bridge } = h.desk.desks[0], order = bridge.enqueueAgentOrder({ symbol: "XAUUSD", side: "buy", volume: 0.01, referencePrice: 4000.1, stopLoss: 3990, takeProfit: 4040 });
    bridge.claimNext("demo");
    bridge.report({ id: order.id, outcome: "filled", fillPrice: 4000.1, ticket: "1" });
    assert.equal(h.desk.deciding("XAUUSD"), true, "an open trade is only a pause");
    bridge.reportClosed({ id: order.id, profit: -600 });
    assert.throws(() => h.start(code), refused(503), "the main bot has reached its daily loss limit");
    assert.equal(h.passes.status(code).state, "unused");
});

test("a pass that fails does not stop the main bot's own order", t => {
    const h = open(t);
    h.desk.onEnter(() => { throw new Error("broken pass"); });
    const log = console.error;
    console.error = () => {};
    try { h.main(); } finally { console.error = log; }
    assert.equal(h.desk.desks[0].bridge.orders().length, 1);
});

test("a pass follows again after a restart", t => {
    const h = open(t);
    h.start(h.code());
    h.restart();
    assert.ok(takeOrder(h));
});

test("the list keeps every code that can still be used", t => {
    const h = open(t), code = h.code();
    h.passes.issue(1, { plan: "day", count: 100 });
    h.passes.issue(1, { plan: "day", count: 100 });
    assert.ok(h.passes.ownerView(1).passes.some(pass => pass.hint === code.slice(-5)));
});

test("the owner's list shows the state and time, never a code or key", t => {
    const h = open(t), code = h.code();
    h.passes.issue(1, { plan: "week", count: 2, note: " سلة " });
    const { secret: key } = h.start(code), view = h.passes.ownerView(1);
    assert.deepEqual(view.counts, { unused: 2, active: 1, expired: 0, revoked: 0 });
    assert.equal(view.capacity, CAPACITY);
    assert.ok(!JSON.stringify(view).includes(code) && !JSON.stringify(view).includes(key));
    assert.equal(h.passes.ownerView(2).passes.length, 0);
    for (const bad of [{ plan: "month", count: 1 }, { plan: "day", count: 0 }, { plan: "day", count: 101 }, { plan: "day", count: 1, note: "x".repeat(121) }, {}]) {
        assert.throws(() => h.passes.issue(1, bad), refused(400));
    }
});

test("over HTTP a pass reaches only its own queue and is told when it ends", async t => {
    const h = open(t), app = express();
    app.use(express.json());
    app.use("/api/execution/ea", createEaRouter(null, { desks: h.desk.desks, find: line => h.passes.find(line) }));
    const audits = [], routers = createBotPassRouters(h.passes, { auth: (req, _res, next) => { req.owner = { id: 1 }; next(); }, audit: (...entry) => audits.push(entry), storeUrls: { day: "https://salla.sa/x", week: "javascript:1" } });
    app.use("/api/bot-pass", routers.visitor);
    app.use("/api/owner/bot-passes", routers.owner);
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = "http://127.0.0.1:" + server.address().port;
    const api = async (route, body) => { const reply = await fetch(origin + route, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); return { status: reply.status, headers: reply.headers, data: await reply.json() }; };
    let count = 0;
    const send = async (route, identity, body, key) => {
        const url = "/api/execution/ea" + route, payload = JSON.stringify(identity) + "\n" + body, stamp = String(h.seconds()), nonce = "botpasstestnonce" + (++count);
        const hash = createHash("sha256").update(payload).digest("hex"), signature = createHmac("sha256", key).update([stamp, nonce, "POST", url, hash].join("\n")).digest("hex");
        const reply = await fetch(origin + url, { method: "POST", body: payload, headers: { "content-type": "text/plain", "x-nexus-timestamp": stamp, "x-nexus-nonce": nonce, "x-nexus-signature": signature } });
        return { status: reply.status, text: await reply.text() };
    };

    const overview = await api("/api/bot-pass/overview");
    assert.deepEqual(overview.data.plans.map(plan => [plan.id, plan.storeUrl]), [["trial", null], ["day", "https://salla.sa/x"], ["week", null]]);
    const issued = await api("/api/owner/bot-passes", { plan: "day", count: 1 });
    assert.equal(issued.status, 201);
    assert.equal(audits[0][1], "bot_passes_issued");
    assert.ok(!JSON.stringify(audits).includes(issued.data.codes[0]));
    assert.equal((await api("/api/bot-pass/activate", { code: issued.data.codes[0], ...mine })).status, 400);
    const pass = await api("/api/bot-pass/activate", { code: issued.data.codes[0], ...mine, accepted: true });
    assert.equal(pass.status, 200);
    assert.equal(pass.headers.get("cache-control"), "no-store");
    const me = ["demo", mine.login, mine.server], key = pass.data.secret;

    assert.equal((await send("/market", me, sample(h.seconds(), { bid: 4010 }), secret)).status, 401, "the owner's key does not open a pass");
    assert.equal((await send("/next", ["demo", ownerAccount.login, ownerAccount.server], "", key)).status, 401, "nor the other way round");
    assert.equal((await send("/market", me, sample(h.seconds(), { bid: 4010 }), key)).status, 200);
    h.main();
    const order = await send("/next", me, "", key);
    assert.match(order.text, /^ORDER\nid=[a-f0-9]{12}\nside=buy\nsymbol=XAUUSD\nvolume=0\.01\n/);
    const id = /id=(\w+)/.exec(order.text)[1];
    assert.equal((await api("/api/bot-pass/status", { code: issued.data.codes[0] })).data.terminal, "connected");

    h.advance(24 * HOUR);
    assert.equal((await send("/next", me, "", key)).text, "RECONCILE " + id + "\n", "an unconfirmed order is settled first");
    assert.equal((await send("/report", me, "id=" + id + "\noutcome=filled\nprice=4010.1\nticket=1\n", key)).status, 200);
    const ended = await send("/next", me, "", key);
    assert.equal(ended.status, 403);
    assert.match(ended.text, /Subscription ended/);
    assert.equal((await send("/market", me, sample(h.seconds()), key)).status, 403);
    assert.equal((await send("/closed", me, "id=" + id + "\nprofit=1\n", key)).status, 200);
    for (let i = 0; i < 45; i++) assert.equal((await api("/api/bot-pass/status", { code: issued.data.codes[0] })).status, 200);
    assert.equal((await api("/api/bot-pass/activate", { code: issued.data.codes[0], ...mine, accepted: true })).status, 410, "watching the clock does not use up the tries for activating");
    assert.equal((await api("/api/owner/bot-passes/1/settle", {})).status, 404);
    const list = await api("/api/owner/bot-passes");
    assert.equal(list.data.passes[0].state, "expired");
    assert.equal((await api("/api/owner/bot-passes/abc/revoke", {})).status, 404);
});

test("the sale page promises nothing, warns of loss, and offers a real account with an optional demo", () => {
    const html = fs.readFileSync(path.join(__dirname, "../public/bot/index.html"), "utf8");
    const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    assert.deepEqual(checkClaims(text, { shop: true }), { trading: true, verdict: "PASS", problems: [] });
    const chart = fs.readFileSync(path.join(__dirname, "../public/bot/trade.js"), "utf8");
    assert.deepEqual(checkClaims(chart, { shop: true, needNotice: false }).problems, []);
    assert.ok(text.includes("وليس صفقة حقيقية"), "the example trade says that it is an example");
    for (const needed of ["تجربة يوم كامل", "20", "100", "500", "24 ساعة", "7 أيام", "حسابك الحقيقي", "اختياري", "فخسرت بعد السبريد", "لا يتجدد"]) assert.ok(text.includes(needed), needed);
    assert.ok(!/\son\w+=|<script(?![^>]*src=)/.test(html), "no inline scripts: the security policy blocks them");
});

test("the sale page explains the entry and the stop with the numbers the bot really uses", () => {
    const { RULE } = require("../services/mt5Momentum"), folder = path.join(__dirname, "../public/bot");
    const html = fs.readFileSync(path.join(folder, "index.html"), "utf8"), script = fs.readFileSync(path.join(folder, "method.js"), "utf8");
    const constant = name => Number(new RegExp(name + " = ([0-9.]+)").exec(script)[1]);
    assert.deepEqual([constant("STOP_ATR"), constant("MAX_COST_SHARE"), constant("OUNCES")], [RULE.stopAtr, RULE.maxCostShare, 100 * require("../services/botPassDesk").LIMITS.lots]);
    assert.deepEqual([RULE.moveBars, RULE.moveAtr, RULE.rangeBars, RULE.atrBars, RULE.volumeRatio, RULE.trendBars], [5, 2, 20, 14, 1.5, 60], "the page says these in words");
    for (const words of ["خلال 5 دقائق ضعف", "آخر 20 دقيقة", "آخر 14 شمعة", "أضربه في 2", "عُشر المسافة"]) assert.ok(html.includes(words), words);
});

test("the sale page shows files that exist and the address the terminal really uses", () => {
    const folder = path.join(__dirname, "../public"), html = fs.readFileSync(path.join(folder, "bot/index.html"), "utf8");
    for (const [, file] of html.matchAll(/(?:src|href|poster)="(\/(?:bot|owner|site)\/[^"#?]+)"/g)) assert.ok(fs.existsSync(path.join(folder, file)), file);
    const [, url] = /input string ServerUrl\s*=\s*"([^"]+)"/.exec(fs.readFileSync(path.join(folder, "owner/MiracleMT5Execution.mq5"), "utf8"));
    assert.ok(html.includes(">" + url + "</code>"), url);
});
