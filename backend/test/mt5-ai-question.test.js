"use strict";

// The MT5 bot's question on its whole way: agent, task queue, worker and the request that leaves for the model.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { openAgentQueue } = require("../agents/queue");
const { createOrchestrator } = require("../agents/orchestrator");
const { createProviders } = require("../agents/providers");
const { createDemoAgent, parseDecision } = require("../services/mt5DemoAgent");

const START = 1_800_000_000_000;
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
const reply = data => Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(data) }] });
const isTrade = body => body.messages[0].content.includes("You are the trading agent of MetaTrader 5 accounts");

function setup(answer) {
    let now = START;
    const sent = [], queue = openAgentQueue(":memory:", { clock: () => now, leaseMs: 240_000 });
    const providers = createProviders({ env: { NEXUS_AI_ANTHROPIC_URL: "https://api.example/v1/messages", NEXUS_AI_ANTHROPIC_MODEL: "m", NEXUS_AI_ANTHROPIC_API_KEY: "k" },
        fetchImpl: async (_url, options) => { const body = JSON.parse(options.body); sent.push(body); return answer(body); } });
    const orchestrator = createOrchestrator({ queue, providers, activeOwnerId: () => 1, remoteEnabled: true, clock: () => now });
    const runtime = { activeOwnerId: () => 1, ready: () => true,
        submit(ownerId, agent, input, options) {
            const result = orchestrator.submit(ownerId, { agent, provider: "anthropic", input }, options);
            return result.status === 202 ? result.task.id : null;
        },
        result(ownerId, id) { const task = queue.get(ownerId, id); return task && { status: task.status, text: task.result?.text }; } };
    const db = new Database(":memory:"), agent = createDemoAgent({ runtime, db, clock: () => now });
    const candles = Array.from({ length: 70 }, (_, i) => ({ time: START / 1000 - (70 - i) * 60, open: 4000, high: 4002, low: 3999, close: 4001, volume: 100 }));
    const ask = (side, sizing) => agent.ask("XAUUSD", { side, atr: 3, level: 4000, moveAtr: 2.4, volumeRatio: 1.8 }, candles, { bid: 4001, ask: 4001.2 }, "", sizing);
    return { sent, queue, orchestrator, runtime, agent, ask, advance: ms => { now += ms; }, close() { orchestrator.close(); db.close(); } };
}

test("the model gets the trading question alone, without the store manager's instructions", async () => {
    const bot = setup(() => reply({ action: "enter", why: "زخم واضح", risk: 10 }));
    try {
        const key = bot.ask("buy");
        await settle();
        const prompt = bot.sent[0].messages[0].content;
        for (const text of ["chief executive", "trading academy", "no authority to take actions", "Return analysis for human review", "Paper analysis"]) assert.ok(!prompt.includes(text), text);
        assert.ok(prompt.indexOf("You are the trading agent") < 300, "nothing long stands before the question");
        assert.deepEqual(bot.agent.answer(key), { decision: { action: "enter", risk: 10, why: "زخم واضح" } });
    } finally { bot.close(); }
});

test("the reply must be a decision, with only the risk levels allowed for that side", async () => {
    const bot = setup(() => reply({ action: "wait", why: "الأدلة متضاربة", risk: 0 }));
    try {
        const key = bot.ask("sell");
        await settle();
        const { schema, type } = bot.sent[0].output_config.format;
        assert.equal(type, "json_schema");
        assert.deepEqual(schema.properties.action.enum, ["wait", "enter"]);
        assert.deepEqual(schema.properties.risk.enum, [0, 5, 10, 15]);
        assert.deepEqual([schema.required, schema.additionalProperties], [["action", "why", "risk"], false]);
        assert.deepEqual(bot.agent.answer(key), { decision: { action: "wait", why: "الأدلة متضاربة" } });
    } finally { bot.close(); }
});

test("when the agent chooses the size, the reply must name one of the offered contracts", async () => {
    const bot = setup(() => reply({ action: "enter", why: "كسر واضح", risk: 5, contracts: 2 }));
    try {
        const key = bot.ask("buy", { sizes: [1, 2, 5], loss: 20 });
        await settle();
        const { schema } = bot.sent[0].output_config.format;
        assert.deepEqual(schema.properties.contracts, { type: "integer", enum: [0, 1, 2, 5] });
        assert.deepEqual(schema.required, ["action", "why", "risk", "contracts"]);
        assert.deepEqual(bot.agent.answer(key), { decision: { action: "enter", risk: 5, contracts: 2, why: "كسر واضح" } });
        for (const decisionSizes of [[], [0], [101], "5"]) {
            assert.equal(bot.runtime.submit(1, "CENTRAL_ORCHESTRATOR", "Question", { decisionRisks: [5], decisionSizes }), null, JSON.stringify(decisionSizes));
        }
    } finally { bot.close(); }
});

test("a slow task of another agent does not hold the trading question back", async () => {
    const bot = setup(body => isTrade(body) ? reply({ action: "enter", why: "زخم", risk: 5 }) : new Promise(() => {}));
    try {
        assert.ok(bot.runtime.submit(1, "MARKET_INTELLIGENCE", "A long report"));
        await settle();
        const key = bot.ask("buy");
        await settle();
        assert.equal(bot.sent.length, 2);
        assert.equal(bot.agent.answer(key).decision?.action, "enter");
    } finally { bot.close(); }
});

test("ordinary tasks still run one at a time", async () => {
    const bot = setup(() => new Promise(() => {}));
    try {
        for (const text of ["First report", "Second report"]) assert.ok(bot.runtime.submit(1, "MARKET_INTELLIGENCE", text));
        await settle();
        assert.equal(bot.sent.length, 1);
    } finally { bot.close(); }
});

test("a question nobody can use any more is not sent to the paid model", async () => {
    const bot = setup(() => reply({ action: "wait", why: "انتظار", risk: 0 }));
    try {
        bot.orchestrator.setControls({ paused: true, pausedAgents: [] });
        const key = bot.ask("buy");
        bot.advance(61_000);
        bot.orchestrator.setControls({ paused: false, pausedAgents: [] });
        await settle();
        assert.equal(bot.sent.length, 0);
        assert.match(bot.agent.answer(key).problem, /did not answer in time/);
    } finally { bot.close(); }
});

test("risk levels that are not plain numbers are refused before the queue", () => {
    const bot = setup(() => reply({}));
    try {
        for (const decisionRisks of [[], ["5"], [0], [5.5], [101], "5", Array(11).fill(5)]) {
            assert.equal(bot.runtime.submit(1, "CENTRAL_ORCHESTRATOR", "Question", { decisionRisks }), null, JSON.stringify(decisionRisks));
        }
    } finally { bot.close(); }
});

test("a decision is read whatever the capitals, and a wrong risk is still refused", () => {
    assert.equal(parseDecision('{"action":"Enter","risk":10,"why":"x"}', "buy")?.action, "enter");
    assert.deepEqual(parseDecision('{"action":"Wait","risk":0,"why":"x"}', "buy"), { action: "wait", why: "x" });
    for (const risk of [0, 20, 50]) assert.equal(parseDecision(JSON.stringify({ action: "enter", risk, why: "x" }), "sell"), null);
});

test("a failure that comes late is final, and a quick one is tried again", async () => {
    let failLate = false;
    const bot = setup(() => { if (failLate) bot.advance(55_000); return Response.json({}, { status: 500 }); });
    try {
        bot.ask("buy");
        await settle();
        assert.equal(bot.queue.list(1)[0].status, "queued", "an answer after a second try would still be in time");
        failLate = true;
        bot.orchestrator.setControls({ paused: false, pausedAgents: [] });
        await settle();
        assert.equal(bot.queue.list(1)[0].status, "failed");
        bot.orchestrator.setControls({ paused: false, pausedAgents: [] });
        await settle();
        assert.equal(bot.sent.length, 2, "no third paid request");
    } finally { bot.close(); }
});