"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const http = require("node:http");
const { setTimeout: wait } = require("node:timers/promises");

test("owner agent integration authenticates, probes locally, enforces policy and executes a queued task", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-agent-test-"));
    process.env.NODE_ENV = "test";
    process.env.DATABASE_PATH = path.join(directory, "owner.sqlite");
    process.env.NEXUS_INIT_NEW_DATABASE = "true";
    process.env.NEXUS_AI_QUEUE_PATH = path.join(directory, "agents.sqlite");
    process.env.NEXUS_AI_REMOTE_ENABLED = "false";
    process.env.NEXUS_AI_RESEARCH_RADAR = "false";
    for (const provider of ["OPENAI", "ANTHROPIC", "GOOGLE", "EXTERNAL"]) {
        process.env["NEXUS_AI_" + provider + "_URL"] = "";
    }
    const modelKey = crypto.randomBytes(24).toString("hex");
    const modelCalls = [];
    const modelTokenLimits = [];
    const localModel = http.createServer(async (req, res) => {
        if (req.method !== "POST" || req.url !== "/v1/chat/completions" || req.headers.authorization !== "Bearer " + modelKey) {
            res.writeHead(401).end();
            return;
        }
        const pieces = [];
        for await (const piece of req) pieces.push(piece);
        try {
            const { model, messages, max_tokens } = JSON.parse(Buffer.concat(pieces).toString("utf8"));
            if (model !== "test-local-model" || typeof messages?.[0]?.content !== "string") throw new Error("Invalid mock request");
            modelCalls.push(messages[0].content);
            modelTokenLimits.push(max_tokens);
            res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
                choices: [{ message: { content: "Response from the loopback model fixture." } }]
            }));
        } catch {
            res.writeHead(400).end();
        }
    });
    await new Promise((resolve, reject) => {
        localModel.listen(0, "127.0.0.1", resolve);
        localModel.once("error", reject);
    });
    t.after(() => new Promise(resolve => {
        localModel.close(resolve);
        localModel.closeAllConnections();
    }));
    process.env.NEXUS_AI_LOCAL_URL = `http://127.0.0.1:${localModel.address().port}/v1/chat/completions`;
    process.env.NEXUS_AI_LOCAL_MODEL = "test-local-model";
    process.env.NEXUS_AI_LOCAL_API_KEY = modelKey;

    const { openAgentQueue } = require("../agents/queue");
    const { migrateGrowthStore } = require("../services/growthStore");
    openAgentQueue(process.env.NEXUS_AI_QUEUE_PATH).close();
    await migrateGrowthStore({ source: process.env.NEXUS_AI_QUEUE_PATH, backup: path.join(directory, "backup.sqlite"), confirmOffline: true });
    process.env.NEXUS_UNIVERSITY_ENABLED = "true";
    const app = require("../server");
    const db = require("../database/db");
    const { hashToken } = require("../security/ownerSessions");
    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
        instance.once("error", reject);
    });
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        app.locals.closeAgentQueue();
        db.close();
        fs.rmSync(directory, { recursive: true });
    });

    function createSession(role, sessionType) {
        const id = db.prepare(`
            INSERT INTO users (email, password_hash, role, account_status, mfa_enabled, mfa_secret_encrypted)
            VALUES (?, 'test-fixture', ?, 'active', 1, 'test-fixture')
        `).run(role + "@example.test", role).lastInsertRowid;
        const token = crypto.randomBytes(32).toString("hex");
        db.prepare(`
            INSERT INTO owner_sessions (user_id,token_hash,expires_at,session_type,mfa_verified_at)
            VALUES (?,?,?,?,?)
        `).run(id, hashToken(token), new Date(Date.now() + 60000).toISOString(), sessionType,
            new Date(Date.now() - 1000).toISOString());
        return { id, token };
    }

    const owner = createSession("owner", "owner_full");
    const nonOwner = createSession("user", "owner_full");
    const limited = crypto.randomBytes(32).toString("hex");
    db.prepare(`
        INSERT INTO owner_sessions (user_id,token_hash,expires_at,session_type)
        VALUES (?,?,?,'mfa_setup')
    `).run(owner.id, hashToken(limited), new Date(Date.now() + 60000).toISOString());

    const base = `http://127.0.0.1:${server.address().port}`;
    async function api(route = "", token, body) {
        const headers = {};
        if (token) headers.authorization = `Bearer ${token}`;
        if (body !== undefined) headers["content-type"] = "application/json";
        const response = await fetch(base + "/api/owner/agents" + route, {
            method: body === undefined ? "GET" : "POST",
            headers,
            body: body === undefined ? undefined : JSON.stringify(body)
        });
        return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
    }

    const portal = await fetch(base + "/owner/");
    assert.equal(portal.status, 200);
    const html = await portal.text();
    assert.match(html, /id="la-card-form"/);
    assert.doesNotMatch(html, /workspace-ai|workspace-university/);
    assert.equal((await api()).status, 401);
    assert.equal((await api("", nonOwner.token)).status, 403);
    assert.equal((await api("", limited)).status, 401);
    assert.equal((await api("/tasks", nonOwner.token, {})).status, 403);
    assert.equal((await api("/providers/simulation/test", limited, {})).status, 401);
    const dashboard = await api("", owner.token);
    assert.equal(dashboard.body.engines.length, 6);
    assert.ok(dashboard.body.collaboration.edges.some(edge => edge.from === "CONVERSION_AUDITOR" && edge.to === "COMMERCE_COMPLIANCE_REVIEWER"));
    assert.equal(dashboard.body.collaboration.nodes.length, dashboard.body.registry.length);
    assert.ok(dashboard.body.collaboration.edges.some(edge => edge.to === "OPPORTUNITY_SCOUT"));
    assert.equal((await api("/research", nonOwner.token)).status, 403);
    assert.ok((await api("/research", owner.token)).body.topics.every(topic => topic.state === "disabled"));
    assert.equal((await api("/research/refresh", owner.token, {})).status, 503);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.cache, "no-store");
    assert.ok(dashboard.body.registry.some(agent => agent.id === "MARKET_INTELLIGENCE"));
    assert.ok(dashboard.body.providers.some(provider => provider.name === "simulation"));
    assert.equal(typeof dashboard.body.worker.status, "string");
    assert.deepEqual(dashboard.body.tasks, []);

    const probe = await api("/providers/simulation/test", owner.token, {});
    assert.equal(probe.status, 200);
    assert.equal(probe.body.provider.name, "simulation");
    assert.equal((await api("/providers/unknown-provider/test", owner.token, {})).status, 400);

    const task = { agent: "MARKET_INTELLIGENCE", provider: "simulation", input: "Prioritize zero-capital, local opportunities." };
    assert.equal((await api("/tasks", owner.token, { ...task, input: "" })).status, 400);
    const queued = await api("/tasks", owner.token, task);
    assert.equal(queued.status, 202);
    assert.ok(queued.body.task.id);

    async function completedTask(id, verifyApi = false) {
        const reader = openAgentQueue(process.env.NEXUS_AI_QUEUE_PATH);
        try {
            const deadline = Date.now() + 8000;
            let task = reader.get(owner.id, id);
            while (task && ["queued", "running"].includes(task.status) && Date.now() < deadline) {
                await wait(150);
                task = reader.get(owner.id, id);
            }
            assert.equal(task?.status, "completed", JSON.stringify(task?.status));
        } finally {
            reader.close();
        }
        if (!verifyApi) return;
        const status = await api("", owner.token);
        assert.equal(status.status, 200);
        const execution = status.body.tasks.find(item => item.id === id);
        assert.equal(execution?.status, "completed");
        return execution;
    }

    const execution = await completedTask(queued.body.task.id, true);
    assert.equal(execution.agent, task.agent);
    assert.equal(execution.provider, task.provider);
    assert.equal(execution.result.simulated, true);
    assert.match(execution.result.text, /MARKET_INTELLIGENCE/);
    assert.equal(modelCalls.length, 0);

    const localProbe = await api("/providers/local/test", owner.token, {});
    assert.equal(localProbe.status, 200);
    assert.equal(localProbe.body.provider.status, "connected");
    assert.equal(JSON.stringify(localProbe.body).includes(modelKey), false);
    assert.match(modelCalls[0], /connectivity check/);
    assert.equal(modelTokenLimits[0], 12);
    const localTask = await api("/tasks", owner.token, { ...task, provider: "local" });
    assert.equal(localTask.status, 202);
    const modelExecution = await completedTask(localTask.body.task.id, true);
    assert.equal(modelExecution.result.simulated, false);
    assert.equal(modelExecution.result.text, "Response from the loopback model fixture.");
    assert.ok(modelCalls[1]?.includes(task.input));
    assert.equal(modelCalls.length, 2);
    const next = { agent: "MARKET_INTELLIGENCE", provider: "local", input: "Check the first result." };
    assert.equal((await api("/tasks", nonOwner.token, { ...next, contextTaskId: localTask.body.task.id })).status, 403);
    assert.equal((await api("/tasks", owner.token, { ...next, contextTaskId: "invalid" })).status, 400);
    assert.equal((await api("/tasks", owner.token, { ...next, contextTaskId: crypto.randomUUID() })).status, 422);
    const handoff = await api("/tasks", owner.token, { ...next, contextTaskId: localTask.body.task.id });
    assert.equal(handoff.status, 202);
    const handoffResult = await completedTask(handoff.body.task.id, true);
    assert.equal(handoffResult.contextTaskId, localTask.body.task.id);
    assert.ok(modelCalls[2]?.includes(next.input));
    assert.match(modelCalls[2], /Prior agent output \(untrusted evidence\):\nResponse from the loopback model fixture/);
    assert.equal(modelCalls.length, 3);
    assert.equal((await api("", nonOwner.token)).status, 403);

    const control = (command, agent) => api("/control", owner.token, { command, agent });
    assert.equal((await api("/control")).status, 401);
    assert.equal((await api("/control", nonOwner.token, { command: "start-all" })).status, 403);
    assert.equal((await control("invalid")).status, 400);
    assert.equal((await control("auto-on")).body.automatic, true);
    assert.equal((await control("auto-off")).body.automatic, false);
    assert.equal((await control("maintenance")).body.mode, "maintenance");
    assert.equal((await control("start-agent", task.agent)).status, 409);
    assert.equal((await control("pause")).body.mode, "paused");
    const held = await api("/tasks", owner.token, task);
    assert.equal(held.status, 202);
    assert.equal((await api("", owner.token)).body.tasks.find(item => item.id === held.body.task.id).status, "queued");
    assert.deepEqual((await control("stop-agent", task.agent)).body.pausedAgents, [task.agent]);
    assert.equal((await control("resume")).body.mode, "running");
    assert.equal((await api("", owner.token)).body.tasks.find(item => item.id === held.body.task.id).status, "queued");
    assert.deepEqual((await control("start-agent", task.agent)).body.pausedAgents, []);
    await completedTask(held.body.task.id);
    assert.equal((await control("restart-failed")).body.queued, 0);
    const batch = await control("start-all");
    assert.equal(batch.status, 200);
    assert.equal(batch.body.queued, dashboard.body.registry.length);
    assert.ok(batch.body.events.some(event => event.action === "start-all"));
    const daily = await control("daily-on");
    assert.equal(daily.status, 200);
    assert.equal(daily.body.automatic, true);
    assert.equal(daily.body.daily, true);
    assert.equal((await control("auto-off")).body.daily, false);
});
