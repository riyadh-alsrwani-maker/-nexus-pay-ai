"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const Database = require("better-sqlite3");
const { createCeo } = require("../services/ceo");
const { createCeoRouter } = require("../routes/ceo");
const { agentById } = require("../agents/registry");
const { playbookContext } = require("../services/agentPlaybooks");
const library = require("../data/ceoSkills.json");

const ITEM = "0a1b2c3d-0000-4000-8000-000000000001";
function setup({ mode = "review", ready = true, listed = "published", db = new Database(":memory:") } = {}) {
    const tasks = new Map(), calls = [], done = [];
    let now = 1_000_000;
    const items = [{ id: ITEM, copy: { title: "موزع علب" }, price: 59, margin: 31, status: "review", listings: {}, url: "https://supplier.example/x", note: null }];
    const runtime = { ready: () => ready, activeOwnerId: () => 1,
        submit(_owner, agent, input, options) { const id = "t" + (calls.length + 1); calls.push({ id, agent, input, options }); tasks.set(id, { status: "queued" }); return id; },
        result: (_owner, id) => tasks.get(id) ?? null };
    const autopilot = { start: () => { done.push("research"); return true; }, hideItem: async () => true,
        listItem: async (_owner, id, visible) => { done.push(["publish", id, visible]); items[0].status = listed; if (listed !== "published") items[0].note = "سلة: أضف رمز الربط"; return listed; },
        view: () => ({ settings: { enabled: true, mode, minMargin: 30 }, ready: true, stores: [{ id: "salla", configured: true }], supplier: { configured: false }, catalogue: { total: 1, sellable: 1 }, items }) };
    const ceo = createCeo(db, { runtime, autopilot, adTeam: { view: () => ({ ads: [] }), create: () => done.push("ad") }, clock: () => now, intervalMs: 1e9 });
    const answer = (id, value) => tasks.set(id, { status: "completed", text: typeof value === "string" ? value : JSON.stringify(value) });
    return { ceo, calls, tasks, items, done, db, answer, wait: ms => { now += ms; }, last: () => ceo.view(1).turns.at(-1) };
}

test("the CEO plans, orders agents by skill, then reviews their results", () => {
    const s = setup();
    s.ceo.ask(1, "أي منتج نبدأ به؟");
    assert.throws(() => s.ceo.ask(1, "ثانية"), { status: 409 });
    assert.match(s.calls[0].input, /موزع علب المشروبات/);
    s.answer("t1", { reply: "كلّفت اثنين.", orders: [{ skill: "local-price", brief: "قارن موزع العلب" }, { skill: "scriptwriter", brief: "اكتب مشهدًا" },
        { skill: "local-price", brief: "مكرر" }, { agent: "CENTRAL_ORCHESTRATOR", brief: "لا" }, { agent: "NOPE", brief: "لا" }] });
    s.ceo.advance(1);
    assert.deepEqual(s.calls.slice(1).map(c => [c.agent, c.options.webSearch]), [["COMPETITIVE_ANALYST", true], ["ADS_CREATIVE_STRATEGIST", false]]);
    assert.match(s.calls[1].input, /Method \(local-price\)/);
    assert.equal(s.last().status, "working");
    s.answer("t2", "السعر المحلي 56"); s.tasks.set("t3", { status: "failed" });
    s.ceo.advance(1);
    assert.equal(s.calls[3].agent, "CENTRAL_ORCHESTRATOR");
    assert.match(s.calls[3].input, /السعر المحلي 56/);
    assert.match(s.calls[3].input, /No result from: scriptwriter/);
    s.answer("t4", { reply: "نبدأ بالموزع.", orders: [{ skill: "local-price", brief: "لا أوامر في المراجعة" }], actions: [{ type: "publish", ref: ITEM.slice(0, 8) }] });
    s.ceo.advance(1);
    assert.equal(s.calls.length, 4);
    assert.equal(s.last().summary, "نبدأ بالموزع.");
    assert.equal(s.last().status, "done");
});

test("store actions wait for the owner's tap, use store data on the button, and run once", async () => {
    const s = setup();
    const id = s.ceo.ask(1, "انشر");
    s.answer("t1", { reply: "جاهز.", actions: [{ type: "publish", ref: ITEM.slice(0, 8), label: "مجاني" }, { type: "delete", ref: ITEM }, { type: "hide", ref: ITEM.slice(0, 8) }, { type: "publish", ref: "ffffffff" }] });
    s.ceo.advance(1);
    assert.deepEqual(s.last().proposals.map(p => p.label), ["انشر «موزع علب» بسعر 59 ريالًا (هامش 31٪)"]);
    assert.deepEqual(s.done, []);
    await Promise.allSettled([s.ceo.decide(1, id, 0, true), s.ceo.decide(1, id, 0, true)]);
    assert.deepEqual(s.done, [["publish", ITEM, true]]);
    assert.equal(s.last().proposals[0].state, "done");
    await assert.rejects(s.ceo.decide(2, id, 0, true), { status: 404 });
});

test("a changed price or a partial listing is reported, never called a success", async () => {
    const s = setup({ listed: "partial" });
    const actions = [{ type: "publish", ref: ITEM.slice(0, 8) }];
    let id = s.ceo.ask(1, "انشر"); s.answer("t1", { reply: "ها هو.", actions }); s.ceo.advance(1);
    s.items[0].price = 79; await s.ceo.decide(1, id, 0, true);
    assert.deepEqual([s.last().proposals[0].state, s.done.length], ["failed", 0]);
    id = s.ceo.ask(1, "مجددًا"); s.answer("t2", { reply: "ها هو.", actions }); s.ceo.advance(1);
    await s.ceo.decide(1, id, 0, true);
    assert.equal(s.last().proposals[0].state, "failed");
    assert.match(s.last().proposals[0].result, /بعض المتاجر.*سلة/);
});

test("broken replies, silence, stop and restarts end clearly", () => {
    const s = setup();
    s.ceo.ask(1, "أ"); s.answer("t1", '{"reply": "مقطوع'); s.ceo.advance(1);
    assert.equal(s.last().status, "failed");
    s.ceo.ask(1, "ب"); s.answer("t2", "رد عادي"); s.ceo.advance(1);
    assert.deepEqual([s.last().status, s.last().reply], ["done", "رد عادي"]);
    s.ceo.ask(1, "ج"); s.ceo.advance(1); assert.equal(s.last().status, "thinking");
    s.wait(16 * 60_000); s.ceo.advance(1); assert.equal(s.last().status, "failed");
    s.ceo.ask(1, "د"); assert.equal(s.ceo.stop(1), true); assert.equal(s.last().status, "stopped");
    const id = s.ceo.ask(1, "هـ"); s.answer("t5", { reply: "x", actions: [{ type: "ad" }] }); s.ceo.advance(1);
    s.db.prepare("UPDATE ceo_turns SET proposals=replace(proposals,'\"pending\"','\"running\"') WHERE id=?").run(id);
    assert.equal(setup({ db: s.db }).last().proposals[0].state, "uncertain");
});

test("every prompt fits the queue limit even with long talk and results", () => {
    const s = setup(), long = "كلمة ".repeat(195).trim();
    for (let i = 0; i < 5; i++) { s.ceo.ask(1, long); s.answer("t" + s.calls.length, long.repeat(3)); s.ceo.advance(1); }
    s.ceo.ask(1, long); const first = s.calls.length;
    s.answer("t" + first, { reply: "x", orders: ["trend-scout", "supplier-check", "landed-cost"].map(skill => ({ skill, brief: long.repeat(3) })) });
    s.ceo.advance(1);
    for (let i = 1; i <= 3; i++) s.answer("t" + (first + i), long.repeat(9));
    s.ceo.advance(1);
    assert.equal(s.calls.length, first + 4);
    for (const call of s.calls) assert.ok(call.input.length <= 4000, call.agent + " " + call.input.length);
});

test("the skill library matches the registry and the CEO's playbook", () => {
    const book = playbookContext("CENTRAL_ORCHESTRATOR");
    assert.ok(!book.includes("[...trimmed]"));
    assert.equal(new Set(library.skills.map(s => s.id)).size, 43);
    for (const skill of library.skills) {
        assert.ok(agentById.has(skill.agent), skill.id);
        assert.ok(library.groups.some(g => g.id === skill.group));
        if (skill.agent !== "CENTRAL_ORCHESTRATOR") assert.ok(book.includes(skill.id), skill.id);
    }
});

test("routes need the owner, and say when no model is linked", async () => {
    const s = setup({ ready: false }), app = express(); app.use(express.json());
    app.use("/ceo", createCeoRouter(s.ceo, { auth: (req, res, next) => req.get("x-owner") ? (req.owner = { id: 1 }, next()) : res.sendStatus(401) }));
    const server = http.createServer(app); await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${server.address().port}/ceo`, headers = { "x-owner": "1", "Content-Type": "application/json" };
    try {
        assert.equal((await fetch(url)).status, 401);
        assert.equal((await fetch(url + "/messages", { method: "POST", headers, body: JSON.stringify({ text: "مرحبا" }) })).status, 503);
        const skills = await (await fetch(url + "/skills", { headers })).json();
        assert.equal(skills.skills.length, 43); assert.equal(skills.skills[0].method, undefined);
        assert.equal((await fetch(url + "/turns/9/actions/0", { method: "POST", headers, body: "{\"approve\":true}" })).status, 404);
    } finally { server.close(); }
});

test("in auto mode the CEO's store actions run without a tap, but an ad or a flagged product still waits", async () => {
    for (const note of [null, "راجع النص"]) {
        const s = setup({ mode: "auto" });
        s.items[0].note = note;
        s.ceo.ask(1, "أضف منتجات");
        assert.match(s.calls[0].input, /carries out at once/);
        s.answer("t1", { reply: "بدأت.", actions: [{ type: "research" }, { type: "publish", ref: ITEM.slice(0, 8) }, { type: "ad" }] });
        s.ceo.advance(1);
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.deepEqual(s.last().proposals.map(p => p.state), ["done", note ? "pending" : "done", "pending"]);
        assert.deepEqual(s.done, note ? ["research"] : ["research", ["publish", ITEM, true]]);
    }
});
