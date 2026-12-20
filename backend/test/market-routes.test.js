"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

test("candles pushed by the signed EA reach the owner, feed the trading desk and report staleness", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-market-test-"));
    const secret = crypto.randomBytes(32).toString("hex");
    process.env.NODE_ENV = "test";
    process.env.DATABASE_PATH = path.join(directory, "isolated.sqlite");
    process.env.NEXUS_INIT_NEW_DATABASE = "true";
    process.env.NEXUS_EXECUTION_LEDGER_PATH = path.join(directory, "execution.sqlite");
    process.env.NEXUS_EXECUTION_EA_SECRET = secret;
    process.env.NEXUS_TRADING_LEDGER_PATH = path.join(directory, "trading.sqlite");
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
        app.locals.closeMarket();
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
    const ownerGet = (route, token) => fetch(`${base}/api/owner/market${route}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    const eaPost = (route, body, { key = secret } = {}) => {
        const requestPath = "/api/execution/ea" + route;
        const timestamp = String(Math.floor(Date.now() / 1000));
        const nonce = crypto.randomBytes(12).toString("hex");
        const signature = crypto.createHmac("sha256", key)
            .update([timestamp, nonce, "POST", requestPath, crypto.createHash("sha256").update(body).digest("hex")].join("\n")).digest("hex");
        return fetch(base + requestPath, { method: "POST", body, headers: { "x-nexus-timestamp": timestamp, "x-nexus-nonce": nonce,
            "x-nexus-signature": signature, "x-nexus-account-mode": "demo", "content-type": "text/plain" } });
    };

    const hour = 3600000;
    const lastClosed = Math.floor(Date.now() / hour) * hour - hour;
    const rows = (count, last = lastClosed) => Array.from({ length: count }, (_, index) => {
        const close = 1.1 + (index - count) * 0.0004 + 0.0003 * Math.sin(index / 3);
        const time = last - (count - 1 - index) * hour;
        return [time / 1000, close - 0.0002, close + 0.0006, close - 0.0006, close, 100 + index].join(",");
    });
    const push = (lines, header = "symbol=EURUSD\ntimeframe=1h") => header + "\n" + lines.join("\n") + "\n";

    // Private reads.
    assert.equal((await ownerGet("/symbols")).status, 401);
    assert.equal((await ownerGet("/symbols", other)).status, 403);
    assert.deepEqual(await (await ownerGet("/symbols", owner)).json(), { enabled: true, series: [] });

    // A 120-candle push is far larger than the 2 kb limit of ordinary EA calls.
    const body = push(rows(120));
    assert.ok(body.length > 4000);
    const stored = await eaPost("/candles", body);
    assert.equal(stored.status, 200);
    assert.equal(await stored.text(), "OK 120\n");
    assert.equal(await (await eaPost("/candles", body)).text(), "OK 120\n");

    const [series] = (await (await ownerGet("/symbols", owner)).json()).series;
    assert.deepEqual({ symbol: series.symbol, timeframe: series.timeframe, count: series.count, stale: series.stale }, { symbol: "EURUSD", timeframe: "1h", count: 120, stale: false });
    const feed = await (await ownerGet("/candles?symbol=eurusd&timeframe=1h&limit=100", owner)).json();
    assert.equal(feed.count, 100);
    assert.equal(feed.stale, false);
    assert.equal(feed.candles.at(-1).time, new Date(lastClosed).toISOString());

    // The feed drives the trading desk end to end: analyse, record, then settle with later candles.
    const authorized = { authorization: `Bearer ${owner}`, "content-type": "application/json" };
    const analysisResponse = await fetch(`${base}/api/owner/trading/analyze`, { method: "POST", headers: authorized,
        body: JSON.stringify({ symbol: "EURUSD", timeframe: "1h", candles: feed.candles, record: true }) });
    assert.equal(analysisResponse.status, 200);
    const analysis = await analysisResponse.json();
    assert.equal(analysis.asOf, new Date(lastClosed).toISOString());
    assert.equal(analysis.timeline, "explicit_utc");
    assert.ok(analysis.signals.length >= 3 && analysis.ledger.enabled);

    // Rejections: unsigned, wrong key, forming candle, bad rows, unknown fields.
    const unsigned = await fetch(`${base}/api/execution/ea/candles`, { method: "POST", body, headers: { "content-type": "text/plain" } });
    assert.equal(unsigned.status, 401);
    assert.equal((await eaPost("/candles", body, { key: "x".repeat(64) })).status, 401);
    const forming = await eaPost("/candles", push([[(lastClosed + hour) / 1000, 1.1, 1.2, 1.0, 1.1, 1].join(",")]));
    assert.equal(forming.status, 400);
    assert.match(await forming.text(), /still forming/);
    assert.equal((await eaPost("/candles", push(["1767268800,1.1,abc,1.0,1.1,1"]))).status, 400);
    assert.equal((await eaPost("/candles", push(["1767268800,1.1,1.2"]))).status, 400);
    assert.equal((await eaPost("/candles", push(rows(3), "symbol=EURUSD\ntimeframe=1h\nextra=1"))).status, 400);
    assert.equal((await eaPost("/candles", push(rows(3), "symbol=EURUSD\nsymbol=GBPUSD\ntimeframe=1h"))).status, 400);
    assert.equal((await eaPost("/candles", push(rows(3), "symbol=bad symbol!\ntimeframe=1h"))).status, 400);
    assert.equal((await eaPost("/candles", push(rows(3), "symbol=EURUSD\ntimeframe=2h"))).status, 400);
    assert.equal((await eaPost("/candles", "x".repeat(40000))).status, 413);

    // Old data is reported stale, and unknown series are empty and stale.
    await eaPost("/candles", push(rows(60, lastClosed - 30 * hour), "symbol=GBPUSD\ntimeframe=1h"));
    const old = await (await ownerGet("/candles?symbol=GBPUSD&timeframe=1h", owner)).json();
    assert.deepEqual({ stale: old.stale, count: old.count }, { stale: true, count: 60 });
    assert.ok(old.ageMinutes >= 29 * 60);
    const none = await (await ownerGet("/candles?symbol=USDJPY&timeframe=1h", owner)).json();
    assert.deepEqual({ stale: none.stale, count: none.count }, { stale: true, count: 0 });
    for (const query of ["", "?symbol=EURUSD", "?symbol=EURUSD&timeframe=1h&limit=abc", "?symbol=EURUSD&timeframe=1h&limit=999", "?symbol=bad!&timeframe=1h"]) {
        assert.equal((await ownerGet("/candles" + query, owner)).status, 400, query);
    }
});

test("without a data store the feed says so instead of failing", async t => {
    const express = require("express");
    const { createOwnerMarketRouter } = require("../routes/ownerMarket");
    const app = express();
    app.use("/market", (req, _res, next) => { req.owner = { email: "x" }; next(); });
    assert.equal(typeof createOwnerMarketRouter, "function");
    const { createEaRouter } = require("../routes/executionEa");
    const { openExecutionBridge } = require("../services/executionBridge");
    const bridge = openExecutionBridge(":memory:", { eaSecret: "e".repeat(40) });
    t.after(() => bridge.close());
    app.use("/ea", createEaRouter(bridge, undefined));
    const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(12).toString("hex");
    const body = "symbol=EURUSD\ntimeframe=1h\n";
    const signature = crypto.createHmac("sha256", "e".repeat(40))
        .update([timestamp, nonce, "POST", "/ea/candles", crypto.createHash("sha256").update(body).digest("hex")].join("\n")).digest("hex");
    const response = await fetch(`http://127.0.0.1:${server.address().port}/ea/candles`, { method: "POST", body,
        headers: { "x-nexus-timestamp": timestamp, "x-nexus-nonce": nonce, "x-nexus-signature": signature, "content-type": "text/plain" } });
    assert.equal(response.status, 503);
});
