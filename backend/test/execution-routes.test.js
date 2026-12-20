"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

test("the order queue is private, needs approval, and the signed EA executes and reports back", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-execution-test-"));
    const secret = crypto.randomBytes(32).toString("hex");
    process.env.NODE_ENV = "test";
    process.env.DATABASE_PATH = path.join(directory, "isolated.sqlite");
    process.env.NEXUS_INIT_NEW_DATABASE = "true";
    process.env.NEXUS_EXECUTION_LEDGER_PATH = path.join(directory, "execution.sqlite");
    process.env.NEXUS_EXECUTION_EA_SECRET = secret;
    process.env.NEXUS_EXECUTION_MAX_LOTS = "0.05";
    process.env.NEXUS_REVENUE_TRACKING_PATH = path.join(directory, "tracking.sqlite");
    process.env.NEXUS_REVENUE_INPUT_DIR = directory;
    process.env.NEXUS_REVENUE_WORLD_BANK_COUNTRIES = "";
    process.env.NEXUS_OWNER_WALLET_REGISTRY = path.join(directory, "wallets.json");
    fs.writeFileSync(process.env.NEXUS_OWNER_WALLET_REGISTRY, "[]");
    const db = require("../database/db");
    const app = require("../server");
    const { hashToken } = require("../security/ownerSessions");
    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
        instance.once("error", reject);
    });
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        app.locals.closeRevenue();
        app.locals.closeTrading();
        app.locals.closeExecution();
        db.close();
        fs.rmSync(directory, { recursive: true });
    });

    const expiresAt = new Date(Date.now() + 60000).toISOString();
    const verifiedAt = new Date(Date.now() - 1000).toISOString();
    function user(email, role) {
        const id = db.prepare(`INSERT INTO users (email, password_hash, role, account_status, mfa_enabled, mfa_secret_encrypted)
            VALUES (?, 'test-fixture', ?, 'active', 1, 'test-fixture')`).run(email, role).lastInsertRowid;
        const token = crypto.randomBytes(32).toString("hex");
        db.prepare(`INSERT INTO owner_sessions (user_id, token_hash, expires_at, session_type, mfa_verified_at)
            VALUES (?, ?, ?, 'owner_full', ?)`).run(id, hashToken(token), expiresAt, verifiedAt);
        return token;
    }
    const owner = user("owner@example.test", "owner");
    const other = user("other@example.test", "user");
    const base = `http://127.0.0.1:${server.address().port}`;
    const ownerCall = (route, token, body) => fetch(`${base}/api/owner/execution${route}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const eaCall = (method, route, { body = "", mode = "demo", key = secret, timestamp = String(Math.floor(Date.now() / 1000)), nonce = crypto.randomBytes(12).toString("hex") } = {}) => {
        const requestPath = "/api/execution/ea" + route;
        const signature = crypto.createHmac("sha256", key)
            .update([timestamp, nonce, method, requestPath, crypto.createHash("sha256").update(body).digest("hex")].join("\n")).digest("hex");
        return fetch(base + requestPath, {
            method, body: method === "POST" ? body : undefined,
            headers: { "x-nexus-timestamp": timestamp, "x-nexus-nonce": nonce, "x-nexus-signature": signature, "x-nexus-account-mode": mode, "content-type": "text/plain" }
        });
    };

    // Owner routes are private.
    assert.equal((await ownerCall("/status")).status, 401);
    assert.equal((await ownerCall("/status", other)).status, 403);
    const status = await (await ownerCall("/status", owner)).json();
    assert.deepEqual({ enabled: status.enabled, halted: status.halted, mode: status.mode, ea: status.eaConfigured }, { enabled: true, halted: true, mode: "demo", ea: true });

    // A clear uptrend becomes a protected proposal; a flat market proposes nothing.
    const candles = Array.from({ length: 80 }, (_, index) => ({ high: 101 + index, low: 99 + index, close: 100 + index }));
    const flat = Array.from({ length: 80 }, () => ({ high: 100, low: 100, close: 100 }));
    const noView = await ownerCall("/propose", owner, { symbol: "FLAT", candles: flat });
    assert.equal(noView.status, 200);
    assert.equal((await noView.json()).reason, "no_clear_consensus");
    assert.equal((await ownerCall("/propose", owner, { symbol: "UP", candles, volume: 0.5 })).status, 400);
    assert.equal((await ownerCall("/propose", owner, { symbol: "UP", candles, volume: "0.01" })).status, 400);
    const proposed = await ownerCall("/propose", owner, { symbol: "UP", candles, volume: 0.02 });
    assert.equal(proposed.status, 201);
    const { order } = await proposed.json();
    assert.deepEqual({ side: order.side, status: order.status, volume: order.volume }, { side: "buy", status: "pending_approval", volume: 0.02 });
    assert.ok(order.stop_loss < order.reference_price);
    assert.equal((await ownerCall("/propose", owner, { symbol: "UP", candles })).status, 409);

    // Halted: it cannot be approved. Nothing reaches the EA.
    const halted = await ownerCall(`/orders/${order.id}/approve`, owner, {});
    assert.equal(halted.status, 409);
    assert.match((await halted.json()).message, /halted/);
    assert.equal((await ownerCall(`/orders/${order.id}/approve`, other, {})).status, 403);
    assert.equal((await ownerCall("/halt", owner, { halted: "no" })).status, 400);
    assert.deepEqual(await (await ownerCall("/halt", owner, { halted: false })).json(), { halted: false });
    assert.equal((await (await eaCall("GET", "/next")).text()), "NONE\n");

    // The EA must be signed, fresh and on the right account type.
    const unsigned = await fetch(`${base}/api/execution/ea/next`);
    assert.equal(unsigned.status, 401);
    assert.equal((await eaCall("GET", "/next", { key: "x".repeat(64) })).status, 401);
    assert.equal((await eaCall("GET", "/next", { timestamp: String(Math.floor(Date.now() / 1000) - 600) })).status, 401);
    const replayNonce = crypto.randomBytes(12).toString("hex");
    assert.equal((await eaCall("GET", "/next", { nonce: replayNonce })).status, 200);
    assert.equal((await eaCall("GET", "/next", { nonce: replayNonce })).status, 401);
    const wrongMode = await eaCall("GET", "/next", { mode: "live" });
    assert.equal(wrongMode.status, 403);
    assert.match(await wrongMode.text(), /does not match/);

    // Approve, then the EA receives the order exactly once.
    const approved = await ownerCall(`/orders/${order.id}/approve`, owner, {});
    assert.equal(approved.status, 200);
    const next = await eaCall("GET", "/next");
    assert.equal(next.status, 200);
    const lines = (await next.text()).trim().split("\n");
    assert.deepEqual(lines.slice(0, 5), ["ORDER", "id=" + order.id, "side=buy", "symbol=UP", "volume=0.02"]);
    assert.ok(lines[5].startsWith("sl=") && lines[6].startsWith("tp="));
    assert.equal(await (await eaCall("GET", "/next")).text(), "NONE\n");

    // Reports: strict format, idempotent, and unknown fields are refused.
    assert.equal((await eaCall("POST", "/report", { body: `id=${order.id}\noutcome=filled\nprice=179.5\nticket=555\nextra=1` })).status, 400);
    assert.equal(await (await eaCall("POST", "/report", { body: `id=${order.id}\noutcome=filled\nprice=179.5\nticket=555\n` })).text(), "OK\n");
    assert.equal(await (await eaCall("POST", "/report", { body: `id=${order.id}\noutcome=filled\nprice=179.5\nticket=555\n` })).text(), "OK duplicate\n");
    assert.equal(await (await eaCall("POST", "/closed", { body: `id=${order.id}\nprofit=-12.5\n` })).text(), "OK\n");

    // The realised loss exceeded the default daily limit of 10, so execution halted itself.
    const after = await (await ownerCall("/status", owner)).json();
    assert.deepEqual({ halted: after.halted, reached: after.dailyLossLimitReached, pnl: after.dailyRealizedPnl, filled: after.counts.filled },
        { halted: true, reached: true, pnl: -12.5, filled: 1 });
    const orders = await (await ownerCall("/orders", owner)).json();
    assert.equal(orders.orders[0].ticket, "555");
    const audit = (await (await ownerCall("/audit", owner)).json()).audit.map(entry => entry.action);
    for (const action of ["proposed", "approved", "dispatched", "filled", "closed", "loss_limit_halt"]) assert.ok(audit.includes(action), action);

    // Regular EA polling is not throttled by the shared 100-request limiter.
    for (let index = 0; index < 105; index++) assert.equal((await eaCall("GET", "/next")).status, 200, "poll " + index);
});

test("without a configured ledger the queue reports itself unavailable instead of failing", async t => {
    const express = require("express");
    const { createOwnerExecutionRouter } = require("../routes/ownerExecution");
    const { createEaRouter } = require("../routes/executionEa");
    const app = express();
    app.use("/ea", createEaRouter(undefined));
    const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const response = await fetch(`http://127.0.0.1:${server.address().port}/ea/next`);
    assert.equal(response.status, 503);
    assert.equal(typeof createOwnerExecutionRouter, "function");
});
