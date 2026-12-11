"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

// The application is initialized only after setting an isolated, newly created database path.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-security-test-"));
const dbPath = path.join(tempDir, "isolated.sqlite");
process.env.NODE_ENV = "test";
process.env.DATABASE_PATH = dbPath;
process.env.NEXUS_INIT_NEW_DATABASE = "true";
process.env.MFA_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.OWNER_SETUP_TOKEN = crypto.randomBytes(32).toString("hex");
const app = require("../server");
const db = require("../database/db");
const { generateCode } = require("../security/mfa");
const { hashToken } = require("../security/ownerSessions");
const { hashPassword } = require("../security/password");

test("owner authentication: setup, MFA, authorization and revocation", async t => {
    const originalNow = Date.now;
    // Keep the clock inside a TOTP step and advance it for replay tests.
    let now = Date.now() + 120000;
    Date.now = () => now;
    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
        instance.once("error", reject);
    });
    t.after(async () => {
        Date.now = originalNow;
        await new Promise(resolve => server.close(resolve));
        db.close();
        for (const suffix of ["", "-wal", "-shm", "-journal"]) {
            const file = dbPath + suffix;
            if (fs.existsSync(file)) fs.unlinkSync(file);
        }
        fs.rmdirSync(tempDir);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    async function call(route, { method = "POST", body, token, setupToken } = {}) {
        const headers = {};
        if (body !== undefined) headers["content-type"] = "application/json";
        if (token) headers.authorization = `Bearer ${token}`;
        if (setupToken) headers["x-owner-setup-token"] = setupToken;
        const response = await fetch(origin + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        return { status: response.status, body: await response.json() };
    }
    const email = "owner@example.test";
    const password = crypto.randomBytes(24).toString("hex");
    const username = "naifalsrwanii-dot";
    const credentials = { email, password };
    let setupToken, secret, fullToken, ownerId;

    await t.test("owner portal loads and secondary private routes reject anonymous requests", async () => {
        const root = await fetch(origin + "/");
        assert.equal((await root.json()).project, "NEXUS PAY AI");
        const homepage = await fetch(origin + "/", { headers: { accept: "text/html" } });
        assert.equal(homepage.status, 200);
        assert.match(homepage.headers.get("vary"), /Accept/i);
        const publicHtml = await homepage.text();
        assert.match(publicHtml, /href="\/owner\/"/);
        assert.equal((publicHtml.match(/<article class="service-row/g) ?? []).length, 9);
        assert.equal((await fetch(origin + "/site/site.js")).status, 200);
        const portal = await fetch(origin + "/owner/");
        assert.equal(portal.status, 200);
        const ownerPage = await portal.text();
        assert.match(ownerPage, /naifalsrwanii-dot/);
        const loginForm = ownerPage.match(/<form id="login"[\s\S]*?<\/form>/)[0];
        assert.doesNotMatch(loginForm, /name="phone"|SMS/);
        assert.match(ownerPage, /id="email-verification"/);
        assert.equal((loginForm.match(/<button /g) || []).length, 1);
        assert.match(loginForm, />دخول<\/button>/);
        assert.doesNotMatch(loginForm, /name="code"/);
        const script = await fetch(origin + "/owner/portal.js");
        assert.equal(script.status, 200);
        for (const name of ["wallets", "revenue"]) {
            assert.equal((await call("/api/owner/" + name, { method: "GET" })).status, 401);
        }
    });

    await t.test("native registration form reports errors without echoing credentials", async () => {
        const result = await fetch(origin + "/owner/setup", {
            method: "POST",
            body: new URLSearchParams({ email, password, setupToken: "invalid-fixture-code" })
        });
        assert.equal(result.status, 403);
        assert.equal(result.headers.get("cache-control"), "no-store");
        const html = await result.text();
        assert.match(html, /<p role="status">/);
        assert.ok(!html.includes(password) && !html.includes("invalid-fixture-code"));
    });

    await t.test("bootstrap rejects bad setup token and accepts exactly one API or form submission", async () => {
        let r = await call("/api/owner/setup", { body: credentials, setupToken: "x".repeat(64) });
        assert.equal(r.status, 403);
        const attempts = await Promise.all([
            call("/api/owner/setup", { body: credentials, setupToken: process.env.OWNER_SETUP_TOKEN }),
            fetch(origin + "/owner/setup", { method: "POST", body: new URLSearchParams({
                ...credentials, setupToken: process.env.OWNER_SETUP_TOKEN
            }) })
        ]);
        assert.deepEqual(attempts.map(attempt => attempt.status).sort(), [201, 409]);
        if (attempts[1].status === 201) {
            assert.match(await attempts[1].text(), /<a href="\/owner\/">/);
        } else {
            assert.equal(attempts[0].body.username, username);
            assert.deepEqual(attempts[0].body.roles, ["SUPER_ADMIN", "PROJECT_OWNER"]);
        }
        ownerId = db.prepare("SELECT id FROM users WHERE role = 'owner'").get().id;
        assert.deepEqual(db.prepare("SELECT user_id, details FROM audit_logs WHERE action = ? AND resource_type = ?")
            .all("owner_registered", "owner_auth"), [{ user_id: ownerId, details: null }]);
        r = await call("/api/owner/setup", { body: credentials, setupToken: process.env.OWNER_SETUP_TOKEN });
        assert.equal(r.status, 409);
    });
    await t.test("rejects wrong password, nonexistent user, and malformed session", async () => {
        assert.equal((await call("/api/owner/login", { body: { email, password: "wrong-test-password" } })).status, 401);
        assert.equal((await call("/api/owner/login", { body: { email: "other@example.test", password } })).status, 401);
        assert.equal((await call("/api/owner/dashboard", { method: "GET" })).status, 401);
        assert.equal((await call("/api/owner/dashboard", { method: "GET", token: "invalid" })).status, 401);
    });
    await t.test("password alone grants only MFA setup, never dashboard access", async () => {
        const r = await call("/api/owner/login", { body: credentials });
        assert.equal(r.status, 200); assert.equal(r.body.requiresMfaSetup, true); setupToken = r.body.token;
        assert.equal((await call("/api/owner/dashboard", { method: "GET", token: setupToken })).status, 401);
        const setup = await call("/api/owner/mfa/setup", { token: setupToken });
        assert.equal(setup.status, 200); secret = setup.body.secret; assert.equal(typeof secret, "string");
        assert.equal(new URL(setup.body.otpauthUrl).searchParams.get("secret"), secret);
        assert.match(setup.body.qrDataUrl, /^data:image\/gif;base64,/);
        const image = Buffer.from(setup.body.qrDataUrl.split(",")[1], "base64");
        assert.match(image.subarray(0, 6).toString("ascii"), /^GIF8[79]a$/);
    });
    await t.test("rejects incorrect MFA, then enrolls and revokes the setup token", async () => {
        const valid = [-30000,0,30000].map(offset => generateCode(secret, now + offset));
        const bad = ["000000", "111111", "222222", "333333"].find(code => !valid.includes(code));
        assert.equal((await call("/api/owner/mfa/verify", { token: setupToken, body: { code: bad } })).status, 401);
        const r = await call("/api/owner/mfa/verify", { token: setupToken, body: { code: generateCode(secret, now) } });
        assert.equal(r.status, 200); fullToken = r.body.token;
        assert.equal((await call("/api/owner/mfa/setup", { token: setupToken })).status >= 400, true);
        assert.equal((await call("/api/owner/dashboard", { method: "GET", token: setupToken })).status, 401);
        assert.equal((await call("/api/owner/dashboard", { method: "GET", token: fullToken })).status, 200);
    });
    await t.test("MFA is mandatory at login and accepted codes cannot be replayed", async () => {
        assert.equal((await call("/api/owner/login", { body: credentials })).status, 401);
        const firstCode = generateCode(secret, now);
        assert.equal((await call("/api/owner/login", { body: { ...credentials, code: firstCode } })).status, 401);
        do { now += 30000; } while (generateCode(secret, now) === firstCode);
        const freshCode = generateCode(secret, now);
        const r = await call("/api/owner/login", { body: { username, password, code: freshCode } });
        assert.equal(r.status, 200); assert.equal(r.body.requiresMfaSetup, false);
        assert.equal((await call("/api/owner/login", { body: { ...credentials, code: freshCode } })).status, 401);
        assert.equal((await call("/api/owner/dashboard", { method: "GET", token: r.body.token })).status, 200);
        do { now += 30000; } while (generateCode(secret, now) === freshCode);
        const racingCode = generateCode(secret, now);
        const racing = await Promise.all([1, 2].map(() => call("/api/owner/login", { body: { ...credentials, code: racingCode } })));
        assert.deepEqual(racing.map(response => response.status).sort(), [200, 401]);
    });
    await t.test("expired, malformed-expiry, revoked and non-owner sessions cannot access owner data", async () => {
        function addSession(userId, expiry, opts = {}) {
            const token = crypto.randomBytes(32).toString("hex");
            db.prepare(`INSERT INTO owner_sessions (user_id,token_hash,expires_at,session_type,mfa_verified_at,revoked_at)
                VALUES (?,?,?,?,?,?)`).run(userId, hashToken(token), expiry, opts.type || "owner_full", opts.verifiedAt ?? new Date(now - 1000).toISOString(), opts.revokedAt || null);
            return token;
        }
        const expired = addSession(ownerId, new Date(now - 1000).toISOString());
        const malformed = addSession(ownerId, "not-a-date");
        const revoked = addSession(ownerId, new Date(now + 60000).toISOString(), { revokedAt: new Date(now - 1000).toISOString() });
        const invalidVerification = addSession(ownerId, new Date(now + 60000).toISOString(), { verifiedAt: "not-a-date" });
        const userHash = await hashPassword("another-test-password");
        const other = db.prepare("INSERT INTO users(email,password_hash,role,account_status) VALUES (?,?,'user','active')").run("user@example.test", userHash).lastInsertRowid;
        const otherToken = addSession(other, new Date(now + 60000).toISOString());
        for (const token of [expired, malformed, revoked, invalidVerification]) assert.equal((await call("/api/owner/dashboard", { method: "GET", token })).status, 401);
        assert.equal((await call("/api/owner/dashboard", { method: "GET", token: otherToken })).status, 403);
        assert.equal((await call("/api/owner/login", { body: { email: "user@example.test", password: "another-test-password" } })).status, 401);
    });
    await t.test("logout revokes token and repeated use stays rejected", async () => {
        assert.equal((await call("/api/owner/logout", { token: fullToken })).status, 200);
        assert.equal((await call("/api/owner/dashboard", { method: "GET", token: fullToken })).status, 401);
        assert.equal((await call("/api/owner/logout", { token: fullToken })).status, 401);
    });
    await t.test("login outcomes are audited without credentials", () => {
        const rows = db.prepare("SELECT action, details FROM audit_logs WHERE resource_type = ?").all("owner_auth");
        for (const action of ["owner_login_rejected", "owner_login_mfa_setup", "owner_login_succeeded"]) {
            assert.ok(rows.some(row => row.action === action));
        }
        assert.ok(rows.every(row => row.details === null));
    });

    await t.test("isolated database integrity and foreign keys are valid", () => {
        assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
        assert.equal(db.pragma("foreign_key_check").length, 0);
    });
});
