"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { createShadow } = require("../services/mt5Shadow");
const { patternSides } = require("../services/mt5Patterns");
const ownerAuthPath = require.resolve("../security/ownerAuth");

const START = 1_800_000_000_000, MINUTE = 60;
const env = {
    NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"111","server":"Tickmill-Demo"},{"login":"222","server":"GTCGlobalTrade-Demo"}]',
    NEXUS_MT5_MAX_SPREAD: "50", NEXUS_MT5_MAX_DRIFT: "100", NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3"
};
const enter = { status: "completed", text: '{"action":"enter","risk":5,"why":"زخم واضح"}' };

function openDesk(db = new Database(":memory:")) {
    const state = { now: START, reply: enter, asked: 0 };
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: () => state.reply, submit: () => "t" + ++state.asked };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => state.now, ledgerPath: () => ":memory:" });
    // A quiet hour, then a five-candle burst. scale fits the candle ranges to the market's price.
    const send = (symbol, { base, scale }, account = desk.desks[0]) => {
        const seconds = state.now / 1000, last = Math.floor(seconds / MINUTE) * MINUTE - MINUTE;
        let close = base;
        const candles = Array.from({ length: 70 }, (_, i) => {
            const open = close, moving = i >= 65;
            if (moving) close = open + 2 * scale;
            return { time: last - (69 - i) * MINUTE, open, close, high: close + 0.5 * scale, low: open - 0.5 * scale, volume: moving ? 300 : 100 };
        });
        return account.accept(JSON.stringify({ symbol, sentAt: seconds, account: { dayStart: 1000, lossPercent: 5 }, quote: { bid: close, ask: close + 0.1 * scale, time: seconds }, candles }));
    };
    return { state, db, desk, gold: account => send("XAUUSD", { base: 4000, scale: 1 }, account), bitcoin: account => send("BTCUSDT", { base: 90000, scale: 20 }, account),
        symbols: (account = desk.desks[0]) => account.bridge.orders().map(order => order.symbol + " " + order.status), close() { desk.close(); db.close(); } };
}

test("a market that is switched off asks nothing and trades nothing, on every account, and the other one goes on", () => {
    const h = openDesk();
    try {
        assert.deepEqual(h.desk.switches(), { bitcoin: true, gold: true }, "both are on by default");
        assert.deepEqual(h.desk.setMarket("gold", false), { switches: { bitcoin: true, gold: false } });
        for (const account of h.desk.desks) { h.gold(account); h.bitcoin(account); assert.deepEqual(h.symbols(account), ["BTCUSDT approved"]); }
        assert.match(h.desk.desks[0].markets().find(market => market.symbol === "XAUUSD").decision, /switched this market off/);
        h.desk.setMarket("gold", true);
        h.state.now += 60_000;
        h.gold();
        assert.ok(h.symbols().includes("XAUUSD approved"));
    } finally { h.close(); }
});

test("switching off cancels an order the terminal has not taken, and leaves an open trade alone", () => {
    const h = openDesk();
    try {
        const { bridge } = h.desk.desks[0];
        h.gold(); h.bitcoin();
        const taken = bridge.claimNext("demo", order => order.symbol === "BTCUSDT");
        bridge.report({ id: taken.id, outcome: "filled", fillPrice: 90000, ticket: "1" });
        h.desk.setMarket("bitcoin", false); h.desk.setMarket("gold", false);
        assert.deepEqual(h.symbols().sort(), ["BTCUSDT filled", "XAUUSD cancelled"]);
        assert.equal(bridge.claimNext("demo"), null);
        assert.equal(bridge.reportClosed({ id: taken.id, profit: 1 }).duplicate, false, "its result is still booked");
    } finally { h.close(); }
});

test("an answer that arrives after the market was switched off is not used", () => {
    const h = openDesk();
    try {
        h.state.reply = { status: "running" };
        h.gold();
        assert.equal(h.state.asked, 1);
        h.desk.setMarket("gold", false);
        h.state.reply = enter; h.state.now += 10_000;
        h.gold();
        assert.deepEqual(h.symbols(), []);
    } finally { h.close(); }
});

test("the switches survive a restart, stay apart from the main stop, and refuse anything else", () => {
    const db = new Database(":memory:"), first = openDesk(db);
    first.desk.setMarket("bitcoin", false);
    first.desk.setHalted(true); first.desk.setHalted(false);
    for (const [name, on] of [["silver", true], ["gold", "yes"], [undefined, false], ["__proto__", true]]) assert.throws(() => first.desk.setMarket(name, on), RangeError);
    first.desk.close();
    const second = openDesk(db);
    assert.deepEqual(second.desk.switches(), { bitcoin: false, gold: true });
    second.close();
});

test("the owner route reads and changes the switches, only for a signed-in owner", async t => {
    const kept = require.cache[ownerAuthPath], routePath = require.resolve("../routes/ownerExecution");
    let signedIn = true;
    require.cache[ownerAuthPath] = { id: ownerAuthPath, filename: ownerAuthPath, loaded: true,
        exports: (req, res, next) => signedIn ? (req.owner = { email: "owner" }, next()) : res.status(401).json({ message: "no" }) };
    delete require.cache[routePath];
    const { createOwnerExecutionRouter } = require(routePath), h = openDesk();
    const server = express().use(express.json()).use("/x", createOwnerExecutionRouter(null, h.desk)).listen(0, "127.0.0.1");
    t.after(() => { server.close(); h.close(); delete require.cache[routePath]; if (kept) require.cache[ownerAuthPath] = kept; else delete require.cache[ownerAuthPath]; });
    await new Promise(resolve => server.once("listening", resolve));
    const url = "http://127.0.0.1:" + server.address().port + "/x/", post = body => fetch(url + "market", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.deepEqual((await (await fetch(url + "status")).json()).switches, { bitcoin: true, gold: true });
    assert.deepEqual(await (await post({ market: "gold", on: false })).json(), { switches: { bitcoin: true, gold: false } });
    assert.equal((await post({ market: "gold" })).status, 400);
    const choose = body => fetch(url + "account", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.deepEqual((await (await fetch(url + "status")).json()).account, { trading: "demo", real: "missing" });
    assert.deepEqual([(await choose({ mode: "demo" })).status, (await choose({ mode: "live" })).status, (await choose({})).status], [200, 409, 400]);
    signedIn = false;
    assert.equal((await post({ market: "gold", on: true })).status, 401);
    assert.equal((await choose({ mode: "live" })).status, 401);
    assert.equal(h.desk.switches().gold, false);
});

const bars = (closes, volume = 100) => closes.map((close, i) => {
    const open = i ? closes[i - 1] : close;
    return { time: START / 1000 + i * MINUTE, open, close, high: Math.max(open, close) + 0.1, low: Math.min(open, close) - 0.1, volume };
});
// Straight lines between turning points, seven candles each.
const zigzag = points => points.slice(1).flatMap((to, i) => Array.from({ length: 7 }, (_, k) => points[i] + (to - points[i]) * (k + 1) / 7));
const mirror = closes => closes.map(close => 200 - close);

test("the swing rules tell a trend that goes on from one that breaks, in both directions", () => {
    const rising = [...zigzag([90, 100, 95, 103, 98, 106, 101]), 104, 106.5], falling = [...zigzag([110, 100, 105, 97, 102, 94, 99, 92]), 96, 99.5];
    const sides = closes => patternSides("gold", bars([...Array(20).fill(closes[0]), ...closes])).sides;
    assert.equal(sides(rising).breakOfStructure, "buy"); assert.equal(sides(rising).changeOfCharacter, null);
    assert.equal(sides(falling).changeOfCharacter, "buy"); assert.equal(sides(falling).breakOfStructure, null);
    assert.equal(sides(mirror(rising)).breakOfStructure, "sell"); assert.equal(sides(mirror(falling)).changeOfCharacter, "sell");
    assert.equal(sides(rising.slice(0, -1)).breakOfStructure, null, "not before the close beyond the swing");
});

test("an inside bar needs the break, and the return to VWAP needs four hours and a turn", () => {
    const quiet = bars(Array.from({ length: 60 }, (_, i) => 100 + i * 0.01)), at = quiet.at(-1);
    const bar = (n, open, high, low, close) => ({ time: at.time + n * MINUTE, open, high, low, close, volume: 100 });
    const outer = bar(1, 101, 103, 100, 102), inner = bar(2, 102, 102.5, 101, 101.5);
    assert.equal(patternSides("gold", [...quiet, outer, inner, bar(3, 101.5, 104, 101.4, 103.5)]).sides.insideBar, "buy");
    assert.equal(patternSides("gold", [...quiet, outer, inner, bar(3, 101.5, 103.4, 101.4, 102.9)]).sides.insideBar, null);
    const drop = bars([...Array.from({ length: 280 }, (_, i) => 100 + Math.sin(i / 5) / 5), 98, 96, 96.5]);
    assert.equal(patternSides("bitcoin", drop).sides.vwapReturn, "buy");
    assert.equal(patternSides("bitcoin", drop.slice(0, -1)).sides.vwapReturn, null, "still falling");
    assert.equal(patternSides("bitcoin", drop.slice(-200)).sides.vwapReturn, null, "too little history");
    assert.deepEqual(patternSides("bitcoin", bars(Array(5).fill(100))), { atr: null, sides: {} });
});

test("a pattern is recorded on paper only, and only in the market it was tested in", () => {
    const closes = [...Array(60).fill(90), ...zigzag([90, 100, 95, 103, 98, 106, 101]), 104, 106.5];
    for (const [symbol, expected] of [["XAUUSD", true], ["BTCUSDT", false]]) {
        const db = new Database(":memory:"), candles = bars(closes), now = (candles.at(-1).time + MINUTE) * 1000;
        createShadow({ db, account: "a", clock: () => now, restSeconds: 300 }).step(symbol, candles, { bid: 106.5, ask: 106.51 });
        const names = db.prepare("SELECT strategy FROM mt5_shadow_trades").all().map(row => row.strategy);
        assert.equal(names.includes("breakOfStructure"), expected, symbol);
        db.close();
    }
});
