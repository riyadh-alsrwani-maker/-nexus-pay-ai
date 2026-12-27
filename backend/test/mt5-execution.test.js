"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createHmac, createHash } = require("node:crypto");
const express = require("express");
const { openExecutionBridge, loadLimits } = require("../services/executionBridge");
const { createEaRouter } = require("../routes/executionEa");
const proposal = { symbol: "BTCUSDT", side: "buy", volume: 0.01, referencePrice: 50000, stopLoss: 49800 };

test("only approved demo orders dispatch, once, with no further order while unsettled", () => {
    const bridge = openExecutionBridge(":memory:", { limits: loadLimits({}) });
    try {
        assert.throws(() => bridge.propose({ ...proposal, symbol: "XAUUSD" }));
        const buy = bridge.propose(proposal);
        assert.throws(() => bridge.approve(buy.id), /halted/);
        bridge.setHalted(false);
        bridge.approve(buy.id);
        assert.throws(() => bridge.claimNext("live"), /does not match/);
        assert.equal(bridge.claimNext("demo").id, buy.id);
        const sell = bridge.propose({ ...proposal, side: "sell", stopLoss: 50200 });
        bridge.approve(sell.id);
        assert.equal(bridge.claimNext("demo"), null);
        bridge.report({ id: buy.id, outcome: "filled", fillPrice: 50000, ticket: "123" });
        assert.equal(bridge.claimNext("demo"), null);
        bridge.reportClosed({ id: buy.id, profit: 1 });
        assert.equal(bridge.claimNext("demo").id, sell.id);
    } finally { bridge.close(); }
});

test("the terminal endpoint requires authenticated messages and rejects repeated claims", async t => {
    const eaSecret = "demo-test-only-" + "a".repeat(32);
    const bridge = openExecutionBridge(":memory:", { limits: loadLimits({}), eaSecret });
    const app = express();
    const base = "/api/execution/ea";
    app.use(base, createEaRouter(bridge));
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        bridge.close();
    });
    const path = base + "/next";
    const url = "http://127.0.0.1:" + server.address().port + path;
    assert.equal((await fetch(url)).status, 401);
    const order = bridge.propose(proposal);
    bridge.setHalted(false);
    bridge.approve(order.id);
    const timestamp = String(Math.floor(Date.now()/1000));
    const nonce = "testnonce1234567890";
    const hash = createHash("sha256").update("").digest("hex");
    const signature = createHmac("sha256", eaSecret).update([timestamp, nonce, "GET", path, hash].join("\n")).digest("hex");
    const headers = { "x-nexus-timestamp": timestamp, "x-nexus-nonce": nonce,
        "x-nexus-signature": signature, "x-nexus-account-mode": "demo" };
    const reply = await fetch(url, { headers });
    assert.equal(reply.status, 200);
    assert.match(await reply.text(), /^ORDER\nid=/);
    assert.equal((await fetch(url, { headers })).status, 401);
});

test("unconfirmed orders and the day's loss survive reopening the order ledger", t => {
    const fs = require("node:fs");
    const path = require("node:path");
    const os = require("node:os");
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mt5-orders-"));
    const filename = path.join(directory, "orders.sqlite");
    let bridge = openExecutionBridge(filename, { limits: loadLimits({}) });
    t.after(() => {
        bridge.close();
        fs.rmSync(directory, { recursive: true, force: true });
    });
    const order = bridge.propose(proposal);
    bridge.setHalted(false);
    bridge.approve(order.id);
    assert.equal(bridge.claimNext("demo").id, order.id);

    bridge.close();
    bridge = openExecutionBridge(filename, { limits: loadLimits({}) });
    assert.equal(bridge.status().reconciliationRequired, true);
    assert.equal(bridge.claimNext("demo"), null);
    bridge.report({ id: order.id, outcome: "filled", fillPrice: 50000, ticket: "100" });
    bridge.reportClosed({ id: order.id, profit: -10 });

    bridge.close();
    bridge = openExecutionBridge(filename, { limits: loadLimits({}) });
    assert.equal(bridge.status().reconciliationRequired, false);
    assert.equal(bridge.status().dailyRealizedPnl, -10);
    assert.equal(bridge.status().dailyLossLimitReached, true);
    assert.equal(bridge.status().halted, true);
    assert.equal(bridge.claimNext("demo"), null);
});

test("live dispatch binds the login, server and account mode to the signed body", async t => {
    const eaSecret = "execution-test-" + "a".repeat(32);
    const bridge = openExecutionBridge(":memory:", { limits: loadLimits({NEXUS_EXECUTION_MODE:"live"}), eaSecret });
    bridge.setHalted(false);
    const queued = bridge.enqueueAgentOrder(proposal);
    const app = express();
    const base = "/api/execution/ea", endpoint = base + "/next";
    app.use(base, createEaRouter(bridge, { account:{ mode:"live", login:"123", server:"GTC-Test" } }));
    const server = app.listen(0,"127.0.0.1");
    await new Promise(resolve => server.once("listening",resolve));
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        bridge.close();
    });
    let count = 0;
    const send = body => {
        const timestamp = String(Math.floor(Date.now()/1000));
        const nonce = "boundaccounttest" + (++count);
        const hash = createHash("sha256").update(body).digest("hex");
        const signature = createHmac("sha256",eaSecret).update([timestamp,nonce,"POST",endpoint,hash].join("\n")).digest("hex");
        return fetch("http://127.0.0.1:"+server.address().port+endpoint, {method:"POST",body,headers:{
            "content-type":"text/plain","x-nexus-timestamp":timestamp,"x-nexus-nonce":nonce,"x-nexus-signature":signature}});
    };
    assert.equal((await send('["live","123","Other"]\n')).status,403);
    assert.equal((await send('["demo","123","GTC-Test"]\n')).status,403);
    assert.equal((await send('["live","124","GTC-Test"]\n')).status,403);
    assert.match(await (await send('["live","123","GTC-Test"]\n')).text(), /^ORDER\n/);
    assert.equal(await (await send('["live","123","GTC-Test"]\n')).text(), "RECONCILE " + queued.id + "\n");
});
