"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-mt5-limit-test-"));
const token = "5c".repeat(32);
Object.assign(process.env, { NODE_ENV: "test", DATABASE_PATH: path.join(dir, "isolated.sqlite"), NEXUS_INIT_NEW_DATABASE: "true",
    MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"), OWNER_SETUP_TOKEN: crypto.randomBytes(32).toString("hex"),
    NEXUS_MT5_READ_TOKEN: token, NEXUS_MT5_ACCOUNT_ID: "123", NEXUS_MT5_SERVER: "TestBroker-01" });
const app = require("../server");
const db = require("../database/db");

test("the server accepts a 300-candle MT5 heartbeat and keeps the small limit on other routes", async t => {
    const server = await new Promise(done => { const s = app.listen(0, "127.0.0.1", () => done(s)); });
    t.after(async () => {
        await new Promise(done => server.close(done));
        app.locals.closeAgentQueue(); app.locals.closeGrowth(); app.locals.closeRevenue?.(); db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    const sentAt = Math.floor(Date.now() / 1000), hour = Math.floor(sentAt / 3600) * 3600;
    const body = JSON.stringify({ server: "TestBroker-01", symbol: "XAUUSD", accountMode: "demo", terminalConnected: true,
        accountId: "123", equity: 100, sentAt, quote: { bid: 4500.12, ask: 4500.34, time: sentAt },
        candles: Array.from({ length: 300 }, (_, i) => ({ time: hour - (300 - i) * 3600,
            open: 4500.12, high: 4501.12, low: 4499.12, close: 4500.12, volume: 123456 })) });
    assert.ok(body.length > 20 * 1024 && body.length < 64 * 1024, `body is ${body.length} bytes`);
    const send = (route, content) => fetch(`http://127.0.0.1:${server.address().port}${route}`, { method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: content });
    assert.equal((await send("/api/mt5/read/heartbeat", body)).status, 204);
    assert.equal((await send("/api/mt5/read/heartbeat", JSON.stringify({ pad: "x".repeat(65 * 1024) }))).status, 413);
    assert.equal((await send("/api/none", body)).status, 413);
});
