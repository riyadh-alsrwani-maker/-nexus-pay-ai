"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const { createAutopilotRouter } = require("../routes/autopilot");
const demand = require("../data/demandProducts.json");

test("every in-demand product has a price, evidence, a source and its own id", () => {
    assert.equal(new Set(demand.products.map(p => p.id)).size, demand.products.length);
    for (const p of demand.products) {
        assert.match(p.id, /^[a-z0-9-]+$/); assert.ok(p.usd > 0, p.id);
        assert.ok(p.measure === "none" ? p.units === null : Number.isInteger(p.units) && p.units > 0, p.id);
        assert.ok(["total", "monthly", "ratings", "none"].includes(p.measure), p.id); assert.equal(new URL(p.source).protocol, "https:"); assert.ok(p.miracleUrl === null || p.miracleUrl.startsWith("https://"), p.id);
    }
});

test("the list needs the owner", async t => {
    const app = express(); app.use("/a", createAutopilotRouter({}, { auth: (req, res, next) => (req.get("Authorization") === "Bearer owner" ? next() : res.sendStatus(401)) }));
    const server = app.listen(0, "127.0.0.1"); await new Promise(done => server.once("listening", done)); t.after(() => server.close());
    const at = `http://127.0.0.1:${server.address().port}/a/demand`;
    assert.equal((await fetch(at)).status, 401); assert.equal((await (await fetch(at, { headers: { Authorization: "Bearer owner" } })).json()).products.length, demand.products.length);
});
