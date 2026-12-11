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
        NEXUS_AI_QUEUE_PATH: "", NEXUS_REVENUE_INPUT_DIR: "", NEXUS_REVENUE_WORLD_BANK_COUNTRIES: ""
    });
    const emails = [];
    const directFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        assert.equal(url, "https://api.resend.com/emails");
        const data = JSON.parse(options.body);
        emails.push({ email: data.to[0], code: data.text.match(/[a-f0-9]{64}$/)[0] });
        return Response.json({ id: "fixture" });
    };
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
    assert.equal(ownerDB.prepare("SELECT count(*) n FROM users").get().n, 0);
});
