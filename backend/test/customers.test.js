"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { randomBytes } = require("node:crypto");

test("customer accounts verify email, isolate customer and owner data, recover credentials and enable MFA", async t => {
    const directory = fs.mkdtempSync(path.join(tmpdir(), "nexus-customers-"));
    Object.assign(process.env, {
        NODE_ENV: "test", DATABASE_PATH: path.join(directory, "owner.sqlite"), NEXUS_INIT_NEW_DATABASE: "true",
        MFA_ENCRYPTION_KEY: randomBytes(32).toString("hex"), NEXUS_CUSTOMER_DB_PATH: path.join(directory, "customer.sqlite"),
        NEXUS_CUSTOMER_RESEND_KEY: "synthetic-resend-key", NEXUS_CUSTOMER_EMAIL_FROM: "staging@example.test",
        NEXUS_CUSTOMER_MFA_KEY: randomBytes(32).toString("hex"),
        NEXUS_ENTERPRISE_LOCAL_ANALYSIS: "true", NEXUS_AI_LOCAL_URL: "http://127.0.0.1:8099/v1/chat/completions",
        NEXUS_AI_LOCAL_MODEL: "enterprise-fixture", NEXUS_AI_LOCAL_API_KEY: "enterprise-fixture-key",
        NEXUS_AI_QUEUE_PATH: "", NEXUS_REVENUE_INPUT_DIR: "", NEXUS_REVENUE_WORLD_BANK_COUNTRIES: ""
    });
    const emails = [];
    const directFetch = globalThis.fetch;
    let localCalls = 0;
    globalThis.fetch = async (url, options) => {
        if (url === "http://127.0.0.1:8099/v1/chat/completions") {
            assert.equal(options.headers.Authorization, "Bearer enterprise-fixture-key");
            assert.match(options.body, /Map reporting delays/);
            localCalls++;
            return Response.json({ choices: [{ message: { content: "Test draft for reporting delays." } }] });
        }
        assert.equal(url, "https://api.resend.com/emails");
        const data = JSON.parse(options.body);
        emails.push({ email: data.to[0], code: data.text.match(/[a-f0-9]{64}$/)[0] });
        return Response.json({ id: "fixture" });
    };
    const { openCustomerStore: initializeCustomer } = require("../services/customerStore");
    const { migrateEnterprise } = require("../services/enterpriseMigration");
    const source = process.env.NEXUS_CUSTOMER_DB_PATH;
    const backup = path.join(directory, "customer-backup.sqlite");
    const fixture = initializeCustomer(source);
    fixture.prepare("INSERT INTO customers(email,password_hash,name,language) VALUES ('legacy@example.test','fixture','Legacy','en')").run();
    fixture.close();
    assert.equal(await migrateEnterprise({ source, backup, confirmOffline: true }), true);
    assert.equal(await migrateEnterprise({ source, backup, confirmOffline: true }), false);
    for (const [file, version] of [[backup, 2], [source, 3]]) {
        const checked = initializeCustomer(file);
        assert.equal(checked.pragma("user_version", { simple: true }), version);
        assert.equal(checked.pragma("quick_check", { simple: true }), "ok");
        assert.equal(checked.prepare("SELECT name FROM customers WHERE email='legacy@example.test'").get().name, "Legacy");
        checked.close();
    }
    assert.equal(await migrateEnterprise({ source, backup: path.join(directory, "network-backup.sqlite"), confirmOffline: true, universityNetwork: true }), true);
    const app = require("../server");
    const ownerDB = require("../database/db");
    const { openCustomerStore } = require("../services/customerStore");
    const { generateCode } = require("../security/mfa");
    assert.throws(() => openCustomerStore(process.env.DATABASE_PATH), /Unrecognized/);
    const server = await new Promise(resolve => { const child = app.listen(0, "127.0.0.1", () => resolve(child)); });
    t.after(async () => {
        globalThis.fetch = directFetch;
        await new Promise(resolve => server.close(resolve));
        app.locals.closeRevenue();
        app.locals.closeCustomers();
        ownerDB.close();
        fs.rmSync(directory, { recursive: true });
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    async function api(route, body, token, method = body === undefined ? "GET" : "POST") {
        const response = await directFetch(base + "/api/customer/" + route, { method,
            headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: body === undefined ? undefined : JSON.stringify(body) });
        assert.match(response.headers.get("cache-control"), /no-store/);
        return { status: response.status, body: await response.json().catch(() => null) };
    }
    const first = { email: "one@example.test", name: "First", language: "ar", password: "initial test password" };
    const second = { ...first, email: "two@example.test", name: "Second", language: "en" };
    assert.equal((await directFetch(base + "/customer/")).status, 200);
    assert.equal((await directFetch(base + "/challenge/")).status, 200);
    assert.equal((await directFetch(base + "/api/owner/challenge")).status, 401);
    assert.equal((await api("challenge")).status, 401);
    assert.equal((await api("register", first)).status, 202);
    assert.equal((await api("login", first)).status, 401);
    const verification = { password: first.password, code: emails.at(-1).code };
    assert.equal((await api("verify", verification)).status, 204);
    assert.equal((await api("verify", verification)).status, 401);
    assert.equal((await api("register", second)).status, 202);
    assert.equal((await api("verify", { password: second.password, code: emails.at(-1).code })).status, 204);
    let token = (await api("login", first)).body.token;
    const other = (await api("login", second)).body.token;
    await t.test("enterprise requires owner verification and isolates tenants", async () => {
        const founder = await api("enterprise/register", { name: "Example Co", industry: "Logistics", region: "Asia" }, token);
        assert.equal(founder.status, 201);
        assert.equal(founder.body.status, "pending");
        assert.equal((await api("enterprise", undefined, other)).body.company, null);
        assert.equal((await api("enterprise/requests", { specialty: "software", description: "Map reporting delays" }, token)).status, 403);
        const verification = base + "/api/owner/enterprise/verification";
        assert.equal((await directFetch(verification, { headers: { Authorization: "Bearer " + token } })).status, 401);
        const { hashToken } = require("../security/ownerSessions");
        const ownerId = ownerDB.prepare("INSERT INTO users(email,password_hash,role,account_status,mfa_enabled,mfa_secret_encrypted) VALUES ('owner@example.test','fixture','owner','active',1,'fixture')").run().lastInsertRowid;
        const ownerToken = randomBytes(32).toString("hex");
        ownerDB.prepare("INSERT INTO owner_sessions(user_id,token_hash,expires_at,session_type,mfa_verified_at) VALUES (?,?,?,'owner_full',?)")
            .run(ownerId, hashToken(ownerToken), new Date(Date.now()+60000).toISOString(), new Date().toISOString());
        const headers = { Authorization: "Bearer " + ownerToken, "Content-Type": "application/json" };
        assert.equal((await (await directFetch(verification, { headers })).json())[0].id, founder.body.id);
        const review = () => directFetch(verification + "/" + founder.body.id, { headers, method: "POST",
            body: JSON.stringify({ decision: "verified", reference: "fixture-register" }) });
        assert.equal((await review()).status, 200);
        assert.equal((await review()).status, 404);
        const task = await api("enterprise/requests", { specialty: "security", description: "Review permission policy" }, token);
        assert.equal(task.body.status, "approval_required");
        assert.equal(task.body.plan.humanReview, true);
        const routine = await api("enterprise/requests", { specialty: "software", description: "Map reporting delays" }, token);
        assert.equal(routine.body.status, "quality_review");
        const analysis = id => "enterprise/requests/" + id + "/analysis";
        assert.equal((await api(analysis(routine.body.id), { consent: false }, token)).status, 400);
        assert.equal((await api(analysis(task.body.id), { consent: true }, token)).status, 403);
        assert.equal((await api(analysis(routine.body.id), { consent: true }, other)).status, 404);
        assert.equal((await api(analysis(routine.body.id), { consent: true }, token)).status, 200);
        assert.equal((await api(analysis(routine.body.id), { consent: true }, token)).status, 409);
        const draft = (await api("enterprise", undefined, token)).body.requests.find(item => item.id === routine.body.id);
        assert.equal(draft.plan.analysis.draft, "Test draft for reporting delays.");
        assert.equal(localCalls, 1);
        const network = "enterprise/university";
        const opportunity = { title: "Market evidence", brief: "Summarize public evidence", skill: "Research" };
        assert.equal((await api(network + "/opportunities", opportunity, other)).status, 403);
        const published = await api(network + "/opportunities", opportunity, token);
        assert.equal(published.status, 201);
        const route = network + "/opportunities/" + published.body.id;
        assert.equal((await api(route + "/apply", {}, other)).status, 403);
        assert.equal((await api(network + "/student", { university: "Example University", major: "Business", country: "SA", skills: ["research"] }, other)).status, 204);
        assert.equal((await api(network, undefined, other)).body.opportunities[0].skillMatch, true);
        assert.equal((await api(route + "/apply", {}, other)).status, 204);
        assert.equal((await api(route + "/apply", {}, other)).status, 409);
        assert.equal((await api(network + "/opportunities", undefined, other)).status, 403);
        const candidate = (await api(network + "/opportunities", undefined, token)).body[0].applicants[0].candidate;
        assert.equal((await api(route + "/assign", { candidate }, other)).status, 404);
        assert.equal((await api(route + "/assign", { candidate }, token)).status, 204);
        assert.equal((await api(route + "/complete", { candidate }, token)).status, 409);
        assert.equal((await api(route + "/submit", { submission: "Verified public sources." }, other)).status, 204);
        assert.equal((await api(route + "/complete", { candidate }, token)).status, 204);
        assert.equal((await api(network, undefined, other)).body.completed, 1);
        assert.equal((await api("enterprise", undefined, token)).body.requests.length, 2);
        assert.deepEqual((await api("enterprise", undefined, other)).body.requests, []);
    });
    assert.equal((await api("subscription-interest")).status, 401);
    assert.equal((await api("subscription-interest", { plan: "BASIC", amount: 49 }, token)).status, 400);
    assert.equal((await api("subscription-interest", { plan: "BASIC" }, token)).status, 202);
    assert.equal((await api("subscription-interest", { plan: "BASIC" }, token)).body.checkoutAvailable, false);
    assert.equal((await api("subscription-interest", undefined, token)).body.plan, "BASIC");
    assert.equal((await api("subscription-interest", undefined, other)).body.plan, null);
    assert.equal((await api("profile", undefined, token)).body.role, "customer");
    assert.equal((await api("challenge/enroll", {}, token)).body.lesson.day, 1);
    assert.equal((await api("profile", undefined, token)).body.marketingConsent, false);
    assert.equal((await api("profile", { name: "New Name", language: "en", role: "owner" }, token, "PATCH")).body.role, "customer");
    assert.equal((await directFetch(base + "/api/owner/dashboard", { headers: { Authorization: `Bearer ${token}` } })).status, 401);
    assert.equal((await api("portfolio", {}, token)).status, 201);
    assert.equal((await api("portfolio", undefined, other)).body.portfolio, null);
    const created = await api("tickets", { subject: "My ticket", message: "Private message" }, token);
    assert.equal(created.status, 201);
    assert.equal((await api("tickets/" + created.body.id, undefined, other)).status, 404);
    assert.equal((await api(`tickets/${created.body.id}/messages`, { message: "Unexpected" }, other)).status, 404);
    assert.equal((await api(`tickets/${created.body.id}/messages`, { message: "My follow-up" }, token)).status, 204);
    assert.equal((await api("tickets/" + created.body.id, undefined, token)).body.messages[0].message, "Private message");
    assert.equal((await api("profile", { name: "New Name", language: "en", marketingConsent: true }, token, "PATCH")).body.marketingConsent, true);
    assert.equal((await api("profile", { name: "New Name", language: "en", marketingConsent: false }, token, "PATCH")).body.marketingConsent, false);
    assert.equal((await api("logout", {}, other)).status, 204);
    assert.equal((await api("profile", undefined, other)).status, 401);
    assert.equal((await api("recover", { email: first.email })).status, 202);
    const password = "replacement test password";
    const recovery = { code: emails.at(-1).code, password };
    assert.equal((await api("recover/complete", recovery)).status, 204);
    assert.equal((await api("recover/complete", recovery)).status, 401);
    assert.equal((await api("profile", undefined, token)).status, 401);
    assert.equal((await api("login", first)).status, 401);
    token = (await api("login", { email: first.email, password })).body.token;
    const setup = await api("mfa/setup", { password }, token);
    assert.equal(setup.status, 200);
    const now = Date.now();
    const priorCode = generateCode(setup.body.secret, now - 30000);
    assert.equal((await api("mfa/confirm", { code: priorCode }, token)).status, 204);
    assert.equal((await api("profile", undefined, token)).status, 401);
    assert.equal((await api("login", { email: first.email, password })).status, 401);
    const code = generateCode(setup.body.secret, now);
    assert.equal((await api("login", { email: first.email, password, code })).status, 200);
    assert.equal((await api("login", { email: first.email, password, code })).status, 401);
    assert.deepEqual(ownerDB.prepare("SELECT email FROM users").all(), [{ email: "owner@example.test" }]);
});
