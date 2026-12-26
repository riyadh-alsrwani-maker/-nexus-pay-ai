"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const { createMt5Status } = require("../routes/mt5Status");
const { createAcademyRouters } = require("../routes/academy");

test("GTC heartbeat is authenticated, private, and expires without a fresh report", async t => {
    let now = 1_800_000_000_000;
    const token = "3a".repeat(32);
    const live = createMt5Status({ token, expectedAccount:"123", expectedServer:"GTCGlobalTrade - Server", clock: () => now });
    const app = express();
    app.use(express.json());
    app.use("/api/mt5/read", live.router);
    app.use("/api/owner/academy", createAcademyRouters({}, {
        mt5Status: live.view,
        auth: (req, res, next) => req.get("x-test-owner") === "yes" ? next() : res.sendStatus(401)
    }).owner);
    const server = await new Promise(resolve => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const url = "http://127.0.0.1:" + server.address().port;
    const report = { server: "GTCGlobalTrade - Server", symbol: "XAUUSD", accountMode: "real", terminalConnected: true };
    const sentAt = now / 1000;
    const candles = Array.from({ length: 100 }, (_,i) => ({
        time: sentAt - (100-i)*3600, open: 10, close: 10, high:11, low:9, volume:1
    }));
    const sample = { ...report, sentAt, equity:100, accountId:"123", quote:{bid:10, ask:11, time:sentAt}, candles };
    const send = (provided, payload = report) => fetch(url + "/api/mt5/read/heartbeat", {
        method: "POST", headers: { authorization: "Bearer " + provided, "content-type": "application/json" },
        body: JSON.stringify(payload)
    });
    const view = headers => fetch(url + "/api/owner/academy/mt5-status", { headers });

    assert.equal(live.view().status, "waiting");
    assert.equal(createMt5Status({token,expectedServer:""}).view().status,"disabled");
    assert.equal((await send("4b".repeat(32))).status, 401);
    assert.equal((await send(token, { ...sample, server: "Tickmill-Live" })).status, 400);
    assert.equal((await send(token, sample)).status, 204);
    assert.equal((await view()).status, 401);
    const ownerView = await view({ "x-test-owner": "yes" });
    assert.equal(ownerView.headers.get("cache-control"), "no-store");
    const result = await ownerView.json();
    assert.equal(result.status,"connected");
    assert.equal(result.executionEnabled,false);
    assert.equal(result.analysis.rsi,50);
    assert.equal(result.quote.bid,10);
    assert.equal(result.history.length,1);
    assert.equal(result.history[0].bar,candles.at(-1).time);
    assert.equal((await send(token,{...sample,sentAt:sentAt+1})).status,204);
    assert.equal(live.view().history.length,1);
    assert.equal(result.accountId,undefined);
    assert.equal(result.equity,undefined);
    assert.equal((await send(token,sample)).status,409);
    now += 91000;
    assert.equal(live.view().quote,undefined);
    assert.equal(live.view().analysis,undefined);
    const next = {...sample, sentAt: now/1000};
    assert.equal((await send(token,{...next,accountId:"456"})).status,409);
    assert.equal((await send(token,{...next,candles:[...candles.slice(1),{...candles[0], time:next.sentAt}]})).status,400);
    assert.equal((await send(token,{...next,equity:97,quote:{...sample.quote,time:next.sentAt}})).status,204);
    assert.equal(live.view().risk.halted,true);
    assert.equal(live.view().history.length,1);
    assert.equal(live.view().analysis,undefined);

    now += 180_000;
    assert.equal(live.view().status, "stale");
    assert.equal((await send(token, { ...sample, sentAt:now/1000, terminalConnected: false })).status, 204);
    assert.equal(live.view().status, "broker_disconnected");
    assert.equal(createMt5Status({ token: "" }).view().status, "disabled");

    live.close();
    live.close();
    assert.equal((await send(token, { ...sample, sentAt: now/1000 + 1 })).status, 503);
});
