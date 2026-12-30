"use strict";

// The AI model chooses how many paced gold trades may be open, from 1 to the owner's limit.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { parseHighRisk } = require("../services/mt5HighRisk");
const { createCrowd, parseCrowd } = require("../services/mt5Crowd");

const START = Date.UTC(2027, 0, 14, 2), MINUTE = 60_000, HOUR = 60 * MINUTE;
const bars = end => Array.from({ length: 70 }, (_, i) => {
    const open = 4000 + (i - 70) * 0.2, close = open + 0.2;
    return { time: end - (70 - i) * 60, open, close, high: close + 0.3, low: open - 0.3, volume: 100 };
});
const account = { open: 0, today: 0, spread: 0.1 };
function make({ text = '{"open":10,"why":"سبب"}', status = "completed", ready = true } = {}) {
    const state = { now: START, prompts: [], text, status, ready };
    const runtime = { activeOwnerId: () => 1, ready: () => state.ready, submit: (_owner, _agent, prompt) => { state.prompts.push(prompt); return "task"; }, result: () => ({ status: state.status, text: state.text }) };
    return { state, runtime, crowd: createCrowd({ runtime, usual: 4, most: 10, plan: { stop: 5, target: 10 }, clock: () => state.now }) };
}

test("the setting names the usual number and the highest the AI may choose", () => {
    assert.deepEqual(parseHighRisk("every5:5:10:4-10"), { stop: 5, target: 10, every: 5, open: 4, most: 10 });
    assert.deepEqual(parseHighRisk("every5:5:10:1-10"), { stop: 5, target: 10, every: 5, open: 1, most: 10 });
});

test("only a whole number inside the limit, with a reason, is an answer", () => {
    assert.deepEqual(parseCrowd('```json\n{"open":7,"why":" سبب  واضح "}\n```', 10), { open: 7, why: "سبب واضح" });
    for (const bad of ['{"open":0,"why":"x"}', '{"open":11,"why":"x"}', '{"open":2.5,"why":"x"}', '{"open":"3","why":"x"}', '{"open":3}', "null", "3", "", undefined]) assert.equal(parseCrowd(bad, 10), null, String(bad));
});

test("it asks once an hour, and an answer counts for two hours", () => {
    const { crowd, state } = make();
    assert.equal(crowd.now(), 4);
    crowd.observe(bars(START / 1000), account);
    assert.equal(crowd.now(), 4, "not answered yet");
    state.now += MINUTE;
    crowd.observe(bars(state.now / 1000), account);
    assert.deepEqual([crowd.now(), crowd.summary().by, state.prompts.length], [10, "ai", 1]);
    state.ready = false; // the model is gone
    state.now += 2 * HOUR;
    crowd.observe(bars(state.now / 1000), account);
    assert.deepEqual([crowd.now(), crowd.summary().by, crowd.summary().why], [4, "usual", null]);
});

test("a failed, late or impossible answer leaves the usual number", () => {
    for (const setup of [{ status: "failed" }, { text: '{"open":50,"why":"x"}' }]) {
        const { crowd, state } = make(setup);
        for (let i = 0; i < 3; i++) { crowd.observe(bars(state.now / 1000), account); state.now += MINUTE; }
        assert.deepEqual([crowd.now(), state.prompts.length], [4, 1], "asked once, not every minute");
    }
    const { crowd, state } = make({ status: "running" });
    crowd.observe(bars(START / 1000), account);
    state.now += 6 * MINUTE;
    state.status = "completed";
    crowd.observe(bars(state.now / 1000), account);
    assert.equal(crowd.now(), 4);
});

test("the queue on the demo account obeys the choice, up and down, and open trades stay", t => {
    const { state, runtime } = make({ status: "running" }), db = new Database(":memory:");
    const env = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"222","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3", NEXUS_MT5_HIGH_RISK: "every5:5:10:4-10" };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => state.now, ledgerPath: () => ":memory:" }), [main] = desk.desks;
    t.after(() => { desk.close(); db.close(); });
    const report = () => {
        const candles = bars(Math.floor(state.now / MINUTE) * 60), bid = candles.at(-1).close;
        main.accept(JSON.stringify({ symbol: "XAUUSD", sentAt: state.now / 1000, account: { dayStart: 1000, lossPercent: 5 }, quote: { bid, ask: bid + 0.1, time: state.now / 1000 }, candles }));
    };
    const step = () => {
        report();
        const order = main.bridge.claimNext("demo");
        if (order) main.bridge.report({ id: order.id, outcome: "filled", fillPrice: order.reference_price, ticket: String(state.now) });
        state.now += 5 * MINUTE;
        return main.bridge.status().openPositions;
    };
    for (let i = 0; i < 6; i++) step();
    assert.equal(step(), 4, "the usual number while the model is silent");
    state.status = "completed";
    state.now += HOUR;
    for (let i = 0; i < 9; i++) step();
    assert.equal(step(), 10);
    assert.equal(step(), 10, "never an eleventh");
    assert.equal(main.crowd().by, "ai");
    state.text = '{"open":2,"why":"سبب"}';
    state.now += HOUR;
    for (let i = 0; i < 3; i++) step();
    assert.deepEqual([main.crowd().open, step()], [2, 10], "nothing is closed and nothing is added");
    assert.equal(main.bridge.mostOpen("BTCUSD"), 1);
    assert.equal(desk.deciding("XAUUSD"), false, "no customer copies it");
});
