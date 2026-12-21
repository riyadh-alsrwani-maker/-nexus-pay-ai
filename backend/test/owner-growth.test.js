"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { randomBytes } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const { openAgentQueue } = require("../agents/queue");
const { migrateGrowthStore } = require("../services/growthStore");
const { hashToken } = require("../security/ownerSessions");
const Database = require("better-sqlite3");

test("growth uses backed-up operations storage, owner-only workflows, and one daily report", async t => {
    const directory = fs.mkdtempSync(join(tmpdir(), "nexus-growth-"));
    const source = join(directory, "queue.sqlite");
    const backup = join(directory, "queue-backup.sqlite");
    const initial = openAgentQueue(source);
    const preserved = initial.enqueue(9, { agent: "GLOBAL_RESEARCH", provider: "simulation", input: "Fixture" });
    initial.close();
    await assert.rejects(migrateGrowthStore({ source, backup }), /confirm/i);
    assert.equal((await migrateGrowthStore({ source, backup, confirmOffline: true })).applied, true);
    const prior = new Database(backup, { readonly: true });
    assert.equal(prior.pragma("integrity_check", { simple: true }), "ok");
    assert.equal(prior.prepare("SELECT id FROM agent_jobs").get().id, preserved.id);
    assert.equal(prior.prepare("SELECT 1 FROM sqlite_master WHERE name='growth_records'").get(), undefined);
    prior.close();
    Object.assign(process.env, {
        NODE_ENV: "test", DATABASE_PATH: join(directory, "owner.sqlite"), NEXUS_INIT_NEW_DATABASE: "true",
        MFA_ENCRYPTION_KEY: randomBytes(32).toString("hex"), NEXUS_AI_QUEUE_PATH: source,
        NEXUS_GROWTH_ENABLED: "true", NEXUS_UNIVERSITY_ENABLED: "true", NEXUS_REVENUE_WORLD_BANK_COUNTRIES: "", NEXUS_REVENUE_INPUT_DIR: "",
        NEXUS_CUSTOMER_DB_PATH: "", NEXUS_AI_LOCAL_URL: ""
    });
    const app = require("../server");
    const ownerDB = require("../database/db");
    const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        app.locals.closeUniversity(); app.locals.closeGrowth(); app.locals.closeAgentQueue(); app.locals.closeRevenue(); ownerDB.close();
        fs.rmSync(directory, { recursive: true });
    });
    function session(role, email) {
        const id = ownerDB.prepare(`INSERT INTO users(email,password_hash,role,account_status,mfa_enabled,mfa_secret_encrypted)
            VALUES (?,'fixture',?,'active',1,'fixture')`).run(email, role).lastInsertRowid;
        const token = randomBytes(32).toString("hex");
        ownerDB.prepare(`INSERT INTO owner_sessions(user_id,token_hash,expires_at,session_type,mfa_verified_at)
            VALUES (?,?,?,'owner_full',?)`).run(id, hashToken(token), new Date(Date.now() + 60_000).toISOString(), new Date().toISOString());
        return token;
    }
    const owner = session("owner", "owner@example.test");
    const user = session("user", "customer@example.test");
    const base = `http://127.0.0.1:${server.address().port}/api/owner/growth`;
    async function api(kind = "", body, token = owner) {
        const response = await fetch(base + (kind ? `/${kind}` : ""), { method: body ? "POST" : "GET",
            headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: body && JSON.stringify(body) });
        return { status: response.status, data: await response.json().catch(() => null) };
    }
    assert.equal((await api("", undefined, null)).status, 401);
    assert.equal((await api("", undefined, user)).status, 403);
    await t.test("university and store studio endpoints enforce ownership and reject unsafe inputs", async () => {
        const origin = new URL(base).origin;
        async function ownerApi(path, body, token = owner) {
            const response = await fetch(origin + "/api/owner/" + path, {
                method: body ? "POST" : "GET",
                headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
                body: body && JSON.stringify(body)
            });
            return { status: response.status, data: await response.json().catch(() => null) };
        }
        assert.equal((await ownerApi("university", undefined, user)).status, 403);
        assert.equal((await ownerApi("university/agents", { agent: "GLOBAL_RESEARCH", role: "student" })).status, 201);
        assert.equal((await ownerApi("university/agents", { agent: "MARKETING", role: "professor" })).status, 201);
        assert.equal((await ownerApi("university/projects", { student: "GLOBAL_RESEARCH", professor: "GLOBAL_RESEARCH", course: "evidence" })).status, 400);
        const unavailable = await ownerApi("university/projects", { student: "GLOBAL_RESEARCH", professor: "MARKETING", course: "evidence" });
        assert.equal(unavailable.status, 503);
        assert.equal(unavailable.data.status, "dispatch_unavailable");
        assert.equal((await ownerApi("university/graduate", { projectId: unavailable.data.id })).status, 409);
        assert.equal((await ownerApi("store-studio/markets", undefined, user)).status, 403);
        assert.ok((await ownerApi("store-studio/markets")).data.markets.some(market => market.code === "SA" && market.currency === "SAR"));
        assert.equal((await ownerApi("store-studio/analyze", { url: "http://localhost/products/x", market: "SA" })).status, 422);
        assert.equal((await ownerApi("store-studio/analyze", { url: "https://example.com", market: "XX" })).status, 400);
        const live = await ownerApi("store-studio/live");
        assert.equal(live.status, 200);
        assert.deepEqual(live.data.totals, []);
        assert.equal(live.data.webhookConfigured, false);
        const hook = await fetch(origin + "/api/webhooks/shopify/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        assert.equal(hook.status, 503);
    });
    const lead = { organization: "Example Cooperative", sector: "Retail", interest: "Workflow", source: "Public directory", quality: "high" };
    assert.equal((await api("leads", { ...lead, organization: "private@example.test" })).status, 400);
    assert.equal((await api("leads", lead, user)).status, 403);
    assert.equal((await api("leads", lead)).status, 201);
    assert.equal((await api("leads", { ...lead, organization: "  EXAMPLE   COOPERATIVE " })).status, 409);
    assert.equal((await api("research", { title: "Demand notes", market: "Retail", summary: "Review evidence", source: "Public briefing" })).status, 201);
    const draft = { title: "Workflow", language: "en", body: "Review a sample workflow." };
    const saved = await api("drafts", draft);
    assert.equal(saved.status, 201);
    assert.equal((await api("ai-draft", draft)).status, 503);
    const planned = await api("posts", { draftId: saved.data.id, channel: "linkedin", scheduledAt: new Date(Date.now() + 60_000).toISOString() });
    assert.equal(planned.data.status, "scheduled");
    assert.equal((await api("publish", { id: planned.data.id })).status, 404);
    const campaign = { name: "Pilot", audience: "Public organizations", goal: "Validate interest", kpi: "Clicks" };
    assert.equal((await api("campaigns", { ...campaign, budget: 25 })).status, 400);
    const accepted = await api("campaigns", campaign);
    const metric = { campaignId: accepted.data.id, channel: "website", date: new Date().toISOString().slice(0,10), impressions: 10, clicks: 2, source: "Owner observation" };
    assert.equal((await api("campaign-results", { ...metric, clicks: 11 })).status, 400);
    assert.equal((await api("campaign-results", metric)).data.clickThroughRate, 0.2);
    assert.equal((await api("campaign-results", metric)).status, 409);
    assert.equal((await api("inquiries", { question: "How can I register?", language: "en" })).data.status, "answered_locally");
    assert.equal((await api("inquiries", { question: "Discuss a custom integration." })).data.status, "human_review");
    assert.equal((await api("settings", { automatic: true, spend: true })).status, 400);
    await api("settings", { automatic: true });
    await api("settings", { automatic: true });
    let report;
    for (let index = 0; index < 8; index++) {
        report = (await api()).data;
        if (report?.research.some(item => item.status === "snapshot_only")) break;
        await wait(30);
    }
    assert.equal(report.research.filter(item => item.status === "snapshot_only").length, 1);
    assert.equal(report.analytics.totalLeads, 1);
    assert.equal(report.analytics.acquisitionCost, null);
    assert.equal(report.settings.spending, "disabled");
    assert.ok(report.events.some(event => event.action === "scheduler_snapshot_only"));
    assert.equal(ownerDB.prepare("SELECT count(*) AS n FROM journal_entries").get().n, 0);
});
