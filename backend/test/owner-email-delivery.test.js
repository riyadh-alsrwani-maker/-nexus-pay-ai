"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { randomBytes } = require("node:crypto");

test("email OTP goes only to the enrolled owner and rejects an invalid or replayed code", async t => {
    const directory = mkdtempSync(join(tmpdir(), "nexus-email-otp-"));
    const ownerEmail = "owner@example.test";
    const sender = "otp@example.test";
    const apiKey = "fixture-resend-key-" + randomBytes(8).toString("hex");
    Object.assign(process.env, {
        NODE_ENV: "test", DATABASE_PATH: join(directory, "isolated.sqlite"), NEXUS_INIT_NEW_DATABASE: "true",
        MFA_ENCRYPTION_KEY: randomBytes(32).toString("hex"), NEXUS_OWNER_OTP_CHANNEL: "email",
        NEXUS_OWNER_RESEND_API_KEY: apiKey, NEXUS_OWNER_EMAIL_FROM: sender,
        NEXUS_OWNER_SMS_AUTH: "false", NEXUS_AI_QUEUE_PATH: "", NEXUS_REVENUE_TRACKING_PATH: "",
        NEXUS_REVENUE_INPUT_DIR: ""
    });

    const realFetch = global.fetch;
    const deliveries = [];
    let app;
    let db;
    let server;
    t.after(async () => {
        try {
            if (server) await new Promise(resolve => server.close(resolve));
            app?.locals.closeRevenue();
            app?.locals.closeAgentQueue();
            db?.close();
        } finally {
            global.fetch = realFetch;
            rmSync(directory, { recursive: true, force: true });
        }
    });
    global.fetch = async (url, options) => {
        assert.equal(url, "https://api.resend.com/emails");
        assert.equal(options.method, "POST");
        assert.equal(options.redirect, "error");
        assert.equal(options.headers.Authorization, "Bearer " + apiKey);
        deliveries.push(JSON.parse(options.body));
        return Response.json({ id: "mock-email-id" }, { status: 201 });
    };

    app = require("../server");
    db = require("../database/db");
    const { hashPassword } = require("../security/password");
    const password = randomBytes(20).toString("hex");
    db.prepare("INSERT INTO users (email, password_hash, role, account_status) VALUES (?, ?, 'owner', 'active')")
        .run(ownerEmail, await hashPassword(password));

    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api/owner/";
    function post(route, body) {
        return realFetch(base + route, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
    }

    const login = { username: "naifalsrwanii-dot", method: "email", password };
    assert.equal((await post("login", { ...login, password: "incorrect" })).status, 401);
    assert.equal((await post("login", { email: "other@example.test", method: "email", password })).status, 401);
    assert.equal(deliveries.length, 0);

    const started = await post("login", { ...login, recipient: "other@example.test", to: "other@example.test" });
    assert.equal(started.status, 202);
    assert.equal(started.headers.get("cache-control"), "no-store");
    const { challenge, requiresEmailCode, requiresSmsCode, token } = await started.json();
    assert.equal(requiresEmailCode, true);
    assert.equal(requiresSmsCode, false);
    assert.equal(token, undefined);
    assert.equal(deliveries.length, 1);
    assert.deepEqual(deliveries[0].to, [ownerEmail]);
    assert.equal(deliveries[0].from, sender);
    const code = /\b\d{6}\b/.exec(deliveries[0].text)?.[0];
    assert.ok(code);

    assert.equal((await post("login/sms/verify", { challenge, code })).status, 401);
    const wrongCode = code === "000000" ? "000001" : "000000";
    assert.equal((await post("login/email/verify", { challenge, code: wrongCode })).status, 401);
    const verified = await post("login/email/verify", { challenge, code });
    assert.equal(verified.status, 200);
    assert.equal(verified.headers.get("cache-control"), "no-store");
    const { token: session } = await verified.json();
    const headers = { Authorization: "Bearer " + session };
    assert.equal((await realFetch(base + "dashboard", { headers })).status, 200);
    assert.equal((await post("login/email/verify", { challenge, code })).status, 401);

    process.env.NEXUS_OWNER_RESEND_API_KEY = "";
    assert.equal((await post("login", login)).status, 503);
    assert.equal((await realFetch(base + "dashboard", { headers })).status, 401);
    assert.equal((await post("login", { ...login, method: "totp" })).status, 409);
    assert.equal(deliveries.length, 1);
});
