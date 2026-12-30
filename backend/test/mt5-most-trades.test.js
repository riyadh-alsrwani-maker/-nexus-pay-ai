"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const { createEaRouter } = require("../routes/executionEa");

const order = { id: "a1b2c3d4e5f6", side: "sell", symbol: "XAUUSD", volume: 0.01, stop_loss: 4005, take_profit: 3990 };

async function nextOrder(t, most) {
    const bridge = { verifyEaRequest() {}, awaitingBroker: () => null, claimNext: () => order, mostOpen: () => most };
    const server = express().use(createEaRouter(bridge)).listen(0, "127.0.0.1");
    t.after(() => server.close());
    await new Promise(resolve => server.once("listening", resolve));
    const reply = await fetch(`http://127.0.0.1:${server.address().port}/next`, { method: "POST", headers: { "x-nexus-account-mode": "demo", connection: "close" } });
    return reply.text();
}

test("an order tells the bot file how many trades may be open at once", async t => {
    assert.match(await nextOrder(t, 4), /\ntp=3990\nmost=4\n$/);
});

test("an order says nothing about it when one trade is allowed, so older bot files see no change", async t => {
    assert.match(await nextOrder(t, 1), /\ntp=3990\n$/);
});
