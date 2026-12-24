"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const express = require("express");
const Database = require("better-sqlite3");
const { createLinkTracker } = require("../services/linkTracker");
const { createLinkRouters } = require("../routes/links");
const { createStoreStudio } = require("../routes/storeStudio");

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Instagram 400";
const PAGE = "https://demo.myshopify.com/products/kit?variant=1";

async function setup(work) {
    const db = new Database(":memory:"), auth = (req, res, next) => { if (req.get("Authorization") !== "owner") return res.sendStatus(401); req.owner = { id: 1 }; next(); };
    const clock = () => Date.parse("2026-12-24T09:00:00Z"), tracker = createLinkTracker(db, { env: {}, clock, siteUrl: "https://app.example" });
    const studio = createStoreStudio(db, { env: { NEXUS_SHOPIFY_WEBHOOK_SECRET: "s", NEXUS_SALLA_WEBHOOK_SECRET: "s", NEXUS_ZID_WEBHOOK_TOKEN: "s" }, clock, auth, onOrder: tracker.matchOrder });
    const routers = createLinkRouters(tracker, { auth }), app = express();
    app.use("/api/webhooks", express.raw({ type: "application/json" }), studio.webhook);
    app.use(express.json()); app.use("/links", routers.owner); app.use("/go", routers.visitor);
    const server = http.createServer(app).listen(0), base = "http://127.0.0.1:" + server.address().port;
    const order = (value, signed = true) => { const body = JSON.stringify(value); return fetch(base + "/api/webhooks/shopify/orders", { method: "POST", body, headers: { "Content-Type": "application/json", "X-Shopify-Shop-Domain": "demo.myshopify.com",
        "X-Shopify-Hmac-Sha256": signed ? crypto.createHmac("sha256", "s").update(body).digest("base64") : "bad" } }); };
    const go = (code, agent = PHONE, method = "GET") => fetch(`${base}/go/${code}`, { method, redirect: "manual", headers: { "User-Agent": agent } });
    try { await work({ db, tracker, base, order, go }); } finally { server.close(); }
}
const link = (tracker, name = "العد التنازلي") => tracker.create({ name, url: PAGE, channel: "tiktok" });

test("a short link opens the product with its source and counts people, not previews", () => setup(async ({ db, tracker, go }) => {
    const code = link(tracker), reply = await go(code), target = new URL(reply.headers.get("location"));
    assert.equal(reply.status, 302);
    assert.equal(target.origin + target.pathname, "https://demo.myshopify.com/products/kit");
    assert.deepEqual(Object.fromEntries(target.searchParams), { variant: "1", utm_source: "tiktok", utm_medium: "social", utm_campaign: "miracle", utm_content: code });
    await go(code, "facebookexternalhit/1.1"); await go(code, "WhatsApp/2.23"); await go(code, PHONE, "HEAD");
    assert.equal(tracker.view().links[0].clicks, 1);
    assert.equal((await go("mrc-aaaaaaaa")).status, 404);
    tracker.archive(code, true);
    assert.equal((await go(code)).status, 302);
    assert.ok(!JSON.stringify(db.prepare("SELECT * FROM link_clicks").all()).includes("iPhone"));
}));

test("a verified order is tied to its video once, and an order without a source stays unknown", () => setup(async ({ db, tracker, order }) => {
    const code = link(tracker), other = link(tracker, "نصيحة");
    const sale = { id: 1, total_price: "59.00", currency: "SAR", created_at: "2026-12-24T08:00:00Z", email: "buyer@example.com", landing_site: `/products/kit?utm_source=tiktok&utm_content=${code}` };
    assert.equal((await order({ ...sale, id: 9 }, false)).status, 401);
    assert.equal((await order(sale)).status, 200); assert.equal((await order(sale)).status, 200);
    assert.equal((await order({ ...sale, id: 2, landing_site: "/" })).status, 200);
    assert.equal((await order({ ...sale, id: 3, landing_site: "/?utm_content=mrc-zzzzzzzz" })).status, 200);
    assert.equal((await order({ ...sale, id: 4, test: true })).status, 202);
    const { links, brief } = tracker.view(), sold = links.find(l => l.code === code);
    assert.deepEqual([sold.orders, sold.sales, sold.verdict.state], [1, [{ currency: "SAR", orders: 1, value: 59 }], "winner"]);
    assert.equal(links.find(l => l.code === other).orders, 0);
    assert.deepEqual([brief.ordersWeek, brief.matchedWeek, brief.unknownWeek, brief.best], [3, 1, 2, "العد التنازلي"]);
    assert.ok(!JSON.stringify(db.prepare("SELECT * FROM order_links").all()).includes("buyer"));
}));

test("advice waits for enough clicks", () => setup(async ({ tracker }) => {
    const code = link(tracker);
    for (let i = 0; i < 99; i++) tracker.open(code, { agent: PHONE });
    assert.equal(tracker.view().links[0].verdict.state, "wait");
    tracker.open(code, { agent: PHONE });
    assert.equal(tracker.view().links[0].verdict.state, "review");
    assert.deepEqual(tracker.evidence()[0].top, [{ name: "العد التنازلي", channel: "tiktok", clicks: 100, orders: 0 }]);
}));

test("only the owner creates links, and only to a store page", () => setup(async ({ base, tracker }) => {
    const post = (body, who = "owner") => fetch(base + "/links", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", Authorization: who } });
    const good = { name: "فيديو", url: "https://salla.sa/miracleksa/p1", channel: "instagram" };
    assert.equal((await post(good, "x")).status, 401);
    assert.equal((await post(good)).status, 201);
    for (const url of ["https://evil.example/", "http://salla.sa/x", "https://notsalla.sa/", "https://salla.sa.evil.example/", "https://a:b@salla.sa/", "javascript:alert(1)", "x"]) assert.equal((await post({ ...good, url })).status, 400, url);
    assert.equal((await post({ ...good, channel: "constructor" })).status, 400);
    assert.equal((await post({ ...good, name: " " })).status, 400);
    assert.equal(tracker.view().links.length, 1);
}));
