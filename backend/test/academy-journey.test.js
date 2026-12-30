"use strict";

// The customer's way through the academy, over HTTP: a sold code, the lessons, the professor, the devices and the end of the subscription.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const express = require("express");
const { createAcademy } = require("../services/academy");
const { createAcademyRouters } = require("../routes/academy");

const DAY = 86_400_000, START = 1_800_000_000_000, QUESTION = "ما الفرق بين الوقف والهدف؟";

async function open(t, answer = () => ({ status: "completed", text: "الوقف يحدد خسارتك." })) {
    const db = new Database(":memory:"), state = { now: START, answer, tasks: 0 };
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: () => "task-" + ++state.tasks, result: (_owner, id) => state.answer(id) };
    const academy = createAcademy(db, { runtime, clock: () => state.now, bank: null, usdt: null });
    const { visitor } = createAcademyRouters(academy, { auth: (_req, _res, next) => next(), displayLicensed: () => false });
    const app = express().use(express.json()).use("/api/academy", visitor);
    const server = await new Promise(done => { const s = app.listen(0, "127.0.0.1", () => done(s)); });
    t.after(() => { server.close(); server.closeAllConnections(); db.close(); });
    const call = async (path, { token, body } = {}) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/academy/${path}`, { method: body ? "POST" : "GET",
            headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) }, ...(body && { body: JSON.stringify(body) }) });
        return { ...(await response.json()), status: response.status };
    };
    const sell = (plan, days) => academy.issue(1, { plan, days, count: 1 })[0];
    return { academy, state, call, sell, enter: async code => (await call("redeem", { body: { code } })).token };
}

test("a visitor reads three lessons and is asked for a subscription on the others", async t => {
    const { call } = await open(t);
    const { lessons } = await call("overview");
    const statuses = await Promise.all(lessons.map(async l => (await call("lessons/" + l.id)).status));
    assert.equal(lessons.length, 12);
    assert.deepEqual(statuses, lessons.map(l => (l.free ? 200 : 402)));
    assert.equal(lessons.filter(l => l.free).length, 3);
    assert.equal((await call("questions", { body: { question: QUESTION } })).status, 402);
});

for (const [plan, days] of [["trial", 7], ["monthly", 30]]) test(`a ${plan} code opens everything for ${days} days from first use, then closes`, async t => {
    const { call, sell, enter, state } = await open(t);
    const code = sell(plan, days);
    state.now += 40 * DAY; // waiting in the shop costs the customer nothing
    const token = await enter(" " + code.toLowerCase().replaceAll("-", " ") + " ");
    const { lessons, session } = await call("overview", { token });
    assert.equal(Date.parse(session.expiresAt), state.now + days * DAY);
    for (const l of lessons) assert.equal((await call("lessons/" + l.id, { token })).status, 200);
    const { id, status, remaining } = await call("questions", { token, body: { question: QUESTION } });
    assert.deepEqual([status, remaining], [202, 9]);
    const answered = await call("questions/" + id, { token });
    assert.equal(answered.text, "الوقف يحدد خسارتك.");
    state.now += days * DAY + 1;
    assert.equal((await call("lessons/" + lessons.at(-1).id, { token })).status, 402);
    assert.equal((await call("redeem", { body: { code } })).status, 401);
});

test("a code works on three devices, and the fourth signs the oldest out", async t => {
    const { call, sell, enter, state } = await open(t);
    const code = sell("trial", 7), tokens = [];
    for (let i = 0; i < 4; i++) { state.now += 1000; tokens.push(await enter(code)); }
    const sessions = await Promise.all(tokens.map(async token => Boolean((await call("overview", { token })).session)));
    assert.deepEqual(sessions, [false, true, true, true]);
});

test("ten answered questions a day, renewed the next day", async t => {
    const { call, sell, enter, state } = await open(t);
    const token = await enter(sell("trial", 7)), ask = () => call("questions", { token, body: { question: QUESTION } });
    for (let i = 0; i < 10; i++) assert.equal((await ask()).status, 202);
    assert.equal((await ask()).status, 429);
    state.now += DAY;
    assert.equal((await ask()).status, 202);
});

test("a question the professor could not answer is not taken from the ten", async t => {
    const { call, sell, enter, state } = await open(t, () => ({ status: "failed" }));
    const token = await enter(sell("trial", 7)), ask = () => call("questions", { token, body: { question: QUESTION } });
    for (let i = 0; i < 12; i++) assert.equal((await ask()).status, 202, "failed question " + i);
    state.answer = id => (Number(id.slice(5)) <= 12 ? { status: "failed" } : { status: "completed", text: "جواب" });
    assert.equal((await ask()).remaining, 9);
});

test("failures cannot be repeated without end", async t => {
    const { call, sell, enter } = await open(t, () => ({ status: "failed" }));
    const token = await enter(sell("trial", 7));
    for (let i = 0; i < 30; i++) assert.equal((await call("questions", { token, body: { question: QUESTION } })).status, 202);
    assert.equal((await call("questions", { token, body: { question: QUESTION } })).status, 429);
});

test("a wrong or cancelled code opens nothing", async t => {
    const { academy, call, sell, enter } = await open(t);
    assert.equal((await call("redeem", { body: { code: "MRC-AAAAA-BBBBB-CCCCC" } })).status, 401);
    const token = await enter(sell("trial", 7));
    academy.revoke(1, academy.ownerView(1).codes[0].id);
    assert.equal((await call("overview", { token })).session, null);
});
