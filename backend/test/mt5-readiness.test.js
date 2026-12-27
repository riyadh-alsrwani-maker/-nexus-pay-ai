"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createHmac, createHash } = require("node:crypto");
const express = require("express");
const Database = require("better-sqlite3");
const { openExecutionBridge, loadLimits } = require("../services/executionBridge");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { createShadow, ruleSides, videoSide, carry } = require("../services/mt5Shadow");
const { readiness, brokerOf } = require("../services/mt5Readiness");
const { createEaRouter } = require("../routes/executionEa");

const secret = "readiness-test-" + "a".repeat(40), liveSecret = "real-account-test-" + "b".repeat(40), DAY = 86_400_000, START = 1_800_000_000_000;
const demo = { login: "111", server: "Tickmill-Demo" }, real = { login: "999", server: "Tickmill-Live" };
const env = {
    NEXUS_MT5_DEMO_ACCOUNTS: JSON.stringify([demo]), NEXUS_MT5_LIVE_ACCOUNTS: JSON.stringify([real]), NEXUS_MT5_LIVE_AGENT_ENABLED: "true", NEXUS_MT5_LIVE_EA_SECRET: liveSecret,
    NEXUS_MT5_MAX_SPREAD: "50", NEXUS_MT5_MAX_DRIFT: "100", NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3"
};
const enter = { status: "completed", text: '{"action":"enter","risk":50,"why":"زخم واضح"}' };
const wait = { status: "completed", text: '{"action":"wait","why":"متضارب"}' };

// A quiet hour, then a five-candle burst. from: how many of the 70 candles are quiet.
function burstCandles(seconds, { base = 4000, quiet = 65 } = {}) {
    const last = Math.floor(seconds / 60) * 60 - 60;
    let close = base;
    return Array.from({ length: 70 }, (_, i) => {
        const open = close, moving = i >= quiet;
        if (moving) close = open + 2;
        return { time: last - (69 - i) * 60, open, close, high: close + 0.5, low: open - 0.5, volume: moving ? 300 : 100 };
    });
}
const flat = (time, close, half = 0.5) => ({ time, open: close, close, high: close + half, low: close - half, volume: 100 });
function report(seconds, candles, { lossPercent = 50, dayStart = 1000 } = {}) {
    const bid = candles.at(-1).close;
    return JSON.stringify({ symbol: "XAUUSD", sentAt: seconds, account: { dayStart, lossPercent }, quote: { bid, ask: bid + 0.1, time: seconds }, candles });
}
function openDesk({ reply = enter, settings = {}, db = new Database(":memory:"), ledgerPath = () => ":memory:" } = {}) {
    const state = { now: START, reply, questions: [] };
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: () => state.reply, submit: (_o, _a, input) => "t" + state.questions.push(input) };
    const desk = createDemoDesk({ db, secret, runtime, env: { ...env, ...settings }, clock: () => state.now, ledgerPath });
    return { state, db, desk, of: mode => desk.desks.find(item => item.account.mode === mode),
        send(mode, options) { return this.of(mode).accept(report(Math.floor(state.now / 1000), burstCandles(state.now / 1000), options)); },
        close() { desk.close(); db.close(); } };
}
// Books closed trades in a ledger, spread evenly over the given days.
function book(bridge, state, { trades = 200, days = 3, profit = i => i % 2 ? 2 : -1 } = {}) {
    const first = state.now;
    for (let i = 0; i < trades; i++) {
        state.now = first + Math.round(i * days * DAY / Math.max(1, trades - 1));
        bridge.setDailyLoss(1e6);
        const order = bridge.enqueueAgentOrder({ symbol: "XAUUSD", side: "buy", volume: 0.01, referencePrice: 4000, stopLoss: 3990, takeProfit: 4030 });
        bridge.claimNext("demo");
        bridge.report({ id: order.id, outcome: "filled", fillPrice: 4000, ticket: "1" });
        bridge.reportClosed({ id: order.id, profit: profit(i) });
    }
}

test("a paper trade counts the stop first, pays gaps and the spread, and trails like the terminal", () => {
    const buy = { side: "buy", stop: 98, target: 106, spread: 0.2 }, sell = { side: "sell", stop: 102, target: 94, spread: 0.2 };
    const bar = (open, high, low) => ({ open, high, low, close: open });
    assert.deepEqual(carry(buy, bar(100, 107, 97)), { exit: 98 }, "both touched: a loss");
    assert.deepEqual(carry(buy, bar(97, 99, 96)), { exit: 97 }, "a gap below the stop is paid in full");
    assert.deepEqual(carry(buy, bar(100, 106, 99)), { exit: 106 });
    assert.deepEqual(carry(buy, bar(100, 101, 99)), { stop: 99 });
    assert.deepEqual(carry({ ...buy, stop: 99.5 }, bar(101, 102, 99.6)), { stop: 99.6 });
    assert.deepEqual(carry(sell, bar(100, 101.8, 99)), { exit: 102 }, "the ask touched the stop, the bid did not");
    assert.deepEqual(carry(sell, bar(96, 97, 93.9)), { stop: 97.2 }, "the ask has not reached the target");
    assert.deepEqual(carry(sell, bar(96, 97, 93.8)), { exit: 94 });
    assert.deepEqual(carry(sell, bar(100, 103, 99)), { exit: 102 });
});

test("the older rules wait for enough candles and read both directions", () => {
    const rows = Array.from({ length: 220 }, (_, i) => flat(60 * (i + 1), 100 + Math.sin(i / 3)));
    assert.deepEqual(ruleSides(rows.slice(0, 99)), { atr: null, sides: {} });
    const at = (close, extra = {}) => [...rows, { ...flat(60 * 221, close), open: rows.at(-1).close, high: Math.max(close, rows.at(-1).close) + 0.1, low: Math.min(close, rows.at(-1).close) - 0.1, ...extra }];
    assert.equal(ruleSides(at(105)).sides.channel, "buy");
    assert.equal(ruleSides(at(105)).sides.breakout, "buy");
    assert.equal(ruleSides(at(95)).sides.channel, "sell");
    assert.equal(ruleSides(at(95)).sides.breakout, null, "the basic rules only buy");
    assert.equal(videoSide(at(105), 60), "buy");
    assert.equal(videoSide(at(105), 50), null, "the break needs RSI above 55");
    assert.equal(videoSide(at(95), 40), "sell");
    assert.equal(videoSide(at(100, { low: 96 }), 40), "buy", "a failed break down");
    assert.equal(videoSide(at(105).slice(-150), 60), null, "too little history");
});

test("the agent's choices are compared with every burst, and nothing reaches the order queue", () => {
    for (const [reply, strategies] of [[enter, ["agent", "momentum"]], [wait, ["momentum"]]]) {
        const h = openDesk({ reply });
        try {
            h.send("demo");
            const open = () => h.db.prepare("SELECT strategy, side, entry FROM mt5_shadow_trades WHERE closed IS NULL ORDER BY strategy").all();
            assert.deepEqual(open().map(row => row.strategy), strategies);
            assert.ok(open().every(row => row.side === "buy" && row.entry === 4010.1));
            assert.equal(h.of("demo").bridge.orders().length, reply === enter ? 1 : 0, "only the agent's decision is a real order");
            assert.deepEqual(h.of("demo").strategies(), []);
            const later = START / 1000 + 60;
            h.state.now += 60_000;
            h.of("demo").accept(report(later, [...burstCandles(START / 1000).slice(1), { ...flat(later - 60, 4000), open: 4010, high: 4010.5 }]));
            const result = h.of("demo").strategies();
            assert.deepEqual(result.map(row => [row.strategy, row.symbol, row.trades, row.winRate]), strategies.map(name => [name, "XAUUSD", 1, 0]));
            assert.ok(Math.abs(result[0].averageR + 1) < 1e-9, "a full stop is -1R");
        } finally { h.close(); }
    }
});

test("a paper trade survives a restart, rests afterwards, and is dropped when candles are missing", () => {
    const db = new Database(":memory:");
    let now = START;
    const make = account => createShadow({ db, account, clock: () => now, restSeconds: 300 });
    const candles = burstCandles(START / 1000), quote = { bid: 4010, ask: 4010.1 }, count = () => db.prepare("SELECT COUNT(*) AS n FROM mt5_shadow_trades").get().n;
    make("a").step("XAUUSD", candles, null);
    assert.equal(count(), 0, "no usable price, no entry");
    make("a").step("XAUUSD", candles, quote);
    make("a").step("XAUUSD", candles, quote);
    assert.equal(count(), 1, "one trade per rule and market");
    make("b").step("XAUUSD", candles, quote);
    assert.equal(count(), 2, "accounts are separate");
    const next = START / 1000;
    now += 60_000;
    make("a").step("XAUUSD", [...candles.slice(1), { ...flat(next, 4000), open: 4010, high: 4010.5 }], quote);
    assert.equal(make("a").summary()[0].trades, 1);
    now += 60_000;
    make("a").step("XAUUSD", burstCandles(now / 1000), quote);
    assert.equal(count(), 2, "resting");
    now += 3 * 3_600_000;
    make("b").step("XAUUSD", burstCandles(now / 1000, { quiet: 70 }), quote);
    assert.deepEqual(make("b").summary(), [], "an unknown result is not counted");
    assert.equal(db.prepare("SELECT void FROM mt5_shadow_trades WHERE account = 'b'").get().void, 1);
    db.close();
});

test("a fault in the comparison never stops the real queue", () => {
    const h = openDesk(), log = console.error;
    console.error = () => {};
    try {
        h.db.exec("DROP TABLE mt5_shadow_trades");
        assert.equal(h.send("demo"), "OK\n");
        assert.equal(h.of("demo").bridge.orders().length, 1);
    } finally { console.error = log; h.close(); }
});

test("readiness needs every check: time, trades, profit, a small drawdown and no unknown order", () => {
    const now = START + 60 * DAY, trade = (i, profit, days = 3, n = 200) => ({ closed_at: new Date(START + i * days * DAY / (n - 1)).toISOString(), profit });
    const list = (profit, n = 200, days = 3) => Array.from({ length: n }, (_, i) => trade(i, profit(i), days, n));
    const good = { balance: 1000, closed: list(i => i % 2 ? 2 : -1), awaiting: [] }, failed = input => readiness(input, now).checks.filter(check => !check.pass).map(check => check.id);
    assert.equal(readiness(good, now).ready, true);
    assert.deepEqual(failed({ balance: 0, closed: [], awaiting: [] }), ["days", "trades", "net", "drawdown"]);
    assert.deepEqual(failed({ ...good, closed: list(i => i % 2 ? 2 : -1, 199) }), ["trades"]);
    assert.deepEqual(failed({ ...good, closed: list(i => i % 2 ? 2 : -1, 200, 2.9) }), ["days"]);
    assert.deepEqual(failed({ ...good, closed: list(i => i % 2 ? 1 : -1) }), ["net"], "break-even is not enough");
    assert.deepEqual(failed({ ...good, closed: list(i => i < 11 ? -10 : 5) }), ["drawdown"], "110 of 1000 lost before the profit came");
    assert.deepEqual(failed({ ...good, awaiting: [{ dispatched_at: new Date(now - 121_000).toISOString() }] }), ["unknown"]);
    assert.deepEqual(failed({ ...good, awaiting: [{ dispatched_at: new Date(now - 5_000).toISOString() }] }), [], "still being reported");
    assert.equal(brokerOf("Tickmill-Live"), brokerOf("Tickmill-Demo"));
    assert.notEqual(brokerOf("GTCGlobalTrade-Server"), brokerOf("Tickmill-Demo"));
});

test("the question keeps room for the shared memory with two demo and two real accounts", () => {
    const two = kind => JSON.stringify([{ login: "11", server: "Tickmill-" + kind }, { login: "22", server: "GTCGlobalTrade-" + kind }]);
    const h = openDesk({ settings: { NEXUS_MT5_DEMO_ACCOUNTS: two("Demo"), NEXUS_MT5_LIVE_ACCOUNTS: two("Live") } });
    try {
        for (const { bridge } of h.desk.desks.slice(0, 2)) {
            book(bridge, h.state, { trades: 4 });
            for (const symbol of ["XAUUSD", "BTCUSDT"]) {
                const [referencePrice, stopLoss] = symbol === "XAUUSD" ? [4000, 3990] : [50000, 49000];
                const { id } = bridge.enqueueAgentOrder({ symbol, side: "buy", volume: 0.01, referencePrice, stopLoss });
                bridge.claimNext("demo");
                bridge.report({ id, outcome: "filled", fillPrice: referencePrice, ticket: "1" });
            }
        }
        h.desk.desks[0].bridge.orders().filter(order => order.symbol === "XAUUSD" && order.closed_at === null && order.status === "filled")
            .forEach(order => h.desk.desks[0].bridge.reportClosed({ id: order.id, profit: 1 }));
        h.state.now = Math.ceil((h.state.now + 600_000) / 60_000) * 60_000;
        h.send("demo");
        const [question] = h.state.questions, mind = JSON.parse(question.split("\n").at(-1)).mind;
        assert.ok(question.length <= 4000, "length " + question.length);
        assert.deepEqual(mind.accounts.map(item => item.type), ["demo", "demo", "live", "live"]);
        assert.ok("others" in mind, "nothing had to be left out");
    } finally { h.close(); }
});

test("a real account is locked: no question, no order, nothing handed out, until its broker's demo has passed", () => {
    const h = openDesk();
    try {
        const live = h.of("live"), { bridge } = h.of("demo"), gold = { symbol: "XAUUSD", side: "buy", volume: 0.01, referencePrice: 4010.1, stopLoss: 4000, takeProfit: 4045 };
        h.send("live");
        assert.equal(live.markets().find(market => market.symbol === "XAUUSD").decision, "the real account is locked, or the owner has not switched to it");
        assert.deepEqual(h.desk.accountChoice(), { trading: "demo", real: "testing" });
        assert.equal(h.state.questions.length, 0);
        assert.equal(live.bridge.enqueueAgentOrder(gold), null);
        assert.throws(() => live.bridge.approve(live.bridge.propose(gold).id), /locked/);
        assert.equal(live.bridge.claimNext("live"), null);
        live.bridge.setHalted(true);
        live.bridge.setHalted(false);
        bridge.noteBalance(1000);
        book(bridge, h.state, { trades: 199 });
        assert.equal(live.bridge.locked(), true, "one trade short");
        assert.throws(() => h.desk.setAccount("live"), error => error.status === 409);
        h.state.now += 600_000;
        book(bridge, h.state, { trades: 1, profit: () => 2 });
        assert.equal(h.of("demo").readiness().ready, true);
        assert.equal(live.bridge.locked(), true, "passing alone starts nothing");
        assert.deepEqual(h.desk.accountChoice(), { trading: "demo", real: "ready" });
        assert.deepEqual(h.desk.setAccount("live"), { trading: "live", real: "on" });
        assert.equal(live.bridge.locked(), false);

        h.state.now = Math.ceil(h.state.now / 60_000) * 60_000;
        h.send("live", { lossPercent: 50 });
        const [order] = live.bridge.orders().filter(row => row.status === "approved");
        assert.equal(order.volume, 0.01);
        assert.equal(live.bridge.status().limits.maxDailyLoss, 50, "5% of 1000, although the terminal allows 50%");
        assert.equal(live.riskOf(order.id), 5, "and the agent asked for 50%");

        bridge.setDailyLoss(1e6);
        const bad = bridge.enqueueAgentOrder({ ...gold, referencePrice: 4000, stopLoss: 3990, takeProfit: 4030 });
        bridge.claimNext("demo");
        bridge.report({ id: bad.id, outcome: "filled", fillPrice: 4000, ticket: "1" });
        bridge.reportClosed({ id: bad.id, profit: -500 });
        assert.equal(live.bridge.locked(), true, "a demo that turns bad locks it again");
        assert.equal(live.bridge.claimNext("live"), null, "even an order that was already approved");
        bridge.setDailyLoss(1e6);
        const good = bridge.enqueueAgentOrder({ ...gold, referencePrice: 4000, stopLoss: 3990, takeProfit: 4030 });
        assert.equal(h.desk.accountChoice().trading, "demo");
        bridge.claimNext("demo");
        bridge.report({ id: good.id, outcome: "failed", error: "test" });
        assert.equal(live.bridge.locked(), true);
    } finally { h.close(); }
});

test("another broker's demo, a larger size setting or a missing switch does not open a real account", () => {
    const other = openDesk({ settings: { NEXUS_MT5_LIVE_ACCOUNTS: JSON.stringify([{ login: "9", server: "GTCGlobalTrade-Server" }]), NEXUS_EXECUTION_MAX_LOTS: "5" } });
    try {
        other.of("demo").bridge.noteBalance(1000);
        book(other.of("demo").bridge, other.state);
        assert.equal(other.of("demo").readiness().ready, true);
        assert.throws(() => other.desk.setAccount("live"), error => error.status === 409);
        assert.equal(other.of("live").bridge.locked(), true);
        assert.equal(other.of("live").bridge.limits.maxLots, 0.01);
    } finally { other.close(); }
    for (const settings of [{ NEXUS_MT5_LIVE_AGENT_ENABLED: "false" }, { NEXUS_MT5_LIVE_AGENT_ENABLED: "" }, { NEXUS_MT5_LIVE_ACCOUNTS: "" }]) {
        const h = openDesk({ settings });
        try {
            assert.deepEqual(h.desk.desks.map(item => item.account.mode), ["demo"]);
            assert.deepEqual(h.desk.accountChoice(), { trading: "demo", real: "missing" });
            assert.throws(() => h.desk.setAccount("live"), error => error.status === 409);
        } finally { h.close(); }
    }
    const log = console.error, said = [];
    console.error = message => said.push(message);
    try {
        for (const weak of ["", "short", secret, "r".repeat(64)]) {
            const h = openDesk({ settings: { NEXUS_MT5_LIVE_EA_SECRET: weak, NEXUS_MT5_READ_TOKEN: "r".repeat(64) } });
            try { assert.deepEqual(h.desk.desks.map(item => item.account.mode), ["demo"], "the demo goes on without the real account"); } finally { h.close(); }
        }
    } finally { console.error = log; }
    assert.equal(said.length, 4);
    assert.ok(said.every(message => /real accounts are off/.test(message) && !message.includes(secret)));
    assert.throws(() => openDesk({ settings: { NEXUS_MT5_LIVE_ACCOUNTS: "[]" } }), /NEXUS_MT5_LIVE_ACCOUNTS/);
    const limits = loadLimits({ NEXUS_EXECUTION_MODE: "live" });
    assert.throws(() => openExecutionBridge(":memory:", { limits, automatic: true }), RangeError, "no automatic real queue without a gate");
    const unsure = openExecutionBridge(":memory:", { limits, automatic: true, gate: () => "yes" });
    try { assert.equal(unsure.locked(), true, "only true opens it"); } finally { unsure.close(); }
});

test("the owner's choice of account survives a restart, ends when the demo fails, and never comes back by itself", () => {
    const folder = require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "mt5-choice-")), db = new Database(":memory:");
    const open = () => openDesk({ db, ledgerPath: (key, mode) => require("node:path").join(folder, mode + key + ".sqlite") });
    let h = open();
    try {
        assert.throws(() => h.desk.setAccount("real"), RangeError);
        h.of("demo").bridge.noteBalance(1000);
        book(h.of("demo").bridge, h.state);
        h.desk.setAccount("live");
        const at = Math.ceil((h.state.now + 600_000) / 60_000) * 60_000;
        h.desk.close();
        h = open();
        h.state.now = at;
        assert.deepEqual(h.desk.accountChoice(), { trading: "live", real: "on" });
        h.send("live");
        assert.equal(h.of("live").bridge.orders()[0].status, "approved");
        assert.deepEqual(h.desk.setAccount("demo"), { trading: "demo", real: "ready" });
        assert.equal(h.of("live").bridge.orders()[0].status, "cancelled", "an order the terminal has not taken is withdrawn");
        assert.equal(h.of("live").bridge.locked(), true);

        h.desk.setAccount("live");
        const { bridge } = h.of("demo");
        book(bridge, h.state, { trades: 1, days: 0, profit: () => -500 });
        assert.deepEqual(h.desk.accountChoice(), { trading: "demo", real: "testing" });
        book(bridge, h.state, { trades: 1, days: 0, profit: () => 5000 });
        assert.equal(h.of("live").bridge.locked(), true, "a recovery does not reopen it");
    } finally { h.desk.close(); db.close(); require("node:fs").rmSync(folder, { recursive: true, force: true }); }
});

test("the owner's stop covers the real account, and each mode keeps its own ledger", () => {
    const names = [], h = openDesk({ ledgerPath: (key, mode) => { names.push(mode + "-" + key); return ":memory:"; } });
    try {
        assert.deepEqual(names, ["demo-111_tickmill_demo", "live-999_tickmill_live"]);
        h.desk.setHalted(true);
        assert.deepEqual(h.desk.desks.map(item => item.bridge.status().halted), [true, true]);
        assert.deepEqual(h.desk.desks.map(item => item.strategies().length), [0, 0]);
    } finally { h.close(); }
});

test("over the network, a locked real account gets NONE and cannot pose as the demo", async t => {
    const db = new Database(":memory:"), desk = createDemoDesk({ db, secret, env, ledgerPath: () => ":memory:" }), app = express();
    app.use("/api/execution/ea", createEaRouter(null, { desks: desk.desks }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(async () => { await new Promise(resolve => server.close(resolve)); desk.close(); db.close(); });
    let count = 0;
    const next = async (identity, key = secret) => {
        const path = "/api/execution/ea/next", payload = JSON.stringify(identity) + "\n", stamp = String(Math.floor(Date.now() / 1000)), nonce = "readinesstestnonce" + ++count;
        const hash = createHash("sha256").update(payload).digest("hex"), signature = createHmac("sha256", key).update([stamp, nonce, "POST", path, hash].join("\n")).digest("hex");
        const reply = await fetch("http://127.0.0.1:" + server.address().port + path, { method: "POST", body: payload,
            headers: { "content-type": "text/plain", "x-nexus-timestamp": stamp, "x-nexus-nonce": nonce, "x-nexus-signature": signature } });
        return [reply.status, await reply.text()];
    };
    assert.deepEqual(await next(["live", real.login, real.server], liveSecret), [200, "NONE\n"]);
    assert.equal((await next(["live", real.login, real.server]))[0], 401, "the demo terminal's secret does not open the real queue");
    assert.equal((await next(["demo", demo.login, demo.server], liveSecret))[0], 401);
    assert.deepEqual(await next(["demo", demo.login, demo.server]), [200, "NONE\n"]);
    assert.equal((await next(["demo", real.login, real.server]))[0], 403);
    assert.equal((await next(["live", demo.login, demo.server]))[0], 403);
});
