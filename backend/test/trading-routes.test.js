"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

test("the owner trading desk is private, analyses candles, records signals and settles them", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-trading-test-"));
    process.env.NODE_ENV = "test";
    process.env.DATABASE_PATH = path.join(directory, "isolated.sqlite");
    process.env.NEXUS_INIT_NEW_DATABASE = "true";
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
    const call = (route, token, body) => fetch(`http://127.0.0.1:${server.address().port}/api/owner/trading${route}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const hour = 3600000;
    const start = Date.UTC(2026, 0, 1);
    const bars = (from, count, closeAt) => Array.from({ length: count }, (_, offset) => {
        const close = closeAt(from + offset);
        return { time: new Date(start + (from + offset) * hour).toISOString(), open: close - 0.5, high: close + 1, low: close - 1, close, volume: 1000 + offset };
    });

    assert.equal((await call("/professors")).status, 401);
    assert.equal((await call("/professors", other)).status, 403);
    const directoryResponse = await call("/professors", owner);
    assert.equal(directoryResponse.status, 200);
    assert.equal(directoryResponse.headers.get("cache-control"), "no-store");
    const directoryBody = await directoryResponse.json();
    assert.equal(directoryBody.ledgerEnabled, true);
    assert.equal(directoryBody.professors.length, 5);

    // 250 timestamped candles are larger than the 20kb default limit, so this also proves the trading route's own limit.
    const history = bars(0, 250, index => 100 + index);
    const request = { symbol: "demo", timeframe: "1h", candles: history, record: true, context: { macro: { score: 0.5, note: "Supportive" } } };
    assert.ok(JSON.stringify(request).length > 20 * 1024);
    const analysed = await call("/analyze", owner, request);
    assert.equal(analysed.status, 200);
    const analysis = await analysed.json();
    assert.equal(analysis.symbol, "DEMO");
    assert.equal(analysis.mode, "research_only");
    assert.equal(analysis.consensus.stance, "bullish");
    assert.deepEqual(analysis.signals.map(signal => signal.id), ["trend", "momentum", "risk", "macro"]);
    assert.equal(analysis.ledger.enabled, true);
    assert.ok(analysis.ledger.recorded >= 2);
    assert.equal((await (await call("/analyze", owner, request)).json()).ledger.recorded, 0);

    const noLedgerRecord = await call("/analyze", owner, { ...request, record: "yes" });
    assert.equal(noLedgerRecord.status, 400);
    for (const bad of [{ ...request, symbol: "no good!" }, { ...request, extra: 1 }, { ...request, candles: history.slice(0, 10) }]) {
        const rejected = await call("/analyze", owner, bad);
        assert.equal(rejected.status, 400);
        assert.ok((await rejected.json()).message);
    }
    assert.equal((await call("/analyze", owner, { ...request, candles: bars(0, 250, () => 100).concat(bars(0, 400, () => 100)) })).status, 400);

    const settled = await call("/settle", owner, { symbol: "DEMO", timeframe: "1h", candles: bars(250, 12, index => 100 + index) });
    assert.equal(settled.status, 200);
    const outcome = await settled.json();
    assert.ok(outcome.settled >= 2);
    const card = await (await call("/scorecard", owner)).json();
    assert.ok(card.professors.some(item => item.id === "trend" && item.settled === 1 && item.hits === 1));
    assert.equal((await call("/scorecard", other)).status, 403);
    assert.equal((await call("/settle", owner, { symbol: "DEMO", candles: [] })).status, 400);

    const { createTradingRouter } = require("../routes/ownerTrading");
    const express = require("express");
    const bare = express();
    bare.use(express.json({ limit: "192kb" }));
    bare.use("/trading", createTradingRouter());
    const bareServer = await new Promise(resolve => { const instance = bare.listen(0, "127.0.0.1", () => resolve(instance)); });
    t.after(() => new Promise(resolve => bareServer.close(resolve)));
    const bareCall = (route, body) => fetch(`http://127.0.0.1:${bareServer.address().port}/trading${route}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${owner}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    assert.equal((await bareCall("/scorecard")).status, 503);
    assert.equal((await bareCall("/settle", { symbol: "DEMO" })).status, 503);
    assert.equal((await bareCall("/analyze", { ...request, record: true })).status, 503);
    const withoutLedger = await (await bareCall("/analyze", { symbol: "DEMO", candles: history })).json();
    assert.equal(withoutLedger.ledger.enabled, false);
    assert.equal(withoutLedger.consensus.stance, "bullish");
});
