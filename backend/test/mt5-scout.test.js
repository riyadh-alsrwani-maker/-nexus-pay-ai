"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createScout, parseScout, parseView } = require("../services/mt5Scout");

const START = Date.UTC(2027, 0, 14, 2) / 1000;
const bars = (end, step, base = 4000) => Array.from({ length: 70 }, (_, i) => {
    const close = base - (69 - i) * step;
    return { time: end - (70 - i) * 60, open: close - step, close, high: close + 0.5, low: close - 0.5, volume: 100 };
});
function open(t, { ai = false, text = '{"view":"down","why":"سبب"}', status = "completed" } = {}) {
    const db = new Database(":memory:"), state = { now: START * 1000, prompts: [], text, status };
    t.after(() => db.close());
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: (owner, agent, prompt) => { state.prompts.push(prompt); return "task"; }, result: () => ({ status: state.status, text: state.text }) };
    return { state, scout: createScout({ db, runtime, ai, clock: () => state.now }) };
}

test("the setting is off, on or ai", () => {
    assert.equal(parseScout(""), null);
    assert.deepEqual([parseScout("on"), parseScout("ai")], [{ ai: false }, { ai: true }]);
    assert.throws(() => parseScout("yes"), RangeError);
});

test("one reading an hour, scored by the price an hour later", t => {
    const { scout, state } = open(t);
    scout.observe(bars(START, 0.1));
    scout.observe(bars(START, 0.1));
    scout.observe(bars(START + 600, 0.1));
    assert.deepEqual(scout.summary().map(({ reader, readings, percent, last }) => [reader, readings, percent, last.view]), [["code", 0, null, "up"]]);
    scout.observe(bars(START + 3600, 0.1, 4005)); // it rose: right
    assert.deepEqual(scout.summary()[0].percent, 100);
    scout.observe(bars(START + 7200, 0.1, 4001)); // it fell: wrong
    assert.deepEqual([scout.summary()[0].readings, scout.summary()[0].percent, scout.summary()[0].proven], [2, 50, false]);
    assert.equal(state.prompts.length, 0, "the code reader asks no model");
});

test("a reading whose hour was cut off by a closed market is not counted", t => {
    const { scout } = open(t);
    scout.observe(bars(START, 0.1));
    scout.observe(bars(START + 3 * 3600, 0.1, 4100));
    assert.equal(scout.summary()[0].readings, 0);
});

test("the model is asked once an hour, and its answer is scored from the price of the question", t => {
    const { scout, state } = open(t, { ai: true });
    scout.observe(bars(START, 0.1));
    scout.observe(bars(START + 60, 0.1, 4002)); // the answer is read here
    assert.equal(state.prompts.length, 1);
    assert.match(state.prompts[0], /You do not trade/);
    scout.observe(bars(START + 3600, 0.1, 3999));
    const ai = scout.summary()[1];
    assert.deepEqual([ai.reader, ai.readings, ai.percent], ["ai", 1, 100]);
});

test("late, failed, unclear and unusable answers score nothing", t => {
    const late = open(t, { ai: true, status: "running" });
    late.scout.observe(bars(START, 0.1));
    late.state.now += 6 * 60_000;
    late.state.status = "completed";
    late.scout.observe(bars(START + 360, 0.1));
    assert.equal(late.scout.summary()[1].last, null);
    const unclear = open(t, { ai: true, text: '{"view":"unclear","why":"سبب"}' });
    unclear.scout.observe(bars(START, 0.1));
    unclear.scout.observe(bars(START + 3600, 0.1, 4010));
    assert.equal(unclear.scout.summary()[1].readings, 0);
    for (const bad of ["", "up", '{"view":"toString","why":"x"}', '{"view":"up"}', "null"]) assert.equal(parseView(bad), null, bad);
    assert.deepEqual(parseView('```json\n{"view":"up","why":"x"}\n```'), { view: 1, why: "x" });
});
