"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSystemCheck } = require("../services/systemCheck");
const { createPublisher } = require("../services/storePublisher");
const { createCjSupplier } = require("../services/cjSupplier");
const { registry } = require("../agents/registry");

const NOW = Date.parse("2026-12-23T15:00:00Z"), at = new Date(NOW - 5000).toISOString();
function setup({ tasks = [], view = {}, model = {}, probe = { status: 200 }, shopify, cj, worker = {} } = {}) {
    let now = NOW; const calls = [];
    const check = createSystemCheck({ clock: () => now, database: () => 1,
        agents: { status: () => ({ registry, tasks, pausedAgents: ["SALES_LEAD"], worker: { status: "ready", lastPollAt: at, ...worker } }),
            model: () => ({ provider: "anthropic", used: 3, limit: 100, ...model }), probe: async name => { calls.push(name); return probe; } },
        autopilot: { view: () => ({ settings: { enabled: true, autoSource: true }, running: false, lastRun: null, catalogue: { total: 4, sellable: 2 }, ...view }) },
        publisher: createPublisher({ env: { NEXUS_SHOPIFY_SHOP: "demo.myshopify.com", NEXUS_SHOPIFY_CLIENT_ID: "id", NEXUS_SHOPIFY_CLIENT_SECRET: "shop-secret" }, fetchImpl: shopify ?? (async url =>
            Response.json(url.endsWith("/access_token") ? { access_token: "t", expires_in: 86399 } : { data: { shop: { name: "MIRACLE", currencyCode: "SAR" }, publications: { nodes: [{ name: "Online Store" }] } } })) }),
        supplier: createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "cj-secret" }, fetchImpl: cj ?? (async url => Response.json({ code: 200, result: true, data: url.includes("getAccessToken") ? { accessToken: "tok" } : { content: [] } })) }) });
    return { check, calls, wait: ms => { now += ms; } };
}
const item = (report, id) => report.items.find(entry => entry.id === id);

test("a healthy system is reported from live tests, and an agent without a task is never called working", async () => {
    const { check } = setup({ tasks: [{ agent: "OPPORTUNITY_SCOUT", provider: "anthropic", status: "completed", updatedAt: at }, { agent: "OPPORTUNITY_SCOUT", provider: "anthropic", status: "failed", updatedAt: at },
        { agent: "MARKETING", provider: "anthropic", status: "failed", error: "Task could not be completed", updatedAt: at }, { agent: "CALL_COACH", provider: "simulation", status: "completed", updatedAt: at }] });
    const report = await check.run(1), agent = id => report.agents.find(entry => entry.id === id).state;
    for (const id of ["database", "worker", "claude", "cj", "shopify", "autopilot"]) assert.equal(item(report, id).state, "ok", id);
    assert.equal(item(report, "salla").state, "warn");
    assert.deepEqual(["OPPORTUNITY_SCOUT", "MARKETING", "SALES_LEAD", "CALL_COACH"].map(agent), ["ok", "fail", "warn", "idle"]);
    assert.equal(report.totals.agents, registry.length);
    assert.equal(report.totals.ok + report.totals.idle + report.totals.warn + report.totals.fail, registry.length);
});

test("faults are named without secrets, and a stopped part says what to press", async () => {
    const { check } = setup({ probe: { status: 502 }, worker: { status: "paused" }, view: { settings: { enabled: true, autoSource: false }, catalogue: { total: 0, sellable: 0 } },
        shopify: async () => new Response("shop-secret", { status: 401 }), cj: async () => new Response("cj-secret", { status: 401 }) });
    const report = await check.run(1);
    for (const id of ["claude", "cj", "shopify"]) assert.equal(item(report, id).state, "fail", id);
    assert.doesNotMatch(JSON.stringify(report), /secret/);
    assert.match(item(report, "autopilot").text, /المورد التلقائي/);
    assert.equal(item(report, "worker").state, "warn");
});

test("a spent daily allowance is reported without another model request, and quick repeats reuse the answer", async () => {
    const spent = setup({ model: { used: 100 } });
    assert.equal(item(await spent.check.run(1), "claude").state, "fail");
    assert.deepEqual(spent.calls, []);
    const s = setup();
    const [a, b] = await Promise.all([s.check.run(1), s.check.run(1)]);
    assert.equal(a, b); await s.check.run(1); assert.equal(s.calls.length, 1);
    s.wait(21_000); await s.check.run(1); assert.equal(s.calls.length, 2);
});
