"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createProviders } = require("../agents/providers");

test("request reservation occurs before inference and captures provider-reported tokens only", async () => {
    let allowed = false;
    let calls = 0;
    const measured = [];
    const { anthropic } = createProviders({ env: {
        NEXUS_AI_ANTHROPIC_URL: "https://fixture.example/v1/messages",
        NEXUS_AI_ANTHROPIC_MODEL: "fixture", NEXUS_AI_ANTHROPIC_API_KEY: "fixture"
    }, reserveRequest: () => allowed, recordUsage: (name, _day, usage) => measured.push({ name, ...usage }),
    fetchImpl: async () => {
        calls++;
        return Response.json({ content: [{ type: "text", text: "result" }], usage: { input_tokens: 42, output_tokens: 7 } });
    } });
    await assert.rejects(anthropic.generate("Fixture"), /limit reached/);
    assert.equal(calls, 0);
    allowed = true;
    assert.equal(await anthropic.generate("Fixture"), "result");
    assert.deepEqual(measured, [{ name: "anthropic", input: 42, output: 7 }]);
});

test("all five provider adapters construct requests and extract text", async () => {
    const examples = [
        ["openai", "https://api.example/v1/chat/completions", "Authorization", { choices: [{ message: { content: "text" } }] }],
        ["anthropic", "https://api.example/v1/messages", "x-api-key", { content: [{ type: "text", text: "text" }] }],
        ["google", "https://api.example/v1beta/models", "x-goog-api-key", { candidates: [{ content: { parts: [{ text: "text" }] } }] }],
        ["local", "http://127.0.0.1:11434/v1/chat/completions", null, { choices: [{ message: { content: "text" } }] }],
        ["external", "https://external.example/v1/chat/completions", "Authorization", { choices: [{ message: { content: "text" } }] }]
    ];
    for (const [name, url, authHeader, body] of examples) {
        const prefix = `NEXUS_AI_${name.toUpperCase()}`;
        const env = { [`${prefix}_URL`]: url, [`${prefix}_MODEL`]: "model", NEXUS_AI_EXTERNAL_AUTHORIZED: "true" };
        if (authHeader) env[`${prefix}_API_KEY`] = "fake-secret";
        const providers = createProviders({ env, fetchImpl: async (endpoint, options) => {
            assert.equal(endpoint, name === "google" ? url + "/model:generateContent" : url);
            assert.equal(options.redirect, "error");
            assert.equal(options.method, "POST");
            assert.match(options.body, /Local evidence/);
            if (authHeader) assert.match(options.headers[authHeader], /fake-secret/);
            assert.doesNotMatch(options.body, /fake-secret/);
            return Response.json(body);
        } });
        assert.equal(await providers[name].generate("Local evidence"), "text");
        assert.doesNotMatch(JSON.stringify(providers), /fake-secret/);
    }
});

test("disabled providers and non-loopback local configuration", () => {
    const env = {
        NEXUS_AI_EXTERNAL_URL: "https://example.test",
        NEXUS_AI_EXTERNAL_MODEL: "model",
        NEXUS_AI_EXTERNAL_API_KEY: "fake-secret"
    };
    assert.deepEqual(createProviders({ env }), {});
    assert.throws(() => createProviders({ env: {
        NEXUS_AI_LOCAL_URL: "http://example.test/?key=fake-secret",
        NEXUS_AI_LOCAL_MODEL: "model"
    } }), /^Error: Invalid local provider endpoint$/);
});

test("provider errors redact sensitive URLs, request data and response bodies", async () => {
    const env = { NEXUS_AI_LOCAL_URL: "http://localhost:3000", NEXUS_AI_LOCAL_MODEL: "model" };
    const { local } = createProviders({ env, fetchImpl: async () => new Response("fake-secret", { status: 401 }) });
    await assert.rejects(local.generate("prompt"), /^Error: local provider returned HTTP 401$/);
    const requestFailure = createProviders({ env, fetchImpl: async () => { throw new Error("fake-secret"); } });
    await assert.rejects(requestFailure.local.generate("prompt"), /^Error: local provider request failed$/);
});

test("aborts a pending request at the provider deadline", async () => {
    const env = { NEXUS_AI_LOCAL_URL: "http://localhost:3000", NEXUS_AI_LOCAL_MODEL: "model" };
    const { local } = createProviders({ env, timeoutMs: 5, fetchImpl: async (_url, { signal }) => {
        await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, 1000);
            signal.addEventListener("abort", () => {
                clearTimeout(timer);
                reject(signal.reason);
            }, { once: true });
        });
    } });
    await assert.rejects(local.generate("prompt"), /^Error: local provider timed out$/);
});


test("rejects oversized provider responses", async () => {
    const env = { NEXUS_AI_LOCAL_URL: "http://localhost:3000", NEXUS_AI_LOCAL_MODEL: "model" };
    const { local } = createProviders({ env, fetchImpl: async () => new Response(Buffer.alloc(1024 * 1024 + 1)) });
    await assert.rejects(local.generate("prompt"), /^Error: local provider returned invalid data$/);
});

test("native Ollama sends a bounded loopback request and rejects cloud model names", async () => {
    const env = { NEXUS_AI_LOCAL_PROTOCOL: "ollama", NEXUS_AI_LOCAL_URL: "http://127.0.0.1:11434/api/generate",
        NEXUS_AI_LOCAL_MODEL: "fixture-local" };
    const { local } = createProviders({ env, fetchImpl: async (url, options) => {
        assert.equal(url, env.NEXUS_AI_LOCAL_URL);
        assert.deepEqual(JSON.parse(options.body), { model: "fixture-local", prompt: "Probe", stream: false,
            options: { num_predict: 1024 } });
        return Response.json({ done: true, response: "Fixture response" });
    } });
    assert.equal(await local.generate("Probe"), "Fixture response");
    assert.throws(() => createProviders({ env: { ...env, NEXUS_AI_LOCAL_MODEL: "fixture:cloud" } }), /local model/);
});

test("runtime can isolate bad optional provider configuration while preserving local", () => {
    const env = {
        NEXUS_AI_LOCAL_URL: "http://127.0.0.1:8080/v1/chat/completions",
        NEXUS_AI_LOCAL_MODEL: "fixture", NEXUS_AI_OPENAI_URL: "invalid",
        NEXUS_AI_OPENAI_MODEL: "fixture", NEXUS_AI_OPENAI_API_KEY: "fixture"
    };
    const failed = [];
    assert.throws(() => createProviders({ env }), /Invalid openai/i);
    const providers = createProviders({ env, onInvalid: name => failed.push(name) });
    assert.deepEqual(Object.keys(providers), ["local"]);
    assert.deepEqual(failed, ["openai"]);
});

test("local probe reports safe failure details without exposing raw provider errors", async () => {
    const { createOrchestrator } = require("../agents/orchestrator");
    let message = "local provider returned HTTP 503";
    const orchestrator = createOrchestrator({ providers: {
        local: { authenticated: true, model: "fixture", async generate() { throw new Error(message); } }
    } });
    try {
        const unavailable = await orchestrator.probe("local");
        assert.equal(unavailable.status, 502);
        assert.equal(unavailable.message, message);
        assert.equal(unavailable.provider.status, "failed");
        message = "Sensitive upstream detail";
        assert.equal((await orchestrator.probe("local")).message, "Provider request failed");
    } finally { orchestrator.close(); }
});

test("Claude gets room to think and still write", async () => {
    const { createProviders } = require("../agents/providers"); let sent;
    const providers = createProviders({ env: { NEXUS_AI_REMOTE_ENABLED: "true", NEXUS_AI_ANTHROPIC_URL: "https://api.anthropic.com/v1/messages", NEXUS_AI_ANTHROPIC_MODEL: "test-model", NEXUS_AI_ANTHROPIC_API_KEY: "test" }, fetchImpl: async (_url, options) => { sent = JSON.parse(options.body); return Response.json({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "…" }, { type: "text", text: "تم" }] }); } });
    assert.equal(await providers.anthropic.generate("x"), "تم"); assert.ok(sent.max_tokens >= 8192);
});
