"use strict";

// What the owner learns when a model refuses a request, and what a refusal costs of the daily limit.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openAgentQueue } = require("../agents/queue");
const { createOrchestrator } = require("../agents/orchestrator");
const { createProviders } = require("../agents/providers");

const refusal = (type, message, status = 400) => () => Response.json({ type: "error", error: { type, message } }, { status });
const LOW_CREDIT = "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";

function setup(answer, limit = 3) {
    const queue = openAgentQueue(":memory:"), warnings = [];
    const providers = createProviders({ env: { NEXUS_AI_ANTHROPIC_URL: "https://api.example/v1/messages", NEXUS_AI_ANTHROPIC_MODEL: "m", NEXUS_AI_ANTHROPIC_API_KEY: "k" },
        fetchImpl: async () => answer(), reserveRequest: (name, day) => queue.reserveRequest(name, day, limit), releaseRequest: (name, day) => queue.releaseRequest(name, day) });
    const orchestrator = createOrchestrator({ queue, providers, activeOwnerId: () => null, remoteEnabled: true });
    const used = () => queue.dailyUsage(new Date().toISOString().slice(0, 10))[0]?.requests ?? 0;
    async function probe() {
        const warn = console.warn;
        console.warn = text => warnings.push(text);
        try { return await orchestrator.probe("anthropic"); } finally { console.warn = warn; }
    }
    return { probe, providers, used, warnings, close: () => orchestrator.close() };
}

test("a refusal for lack of credit is named, in the log and to the owner", async () => {
    const it = setup(refusal("invalid_request_error", LOW_CREDIT));
    try {
        const { status, message } = await it.probe();
        assert.deepEqual([status, message], [502, "anthropic provider returned HTTP 400 (credit too low)"]);
        assert.deepEqual(it.warnings, [message]);
    } finally { it.close(); }
});

test("only the names of known errors come out, never the provider's own text", async () => {
    const secret = "sk-ant-secret prompt text";
    for (const [answer, expected] of [
        [refusal("not_found_error", secret, 404), "anthropic provider returned HTTP 404 (not_found_error)"],
        [refusal(secret, secret), "anthropic provider returned HTTP 400"],
        [() => new Response("<html>" + secret, { status: 502 }), "anthropic provider returned HTTP 502"],
        [() => new Response("{" + "x".repeat(3_000_000), { status: 400 }), "anthropic provider returned HTTP 400"]
    ]) {
        const it = setup(answer);
        try { assert.equal((await it.probe()).message, expected); } finally { it.close(); }
    }
});

test("a refusal for lack of credit and a refused probe do not use up the day's requests, other refused questions do", async () => {
    const refused = setup(refusal("invalid_request_error", LOW_CREDIT)), other = setup(refusal("rate_limit_error", "slow down", 429)), answered = setup(() => Response.json({ content: [{ type: "text", text: "OK" }] }));
    try {
        for (let i = 0; i < 10; i++) assert.match((await refused.probe()).message, /credit too low/);
        assert.equal(refused.used(), 0);
        for (let i = 0; i < 10; i++) await assert.rejects(refused.providers.anthropic.generate("a question"), /credit too low/);
        assert.equal(refused.used(), 0);
        await assert.rejects(other.providers.anthropic.generate("a question"), /HTTP 429/);
        assert.equal(other.used(), 1);
        await answered.probe();
        assert.equal(answered.used(), 1);
    } finally { refused.close(); other.close(); answered.close(); }
});
