"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { councilMembers, countVotes, createScorebook } = require("../services/aiCouncil");
const { createProviders } = require("../agents/providers");
const { createOrchestrator } = require("../agents/orchestrator");
const { openAgentQueue } = require("../agents/queue");
const { createDemoDesk } = require("../services/mt5DemoDesk");

const START = 1_800_000_000_000, T = START / 1000;
const yes = (member, risk = 10) => ({ member, decision: { action: "enter", risk, why: "زخم" } });
const no = member => ({ member, decision: { action: "wait", why: "متضارب" } }), mute = member => ({ member, decision: null });

test("the council list is checked", () => {
    assert.deepEqual(councilMembers(" anthropic, openai ,kimi"), ["anthropic", "openai", "kimi"]);
    assert.deepEqual(councilMembers(undefined), []);
    for (const bad of ["kimi,kimi", "chatgpt", "toString"]) assert.throws(() => councilMembers(bad), RangeError, bad);
});

test("entering needs more than half of the listed models, at the lowest risk, and silence is never a yes", () => {
    const entered = countVotes([yes("anthropic", 30), no("openai"), yes("kimi", 5)]);
    assert.deepEqual([entered.action, entered.risk], ["enter", 5]);
    assert.match(entered.why, /وافق 2 من 3 \(Claude وKimi\)/);
    assert.equal(countVotes([yes("anthropic"), no("openai"), no("kimi")]).action, "wait");
    const silent = countVotes([yes("anthropic"), mute("openai"), mute("kimi")]);
    assert.equal(silent.action, "wait");
    assert.match(silent.why, /لم يرد ChatGPT وKimi/);
    assert.equal(countVotes([yes("anthropic"), no("kimi")]).action, "wait", "two models must both agree");
    assert.equal(countVotes([mute("anthropic"), mute("openai")]), null);
    assert.deepEqual(countVotes([yes("anthropic", 10)]), { action: "enter", risk: 10, why: "زخم" });
});

test("each model reads its own mistakes, and a gap in the prices is not scored", () => {
    const db = new Database(":memory:"), book = createScorebook({ db, clock: () => START });
    const plan = { side: "buy", referencePrice: 100, stopLoss: 98, takeProfit: 106 }, quote = { bid: 99.9, ask: 100 };
    const bar = (i, low, high) => ({ time: T + i * 60, open: 100, low, high, close: 100 });
    try {
        for (const key of ["lost", "gap"]) { book.open(key, "demo:1", key === "gap" ? "BTCUSD" : "XAUUSD", plan, quote, T); book.record(key, [yes("anthropic"), no("kimi"), mute("openai")]); }
        book.observe("demo:2", "XAUUSD", [bar(1, 90, 101)]);
        assert.equal(book.lessons("anthropic"), "", "another account's prices settle nothing");
        book.observe("demo:1", "XAUUSD", [bar(1, 97, 101)]);
        book.observe("demo:1", "BTCUSD", [bar(9, 97, 101)]);
        assert.match(book.lessons("anthropic"), /you entered 1, 0 of them won, average -1\.00R[\s\S]*you said enter/);
        assert.match(book.lessons("kimi"), /you waited 1, and 1 of those would have lost/);
        assert.doesNotMatch(book.lessons("kimi"), /mistakes:\n/);
        assert.equal(book.lessons("openai"), "");
        assert.deepEqual(book.summary(["kimi"]).members, [{ member: "kimi", name: "Kimi", entered: 0, won: 0, averageR: null, waited: 1, avoided: 1 }]);
    } finally { db.close(); }
});

const env = Object.fromEntries([["ANTHROPIC", "https://a.example/v1/messages"], ["OPENAI", "https://o.example/v1/chat/completions"], ["KIMI", "https://k.example/v1/chat/completions"]]
    .flatMap(([name, url]) => [["NEXUS_AI_" + name + "_URL", url], ["NEXUS_AI_" + name + "_MODEL", "m"], ["NEXUS_AI_" + name + "_API_KEY", "key-" + name]]));

test("ChatGPT and Kimi get the newer token limit and the exact answer shape, and a key check leaves room to think", async () => {
    const sent = [], providers = createProviders({ env, fetchImpl: async (url, options) => { sent.push({ url, body: JSON.parse(options.body) }); return Response.json({ choices: [{ message: { content: "OK" } }] }); } });
    for (const name of ["openai", "kimi"]) { await providers[name].generate("Q", { decisionRisks: [5, 10] }); await providers[name].generate("Q", { probe: true }); }
    for (const { body } of sent) assert.ok(body.max_tokens === undefined && body.max_completion_tokens >= 1024);
    for (const { body } of [sent[0], sent[2]]) assert.deepEqual(body.response_format.json_schema.schema.properties.risk.enum, [0, 5, 10]);
    assert.deepEqual(sent.map(item => item.body.reasoning_effort), [undefined, undefined, "low", "low"]);
});

test("the whole council is asked at once, one failure does not stop the others, and no key reaches the result", async () => {
    const queue = openAgentQueue(":memory:", { clock: () => START, leaseMs: 240_000 }), prompts = {};
    const answer = JSON.stringify({ action: "enter", risk: 5, why: "زخم" });
    const providers = createProviders({ env, fetchImpl: async (url, options) => {
        const body = JSON.parse(options.body), host = new URL(url).hostname[0];
        prompts[host] = body.messages[0].content;
        if (host === "o") return new Response("key-OPENAI", { status: 401 });
        return Response.json(host === "a" ? { content: [{ type: "text", text: answer }] } : { choices: [{ message: { content: answer } }] });
    } });
    const orchestrator = createOrchestrator({ queue, providers, activeOwnerId: () => 1, remoteEnabled: true, clock: () => START });
    const ask = council => orchestrator.submit(1, { agent: "CENTRAL_ORCHESTRATOR", provider: "anthropic", input: "Question" }, { decisionRisks: [5], council });
    try {
        for (const bad of [{}, { local: "" }, { kimi: 5 }, null]) assert.equal(ask(bad).status, 400);
        const { task } = ask({ anthropic: "Claude's record", openai: "", kimi: "Kimi's record" });
        for (let i = 0; i < 40; i++) await new Promise(resolve => setImmediate(resolve));
        const { status, result } = queue.get(1, task.id);
        assert.equal(status, "completed");
        assert.deepEqual(JSON.parse(result.text).answers.map(item => [item.provider, item.text ?? item.error]),
            [["anthropic", answer], ["openai", "openai provider returned HTTP 401"], ["kimi", answer]]);
        assert.match(prompts.k, /Kimi's record/);
        assert.doesNotMatch(prompts.k, /Claude's record/);
        assert.doesNotMatch(result.text, /key-/);
    } finally { orchestrator.close(); }
});

function openDesk({ reply, ready = true, council, live = false } = {}) {
    let now = START;
    const asked = [], db = new Database(":memory:"), model = { reply, activeOwnerId: () => 1, ready: () => ready, result: () => model.reply, submit: (...args) => "t" + asked.push(args) };
    const desk = createDemoDesk({ db, secret: "s".repeat(40), runtime: model, clock: () => now, ledgerPath: () => ":memory:", env: {
        NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"1","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3", NEXUS_MT5_COUNCIL: council,
        ...(live ? { NEXUS_MT5_LIVE_AGENT_ENABLED: "true", NEXUS_MT5_LIVE_ACCOUNTS: '[{"login":"2","server":"Tickmill-Live"}]', NEXUS_MT5_LIVE_EA_SECRET: "l".repeat(40) } : {}) } });
    const report = (index = 0, quiet = false) => {
        const at = now / 1000, last = Math.floor(at / 60) * 60 - 60;
        let close = 4000;
        const candles = Array.from({ length: 70 }, (_, i) => { const open = close; if (!quiet && i >= 65) close += 2; return { time: last - (69 - i) * 60, open, close, high: close + .5, low: open - .5, volume: i >= 65 ? 300 : 100 }; });
        desk.desks[index].accept(JSON.stringify({ symbol: "XAUUSD", sentAt: at, account: { dayStart: 1000, lossPercent: 50 }, quote: { bid: close, ask: close + .1, time: at }, candles }));
        return desk.desks[index].markets()[0];
    };
    return { desk, model, asked, report, advance: ms => { now += ms; }, close() { desk.close(); db.close(); } };
}
const says = data => ({ status: "completed", text: JSON.stringify(data) });

test("practice sends the order at once, even when the AI says wait, fails or cannot be asked", () => {
    for (const options of [{ reply: says({ action: "wait", why: "متضارب" }) }, { reply: { status: "failed" } }, { reply: { status: "running" } }, { ready: false }]) {
        const h = openDesk(options);
        try {
            assert.equal(h.desk.practising(), false, "off until the owner turns it on");
            h.desk.setPractice(true);
            assert.equal(h.report().decision, "practice buy order queued");
            const [order] = h.desk.desks[0].bridge.orders();
            assert.deepEqual([order.status, order.volume, h.desk.desks[0].riskOf(order.id)], ["approved", 0.01, 5]);
        } finally { h.close(); }
    }
});

test("practice keeps the AI's opinion for the page, and followers get only its yes", () => {
    for (const [reply, opinion, followed] of [[says({ action: "wait", why: "متضارب" }), "the AI agent would have waited: متضارب", 0], [says({ action: "enter", risk: 10, why: "زخم" }), "the AI agent agreed with the practice trade: زخم", 1]]) {
        const h = openDesk({ reply }), entries = [];
        try {
            h.desk.onEnter(entry => entries.push(entry));
            h.desk.setPractice(true);
            h.report();
            h.advance(10_000);
            assert.equal(h.report().answer.decision, opinion);
            assert.equal(entries.length, followed);
            assert.equal(h.desk.desks[0].bridge.orders().length, 1);
        } finally { h.close(); }
    }
});

test("practice never opens a trade on the real account, and the owner's stop still wins", () => {
    const h = openDesk({ live: true, reply: says({ action: "wait", why: "x" }) });
    try {
        h.desk.setPractice(true);
        h.report(1);
        assert.equal(h.desk.desks[1].bridge.orders().length, 0);
        h.desk.setHalted(true);
        h.report(0);
        assert.equal(h.desk.desks[0].bridge.orders().length, 0);
        assert.throws(() => h.desk.setPractice("yes"), RangeError);
    } finally { h.close(); }
});

test("the desk counts a council's votes, and a wrong list falls back to one model", () => {
    const enter = JSON.stringify({ action: "enter", risk: 5, why: "زخم" }), wait = JSON.stringify({ action: "wait", why: "ضعيف" });
    for (const [kimi, orders] of [[enter, 1], [wait, 0]]) {
        const h = openDesk({ council: "anthropic,openai,kimi", reply: says({ answers: [{ provider: "anthropic", text: enter }, { provider: "openai", error: "x" }, { provider: "kimi", text: kimi }] }) });
        try {
            h.report();
            assert.deepEqual(Object.keys(h.asked[0][3].council), ["anthropic", "openai", "kimi"]);
            assert.equal(h.desk.desks[0].bridge.orders().length, orders);
            assert.equal(h.desk.council().last.votes.length, 2);
        } finally { h.close(); }
    }
    const h = openDesk({ council: "gpt", reply: says({ action: "enter", risk: 5, why: "x" }) });
    try { h.report(); assert.equal(h.desk.council(), null); assert.equal(h.desk.desks[0].bridge.orders().length, 1); } finally { h.close(); }
});
