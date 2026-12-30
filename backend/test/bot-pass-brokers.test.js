"use strict";

// The customer's choice of broker: which ones are offered, which servers they accept, and what a real account still needs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { createBotPasses, PassError } = require("../services/botPasses");
const { BROKERS, findServer, offeredBrokers, partnerLink } = require("../services/brokers");

const START = 1_800_000_000_000, BOTH = { NEXUS_BOT_PASS_BROKERS: "tickmill, Exness" };
const base = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"111","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3" };
const refused = status => error => error instanceof PassError && error.status === status;

function sample(seconds) {
    const last = Math.floor(seconds / 60) * 60 - 60;
    const candles = Array.from({ length: 70 }, (_, i) => ({ time: last - (69 - i) * 60, open: 4000, close: 4000, high: 4000.5, low: 3999.5, volume: 100 }));
    return JSON.stringify({ symbol: "XAUUSD", sentAt: seconds, account: { dayStart: 1000, lossPercent: 5 }, quote: { bid: 4000, ask: 4000.1, time: seconds }, candles });
}
// passed: the main demo account, at Tickmill, has passed its trial.
function open(t, extra = {}, passed = false) {
    const db = new Database(":memory:"), env = { ...base, ...extra }, secret = "s".repeat(40), clock = () => START;
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: () => "task", result: () => ({ status: "completed", text: "{}" }) };
    const main = createDemoDesk({ db, secret, runtime, env, clock, ledgerPath: () => ":memory:" });
    const desk = { ...main, desks: main.desks.map(item => ({ ...item, readiness: () => ({ ready: passed }) })) };
    const passes = createBotPasses(db, { secret, desk, env, clock, ledgerPath: () => ":memory:" });
    t.after(() => { passes.close(); main.close(); db.close(); });
    main.desks[0].accept(sample(START / 1000));
    const [code] = passes.issue(1, { plan: "day", count: 1 });
    return { passes, start: (server, more) => passes.activate({ code, login: "555", server, accepted: true, ...more }) };
}

test("only Tickmill is offered until the owner adds a broker", t => {
    const { passes, start } = open(t);
    assert.deepEqual(passes.overview().brokers.map(broker => broker.id), ["tickmill"]);
    assert.throws(() => start("Exness-MT5Trial7"), refused(400));
    assert.equal(start("Tickmill-Demo").state, "active");
});

test("an added broker starts a pass, and its terminal is found under its own server", t => {
    const { passes, start } = open(t, BOTH);
    assert.deepEqual(passes.overview().brokers.map(broker => broker.name), ["Tickmill", "Exness"]);
    assert.equal(start("Exness-MT5Trial7").server, "Exness-MT5Trial7");
    assert.ok(passes.find(JSON.stringify(["demo", "555", "Exness-MT5Trial7"])));
    assert.equal(passes.find(JSON.stringify(["demo", "555", "Exness-MT5Trial8"])), null, "another server is another account");
    assert.equal(passes.find(JSON.stringify(["live", "555", "Exness-MT5Trial7"])), null, "a demo server is never a real one");
});

test("server names are matched whole", () => {
    for (const name of ["Exness-MT5Trial", "Exness-MT5Trial12"]) assert.equal(findServer(name).kind, "demo", name);
    assert.equal(findServer("Exness-MT5Real8").kind, "real");
    for (const name of ["Exness-MT5Trial123", "xExness-MT5Trial7", "Exness-MT5Trial7\"", "Exness-MT5Trial7\n", "Tickmill-Demo2", "exness-mt5trial7", "", null, 7]) assert.equal(findServer(name), null, String(name));
});

test("a demo that passed at one broker opens real accounts at that broker only", t => {
    const on = { ...BOTH, NEXUS_BOT_PASS_REAL_ENABLED: "true", NEXUS_BOT_PASS_LICENCE: "test-licence" }, money = { realMoney: true };
    const { passes, start } = open(t, on, true);
    assert.deepEqual(passes.overview().brokers.map(broker => broker.real), [true, false]);
    assert.throws(() => start("Exness-MT5Real8", money), refused(503));
    assert.equal(start("Tickmill-Live", money).kind, "real");
});

test("a partner link must be an https address, and an unknown broker stops the start", () => {
    assert.equal(partnerLink({ NEXUS_BROKER_LINK_EXNESS: "https://example.com/a/1" }, "exness"), "https://example.com/a/1");
    for (const bad of [undefined, "", "http://example.com", "javascript:alert(1)", "example.com"]) assert.equal(partnerLink({ NEXUS_BROKER_LINK_EXNESS: bad }, "exness"), null, String(bad));
    assert.throws(() => offeredBrokers({ NEXUS_BOT_PASS_BROKERS: "tickmill,exnes" }), RangeError);
});

test("the bot file accepts the servers of every known broker, and no other", () => {
    const bot = fs.readFileSync(path.join(__dirname, "..", "public", "owner", "MiracleMT5Execution.mq5"), "utf8");
    const allowed = bot.match(/^input string AllowedServers = "(.*?)"/m)[1].split(",").sort();
    const known = BROKERS.flatMap(({ demo, real }) => [demo, real]).map(({ pattern }) => pattern.replace("[0-9]{0,2}", "*")).sort();
    assert.deepEqual(allowed, known);
});
