"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

test("SMS login authenticates the password and phone, rejects replay and protects existing TOTP", async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-sms-login-"));
    Object.assign(process.env, {
        NODE_ENV: "test", DATABASE_PATH: path.join(dir, "isolated.sqlite"), NEXUS_INIT_NEW_DATABASE: "true",
        MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
        NEXUS_OWNER_SMS_AUTH: "true", NEXUS_TWILIO_ACCOUNT_SID: "AC" + "1".repeat(32),
        NEXUS_TWILIO_AUTH_TOKEN: "fixture-provider-secret", NEXUS_OWNER_SMS_TO: "+15550100010",
        NEXUS_TWILIO_SMS_FROM: "+15550100020", NEXUS_AI_QUEUE_PATH: "",
        NEXUS_REVENUE_TRACKING_PATH: "", NEXUS_REVENUE_INPUT_DIR: ""
    });
    const delivered = [];
    const realFetch = global.fetch;
    global.fetch = async (url, options) => {
        if (url === "https://api.taqnyat.sa/v1/messages") {
            assert.equal(options.headers.Authorization, "Bearer fixture-taqnyat-secret");
            assert.equal(options.redirect, "error");
            const body = JSON.parse(options.body);
            assert.equal(body.sender, "NexusPay");
            assert.deepEqual(body.recipients, ["966501234567"]);
            delivered.push(body);
            return Response.json({ statusCode: 201, accepted: "[966501234567,]", rejected: "[]" }, { status: 201 });
        }
        assert.equal(url, "https://api.twilio.com/2010-04-01/Accounts/" + process.env.NEXUS_TWILIO_ACCOUNT_SID + "/Messages.json");
        assert.equal(options.redirect, "error");
        assert.equal(options.headers.Authorization, "Basic " + Buffer.from(process.env.NEXUS_TWILIO_ACCOUNT_SID + ":fixture-provider-secret").toString("base64"));
        delivered.push(Object.fromEntries(options.body));
        return Response.json({ sid: "mock-message" }, { status: 201 });
    };
    const app = require("../server");
    const db = require("../database/db");
    const { hashPassword } = require("../security/password");
    const password = crypto.randomBytes(20).toString("hex");
    db.prepare("INSERT INTO users (email, password_hash, role, account_status) VALUES (?, ?, 'owner', 'active')")
        .run("owner@example.test", await hashPassword(password));
    const server = await new Promise(resolve => {
        const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    t.after(async () => {
        global.fetch = realFetch;
        await new Promise(resolve => server.close(resolve));
        app.locals.closeRevenue();
        app.locals.closeAgentQueue();
        db.close();
        fs.rmSync(dir, { recursive: true });
    });
    const origin = "http://127.0.0.1:" + server.address().port + "/api/owner/";
    function post(route, data) {
        return realFetch(origin + route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    }
    const login = { username: "naifalsrwanii-dot", password, method: "sms", phone: "+15550100010" };
    assert.equal((await post("login", { ...login, password: "incorrect" })).status, 401);
    assert.equal((await post("login", { ...login, phone: undefined })).status, 400);
    assert.equal((await post("login", { ...login, phone: "555-010-0010" })).status, 400);
    assert.equal((await post("login", { ...login, phone: 15550100010 })).status, 400);
    assert.equal((await post("login", { ...login, phone: "+15550100011" })).status, 403);
    assert.equal(delivered.length, 0);
    assert.equal(db.prepare("SELECT count(*) AS count FROM owner_login_challenges").get().count, 0);

    const countriesResponse = await realFetch(origin + "phone-countries");
    assert.equal(countriesResponse.status, 200);
    const { countries, smsAvailable } = await countriesResponse.json();
    assert.equal(smsAvailable, true);
    const { normalizeSmsPhone } = require("../security/ownerSmsAuth");
    assert.equal(normalizeSmsPhone("٠٥٠١٢٣٤٥٦٧", "SA"), "+966501234567");
    assert.equal(normalizeSmsPhone("+966 50 123 4567"), "+966501234567");
    assert.equal(normalizeSmsPhone("0501234567"), null);
    assert.ok(countries.length > 200);
    assert.equal(countries.find(country => country.code === "SA").callingCode, "+966");
    assert.equal(countries.find(country => country.code === "EG").callingCode, "+20");
    assert.equal(countries.find(country => country.code === "CA").callingCode, "+1");
    const { worldBank } = require("../services/worldBankConfig");
    for (const { alpha2 } of Object.values(worldBank.countries)) {
        assert.ok(countries.some(country => country.code === alpha2));
    }
    assert.equal((await post("login", { ...login, method: "totp" })).status, 409);
    const start = await post("login", { ...login, phone: "(٥٥٥) ٠١٠-٠٠١٠", phoneCountry: "US" });
    assert.equal(start.status, 202);
    assert.equal(start.headers.get("cache-control"), "no-store");
    const { challenge, token } = await start.json();
    assert.equal(token, undefined);
    assert.equal(delivered[0].To, "+15550100010");
    const code = /\b\d{6}\b/.exec(delivered[0].Body)[0];
    assert.equal((await post("login", login)).status, 429);
    const id = challenge.split(".")[0];
    assert.equal((await post("login/sms/verify", { challenge: id + "." + "a".repeat(64), code })).status, 401);
    assert.equal(db.prepare("SELECT attempts FROM owner_login_challenges WHERE id=?").get(id).attempts, 0);
    const wrong = code === "000000" ? "000001" : "000000";
    assert.equal((await post("login/sms/verify", { challenge, code: wrong })).status, 401);
    const verified = await post("login/sms/verify", { challenge, code });
    assert.equal(verified.status, 200);
    const { token: verifiedToken } = await verified.json();
    const headers = { Authorization: "Bearer " + verifiedToken };
    assert.equal((await realFetch(origin + "dashboard", { headers })).status, 200);
    process.env.NEXUS_OWNER_SMS_TO = "+15550100011";
    assert.equal((await realFetch(origin + "dashboard", { headers })).status, 401);
    process.env.NEXUS_OWNER_SMS_TO = login.phone;
    assert.equal((await post("login/sms/verify", { challenge, code })).status, 401);

    db.prepare("UPDATE owner_login_challenges SET created_at = ?").run(new Date(Date.now() - 61_000).toISOString());
    const next = await post("login", login);
    assert.equal(next.status, 202);
    const nextChallenge = (await next.json()).challenge;
    db.prepare("UPDATE owner_login_challenges SET expires_at = ? WHERE id = ?")
        .run(new Date(Date.now() - 1000).toISOString(), nextChallenge.split(".")[0]);
    const expiredCode = /\b\d{6}\b/.exec(delivered[1].Body)[0];
    assert.equal((await post("login/sms/verify", { challenge: nextChallenge, code: expiredCode })).status, 401);

    process.env.NEXUS_OWNER_SMS_AUTH = "false";
    assert.equal((await realFetch(origin + "dashboard", { headers })).status, 401);
    const unconfigured = await post("login", login);
    assert.equal(unconfigured.status, 503);
    assert.equal(delivered.length, 2);
    Object.assign(process.env, {
        NEXUS_OWNER_SMS_AUTH: "true", NEXUS_OWNER_SMS_PROVIDER: "taqnyat",
        NEXUS_TAQNYAT_TOKEN: "fixture-taqnyat-secret", NEXUS_TAQNYAT_SENDER: "NexusPay",
        NEXUS_OWNER_SMS_TO: "+966501234567"
    });
    db.prepare("UPDATE owner_login_challenges SET created_at = ?").run(new Date(Date.now() - 61_000).toISOString());
    const saudi = await post("login", { ...login, phone: "0501234567", phoneCountry: "SA" });
    assert.equal(saudi.status, 202);
    const saudiChallenge = (await saudi.json()).challenge;
    const saudiCode = /\b\d{6}\b/.exec(delivered[2].body)[0];
    assert.equal((await post("login/sms/verify", { challenge: saudiChallenge, code: saudiCode })).status, 200);
    // Codes that ended in a sign-in do not lock the owner out; ten unused ones do, and so do forty in all.
    const owner = db.prepare("SELECT id FROM users WHERE role='owner'").get().id, hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const fill = (n, used) => { db.prepare("DELETE FROM owner_login_challenges").run();
        for (let i = 0; i < n; i++) db.prepare("INSERT INTO owner_login_challenges (user_id, token_hash, created_at, expires_at, consumed_at) VALUES (?,?,?,?,?)")
            .run(owner, crypto.randomBytes(32).toString("hex") + "." + crypto.randomBytes(32).toString("hex"), hourAgo, hourAgo, used ? hourAgo : null); };
    const saudiLogin = { ...login, phone: "0501234567", phoneCountry: "SA" };
    fill(10, false); assert.equal((await post("login", saudiLogin)).status, 429);
    fill(40, true); assert.equal((await post("login", saudiLogin)).status, 429);
    fill(20, true); assert.equal((await post("login", saudiLogin)).status, 202);
    delivered.pop();
    db.prepare("UPDATE users SET mfa_enabled=1 WHERE role='owner'").run();
    assert.equal((await post("login", login)).status, 409);
    assert.equal(delivered.length, 3);
});
