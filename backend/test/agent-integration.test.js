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
        app.locals.closeUniversity();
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
    assert.match(await portal.text(), /id="agent-task"/);
    assert.equal((await api()).status, 401);
    assert.equal((await api("", nonOwner.token)).status, 403);
    assert.equal((await api("", limited)).status, 401);
    assert.equal((await api("/tasks", nonOwner.token, {})).status, 403);
    assert.equal((await api("/providers/simulation/test", limited, {})).status, 401);
    const candles = Array.from({ length: 50 }, () => ({ high: 102, low: 98, close: 100 }));
    assert.equal((await api("/control/quant", nonOwner.token, { candles })).status, 403);
    assert.equal((await api("/control/quant", owner.token, { candles: candles.slice(0, 49) })).status, 400);
    assert.equal((await api("/control/quant", owner.token, { candles: candles.map(candle => ({ ...candle, low: 101 })) })).status, 400);
    const quant = await api("/control/quant", owner.token, { candles });
    assert.equal(quant.status, 200);
    assert.equal(quant.body.samples, 50);
    assert.ok(Math.abs(quant.body.indicators.ema12 - 100) < 1e-9);
    assert.ok(Math.abs(quant.body.indicators.ema26 - 100) < 1e-9);
    assert.equal(quant.body.indicators.rsi14, 50);
    assert.equal(quant.body.indicators.atr14, 4);
    const labInput = { series: [{ symbol: "FIXTURE", candles }], horizon: 5,
        paper: { side: "buy", capital: 1000, entryPrice: 100, exitPrice: 105, stopPrice: 98, quantity: 1 } };
    assert.equal((await api("/control/market-lab", nonOwner.token, labInput)).status, 403);
    const lab = await api("/control/market-lab", owner.token, labInput);
    assert.equal(lab.status, 200);
    assert.equal(lab.body.mode, "research_only");
    assert.equal(lab.body.markets[0].scenario.windows, 45);
    assert.equal(lab.body.paper.estimatedPnlBeforeCosts, 5);
    assert.equal((await api("/control/market-lab", owner.token, { ...labInput, horizon: 11 })).status, 400);
    assert.equal(db.prepare("SELECT count(*) AS n FROM journal_entries").get().n, 0);
    const risk = await api("/control/quant", owner.token, { candles,
        scenario: { startingCapital: 1000, dailyLoss: 20, riskFraction: 0.005, dailyLossLimit: 0.02 } });
    assert.deepEqual(risk.body.simulatedRisk, { hypotheticalRiskAmount: 5, dailyLossFraction: 0.02, lossLimitReached: true });

    const dashboard = await api("", owner.token);
    assert.equal(dashboard.body.engines.length, 11);
    assert.ok(dashboard.body.collaboration.edges.some(edge => edge.from === "TRADING_CHIEF_STRATEGIST" && edge.to === "RISK_MANAGER"));
    assert.equal(dashboard.body.collaboration.nodes.length, dashboard.body.registry.length);
    assert.ok(dashboard.body.collaboration.edges.some(edge => edge.to === "AI_RESEARCH_RADAR"));
    assert.equal((await api("/research", nonOwner.token)).status, 403);
    assert.ok((await api("/research", owner.token)).body.topics.every(topic => topic.state === "disabled"));
    assert.equal((await api("/research/refresh", owner.token, {})).status, 503);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.cache, "no-store");
    assert.ok(dashboard.body.registry.some(agent => agent.id === "GLOBAL_RESEARCH"));
    assert.ok(dashboard.body.providers.some(provider => provider.name === "simulation"));
    assert.equal(typeof dashboard.body.worker.status, "string");
    assert.deepEqual(dashboard.body.tasks, []);

    const probe = await api("/providers/simulation/test", owner.token, {});
    assert.equal(probe.status, 200);
    assert.equal(probe.body.provider.name, "simulation");
    assert.equal((await api("/providers/unknown-provider/test", owner.token, {})).status, 400);
    const { allowedProviders } = dashboard.body.registry.find(agent => agent.id === "OWNER_ASSET_MANAGEMENT");
    const forbiddenProvider = dashboard.body.providers.find(provider =>
        provider.name !== "simulation" && !allowedProviders.includes(provider.name));
    assert.ok(forbiddenProvider);
    assert.equal((await api("/tasks", owner.token, {
        agent: "OWNER_ASSET_MANAGEMENT", provider: forbiddenProvider.name, input: "Restricted financial analysis"
    })).status, 403);

    const task = { agent: "GLOBAL_RESEARCH", provider: "simulation", input: "Prioritize zero-capital, local opportunities." };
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
    assert.match(execution.result.text, /GLOBAL_RESEARCH/);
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

    await t.test("university dispatches to the authenticated loopback fixture and requires independent review", async () => {
        async function university(route, body, token = owner.token) {
            const response = await fetch(`http://127.0.0.1:${server.address().port}/api/owner/university${route}`, {
                method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
                body: body && JSON.stringify(body)
            });
            return { status: response.status, data: await response.json() };
        }
        const student = "GLOBAL_RESEARCH";
        const professor = "MARKETING";
        assert.equal((await university("/agents", { agent: student, role: "student" })).status, 201);
        assert.equal((await university("/agents", { agent: professor, role: "professor" })).status, 201);
        const { courses: catalog, trainingTracks } = (await university("")).data;
        const { registry } = require("../agents/registry");
        for (const agent of registry.filter(item => item.allowedProviders.includes("local"))) {
            const track = trainingTracks["role_" + agent.id.toLowerCase()];
            assert.equal(track.executor, agent.id);
            assert.ok(track.courses.every(course => catalog[course]));
        }
        assert.ok(catalog.specialty_incubator.checkpoint);
        for (const id of ["foundations_programming", "foundations_ai", "foundations_science", "foundations_revenue"]) {
            assert.ok(catalog[id].references.length);
            assert.ok(Object.values(trainingTracks).every(track => track.courses.includes(id)));
        }
        for (const key of ["nexus_engineering", "nexus_finance", "nexus_agent_design"]) {
            assert.ok(catalog[key]?.objective && catalog[key]?.checkpoint);
        }
        assert.ok(catalog.evidence.objective && catalog.evidence.checkpoint);
        assert.match(catalog.market_indicators.title, /الذهب/);
        assert.match(catalog.paper_progression.brief, /maximum drawdown/);
        const project = await university("/projects", { student, professor, course: "evidence" });
        assert.equal(project.status, 201);
        const { id, taskId } = project.data;
        const promotions = await university("/promotions");
        assert.equal(promotions.data.ranks.length, 7);
        assert.equal(promotions.data.agents[0].rank, "AI_TRAINEE");
        const assignment = { agent: student, responsibility: "evidence_review", approved: true };
        assert.equal((await university("/promotions/assignments", assignment)).status, 403);
        const scores = Object.fromEntries(promotions.data.criteria.map(key => [key, 95]));
        const evidence = { projectId: id, scores };
        assert.equal((await university("/promotions/evidence", evidence, nonOwner.token)).status, 403);
        assert.equal((await university("/promotions/evidence", evidence)).status, 409);
        assert.equal((await university("/promotions/evidence", { ...evidence, rank: "AI_ELITE" })).status, 400);
        assert.equal((await university("/graduate", { projectId: id })).status, 409);
        assert.equal((await university("/projects/" + id + "/review", { professor: student, approved: true })).status, 403);
        await completedTask(taskId);
        assert.match(modelCalls.at(-1), /Academic sandbox exercise/);
        assert.match(modelCalls.at(-1), /Project objective, Proposed work, Verification checks, and Limitations/);
        assert.equal((await university("")).data.projects[0].execution.status, "completed");
        assert.equal((await university("/projects/" + id + "/review", { professor, approved: true })).data.status, "approved");
        const promoted = await university("/promotions/evidence", evidence);
        assert.equal(promoted.status, 201);
        assert.equal(promoted.data.rank, "AI_ASSISTANT");
        assert.equal(promoted.data.promoted, true);
        assert.equal((await university("/promotions/assignments", assignment, nonOwner.token)).status, 403);
        assert.equal((await university("/promotions/assignments", { ...assignment, approved: false })).status, 400);
        assert.equal((await university("/promotions/assignments", { ...assignment, responsibility: "team_review" })).status, 403);
        const assigned = await university("/promotions/assignments", assignment);
        assert.equal(assigned.status, 202);
        await completedTask(assigned.data.taskId);
        assert.equal((await university("/promotions/assignments", assignment)).data.taskId, assigned.data.taskId);
        const responsibilities = (await university("/promotions")).data;
        assert.equal(responsibilities.salary.enabled, false);
        assert.equal(responsibilities.assignments[0].execution.status, "completed");
        assert.equal((await university("/promotions/evidence", evidence)).status, 409);
        assert.equal((await university("/graduate", { projectId: id })).data.rank, "graduate");
        assert.equal((await university("/graduate", { projectId: id })).status, 409);
        const next = await university("/projects", { student, professor, course: "reporting" });
        await completedTask(next.data.taskId);
        assert.equal((await university("/projects/" + next.data.id + "/review", { professor, approved: true })).data.status, "approved");
        const held = await university("/promotions/evidence", {
            projectId: next.data.id, scores: { ...scores, SECURITY_COMPLIANCE: 89 }
        });
        assert.equal(held.status, 201);
        assert.equal(held.data.promoted, false);
        const reviewed = (await university("/promotions")).data;
        assert.equal(reviewed.agents.find(item => item.agent === student).rank, "AI_ASSISTANT");
        assert.equal(reviewed.history[1].fromRank, "AI_TRAINEE");
        assert.equal(reviewed.history[1].projectId, id);
        const marketProfessor = "MARKET_PAPER_RESEARCH";
        assert.equal((await university("/agents", { agent: marketProfessor, role: "professor" })).status, 201);
        const marketProject = await university("/projects", { student, professor: marketProfessor, course: "market_bot" });
        assert.equal(marketProject.status, 201);
        await completedTask(marketProject.data.taskId);
        assert.match(modelCalls.at(-1), /EMA, RSI, ATR/);
        assert.match(modelCalls.at(-1), /out-of-sample results/);
        assert.match(modelCalls.at(-1), /timestamped evidence/);
        const reviewPath = "/projects/" + marketProject.data.id + "/review";
        assert.equal((await university(reviewPath, { professor, approved: true })).status, 403);
        assert.equal((await university(reviewPath, { professor: marketProfessor, approved: true })).data.status, "approved");
        for (const [course, criterion] of [
            ["trader_case_studies", /survivorship bias/],
            ["market_structure", /publication and availability times separately/],
            ["cross_market_indicator", /chronological holdout/],
            ["historical_traders_lab", /14-period percent range/],
            ["paper_progression", /repeat evaluation on a separate period/]
        ]) {
            assert.ok(catalog[course].checkpoint);
            const study = await university("/projects", { student, professor: marketProfessor, course });
            assert.equal(study.status, 201);
            await completedTask(study.data.taskId);
            assert.match(modelCalls.at(-1), criterion);
            if (course === "paper_progression") {
                const path = "/projects/" + study.data.id + "/review";
                const review = { professor: marketProfessor, approved: true };
                const first = [{ time: "2025-01-01T00:00:00Z", equityUsd: 100 }, { time: "2025-01-02T00:00:00Z", equityUsd: 150 }];
                const second = [{ time: "2025-02-01T00:00:00Z", equityUsd: 100 }, { time: "2025-02-02T00:00:00Z", equityUsd: 90 }];
                assert.equal((await university(path, review)).status, 422);
                assert.equal((await university(path, {
                    ...review, paperEvidence: { indicatorVersion: "demo-v1", trials: [first, first] }
                })).status, 422);
                const reviewedRun = await university(path, {
                    ...review, paperEvidence: { indicatorVersion: "demo-v1", trials: [first, second] }
                });
                assert.equal(reviewedRun.status, 200);
                assert.equal(reviewedRun.data.paperReview.trials[1].maxDrawdown, 0.1);
                assert.equal((await university("")).data.projects.find(item => item.id === study.data.id).paperReview.indicatorVersion, "demo-v1");
            }
        }
        assert.ok(reviewed.history[1].createdAt);
    });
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
    await t.test("owner paper room validates orders and controls only daily research", async () => {
        const bot = "/paper-research/control";
        assert.equal((await api(bot, nonOwner.token, { command: "start" })).status, 403);
        assert.equal((await api("/paper-research", undefined)).status, 401);
        assert.equal((await api("/paper-research/news/not-a-topic", owner.token)).status, 404);
        const paper = await api("/paper-research/review", owner.token, {
            brokerReference: "PAPER-TEST", instrument: { symbol: "DEMO", contractSize: "100", lotIncrement: "0.01", priceIncrement: "0.01" },
            order: { side: "buy", lots: "0.25", entryPrice: "10", stopPrice: "9.9", exitPrice: "10.5" },
            limits: { startingCapital: "1000", maxNotional: "500", maxRiskFraction: "0.005" }
        });
        assert.equal(paper.status, 200);
        assert.equal(paper.body.execution, "none");
        assert.equal(paper.body.metrics.estimatedPnlBeforeCosts, "12.5");
        assert.equal((await api(bot, owner.token, { command: "start" })).body.queued, true);
        assert.equal((await api(bot, owner.token, { command: "start" })).body.queued, false);
        const queued = (await api("", owner.token)).body.tasks.find(item => item.agent === "MARKET_PAPER_RESEARCH");
        await completedTask(queued.id);
        assert.equal((await api(bot, owner.token, { command: "stop" })).body.enabled, false);
        assert.equal((await api("/paper-research", owner.token)).body.enabled, false);
        assert.equal(db.prepare("SELECT count(*) AS n FROM journal_entries").get().n, 0);
    });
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
