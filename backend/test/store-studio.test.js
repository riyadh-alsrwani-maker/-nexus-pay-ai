"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const express = require("express");
const Database = require("better-sqlite3");
const { analyzeHtml, blueprint, localPrice, roundLocal, analyzeStore } = require("../services/storeAnalyzer");
const { isPublicAddress, checkedUrl, FetchError } = require("../services/safeFetch");
const { createStoreStudio } = require("../routes/storeStudio");

const PRODUCT_PAGE = `<!doctype html><html lang="en"><head><title>Crown Cuff – Demo Store</title>
<meta name="description" content="A stainless cuff">
<meta property="og:site_name" content="Demo Store">
<script src="https://cdn.shopify.com/s/files/theme.js"></script>
<script>Shopify.currency = {"active":"USD","rate":"1.0"};</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Crown Cuff",
 "offers":{"@type":"Offer","price":"49.99","priceCurrency":"USD"},"aggregateRating":{"ratingValue":"4.9","reviewCount":"20"}}</script>
<script>!function(){fbq('init','1')}();ttq.load('x')</script></head><body>
<div class="announcement">CHRISTMAS SALE ends midnight · countdown</div>
<h1>Crown Cuff</h1><h2>Up close. On your wrist.</h2><h2>Details &amp; fit</h2><h3>Shipping &amp; returns</h3>
<p>Free gift with every order. 30-day money-back guarantee. Only 3 left!</p>
<div class="judge-me">Reviews</div><video src="a.mp4"></video><img src="a.jpg"><img src="b.jpg">
<p>Pay with Apple Pay, Shop Pay or Klarna</p><a href="https://wa.me/123">WhatsApp</a></body></html>`;

test("analyzer extracts structure, offer, proof and payments without copying copy", () => {
    const a = analyzeHtml(PRODUCT_PAGE, "https://demo.example/products/crown-cuff",
        { title: "Crown Cuff", price: 4999, compare_at_price: 7999, variants: [{}, {}, {}, {}], options: ["Color"], images: [1, 2, 3, 4, 5, 6] });
    assert.equal(a.platform, "shopify");
    assert.equal(a.product.price, 49.99);
    assert.equal(a.product.compareAt, 79.99);
    assert.equal(a.product.discountPercent, 38);
    assert.equal(a.product.currency, "USD");
    assert.equal(a.product.variants, 4);
    assert.deepEqual(a.rating, { value: 4.9, count: 20 });
    assert.deepEqual(a.sections.map(s => s.text), ["Crown Cuff", "Up close. On your wrist.", "Details & fit", "Shipping & returns"]);
    for (const id of ["countdown", "gift_or_bundle", "guarantee", "low_stock", "reviews_widget", "ugc_video", "whatsapp"]) assert.equal(a.signals[id], true, id);
    assert.ok(a.payments.includes("apple_pay") && a.payments.includes("klarna") && a.payments.includes("shop_pay"));
    assert.deepEqual(a.trackers.sort(), ["meta_pixel", "tiktok_pixel"]);
    assert.deepEqual(a.verify, ["countdown", "low_stock", "reference_price", "reviews"]);
    assert.equal(a.page.rtl, false);
});

test("blueprint localises for the Gulf and flags what must be verified", () => {
    const a = analyzeHtml(PRODUCT_PAGE, "https://demo.example/products/crown-cuff", { title: "Crown Cuff", price: 4999, compare_at_price: 7999, variants: [{}] });
    const sa = blueprint(a, "SA");
    assert.equal(sa.pricing.local.currency, "SAR");
    assert.equal(sa.pricing.local.price, 189); // 49.99 * 3.75 = 187.46 -> 189
    assert.equal(sa.pricing.vat, 0.15);
    assert.ok(sa.missingPayments.includes("مدى") && sa.missingPayments.includes("الدفع عند الاستلام"));
    assert.equal(sa.rtlNeeded, true);
    assert.deepEqual(sa.honesty.map(h => h.id), ["countdown", "low_stock", "reference_price", "reviews"]);
    assert.ok(sa.sections.some(s => s.id === "delivery") && sa.sections.some(s => s.id === "ugc"));
    const eg = blueprint(a, "EG");
    assert.equal(eg.pricing.local.price, null);
    assert.equal(eg.pricing.local.needsRate, true);
    assert.equal(blueprint(a, "EG", { ownerRate: 50 }).pricing.local.price, 2499);
    assert.throws(() => blueprint(a, "XX"), RangeError);
});

test("local price rounding", () => {
    assert.equal(roundLocal(187.46, "SAR"), 189);
    assert.equal(roundLocal(12.4, "AED"), 12);
    assert.equal(roundLocal(15.37, "KWD"), 15.4);
    assert.equal(localPrice(100, "AE").price, 369);
});

test("fetch guard blocks private targets", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
        assert.equal(isPublicAddress(ip), false, ip);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700::1111"]) assert.equal(isPublicAddress(ip), true, ip);
    for (const url of ["http://localhost/x", "http://127.0.0.1/", "https://[::1]/", "ftp://example.com/", "https://user:pw@example.com/", "https://example.com:8080/", "https://intranet/"]) {
        assert.throws(() => checkedUrl(url), FetchError, url);
    }
    assert.equal(checkedUrl("https://shop.example.com/products/a").hostname, "shop.example.com");
});

test("analyzeStore reads the Shopify product JSON when available", async () => {
    const calls = [];
    const fetcher = async (url) => {
        calls.push(url);
        if (url.endsWith(".js")) return { status: 200, contentType: "application/json", body: JSON.stringify({ title: "Crown Cuff", price: 4999, variants: [{}] }), url: new URL(url) };
        return { status: 200, contentType: "text/html", body: PRODUCT_PAGE, url: new URL(url) };
    };
    const a = await analyzeStore("https://demo.example/products/crown-cuff?variant=1", { fetcher });
    assert.deepEqual(calls, ["https://demo.example/products/crown-cuff?variant=1", "https://demo.example/products/crown-cuff.js"]);
    assert.equal(a.product.variants, 1);
});

test("Shopify webhook is signature-checked and feeds the live view without personal data", async () => {
    const secret = "test-secret";
    const now = Date.parse("2026-12-21T09:00:00Z");
    const db = new Database(":memory:");
    const auth = (req, _res, next) => { req.owner = { id: 1 }; next(); };
    const studio = createStoreStudio(db, { env: { NEXUS_SHOPIFY_WEBHOOK_SECRET: secret }, clock: () => now, auth });
    const app = express();
    app.use("/api/webhooks", express.raw({ type: "application/json" }));
    app.use("/api/webhooks", studio.webhook);
    app.use("/api/owner/store-studio", studio.owner);
    const server = http.createServer(app).listen(0);
    const base = "http://127.0.0.1:" + server.address().port;
    const send = (order, signature) => {
        const body = JSON.stringify(order);
        const sig = signature ?? crypto.createHmac("sha256", secret).update(body).digest("base64");
        return fetch(base + "/api/webhooks/shopify/orders", { method: "POST", body,
            headers: { "Content-Type": "application/json", "X-Shopify-Hmac-Sha256": sig, "X-Shopify-Shop-Domain": "demo.myshopify.com" } });
    };
    try {
        const order = { id: 1, total_price: "199.00", currency: "SAR", created_at: "2026-12-21T08:59:30Z",
            email: "buyer@example.com", shipping_address: { city: "Riyadh", country_code: "SA", name: "Buyer Name", address1: "Street 1" } };
        assert.equal((await send(order, "bad")).status, 401);
        assert.equal((await send(order)).status, 200);
        assert.equal((await send(order)).status, 200); // duplicate delivery is ignored
        assert.equal((await send({ ...order, id: 2, total_price: "101.00", created_at: "2026-12-20T20:30:00Z" })).status, 200); // before Riyadh midnight
        assert.equal((await send({ ...order, id: 3, test: true })).status, 202);
        const row = db.prepare("SELECT * FROM store_orders WHERE id LIKE '%:1'").get();
        assert.deepEqual(Object.keys(row).sort(), ["amount", "city", "country", "created_at", "currency", "id", "lat", "lon", "shop"]);
        assert.equal(row.lat, 24.7);
        const live = await (await fetch(base + "/api/owner/store-studio/live")).json();
        assert.deepEqual(live.totals, [{ currency: "SAR", orders: 1, sales: 199 }]);
        assert.equal(live.stores, 1);
        assert.equal(live.minute.length, 1);
        assert.equal(live.recent.length, 2);
        assert.equal(live.webhookConfigured, true);
        assert.ok(!JSON.stringify(live).includes("buyer@example.com") && !JSON.stringify(live).includes("Street 1"));
    } finally { server.close(); }
});

test("Salla and Zid order webhooks verify the sender and record only aggregate fields", async () => {
    const db = new Database(":memory:");
    const now = Date.parse("2026-12-21T09:00:00Z");
    const auth = (req, _res, next) => { req.owner = { id: 1 }; next(); };
    const studio = createStoreStudio(db, { env: { NEXUS_SALLA_WEBHOOK_SECRET: "salla-secret", NEXUS_ZID_WEBHOOK_TOKEN: "zid-token" }, clock: () => now, auth });
    const app = express();
    app.use("/api/webhooks", express.raw({ type: "application/json" }));
    app.use("/api/webhooks", studio.webhook);
    app.use("/api/owner/store-studio", studio.owner);
    const server = http.createServer(app).listen(0);
    const base = "http://127.0.0.1:" + server.address().port;
    const post = (path, payload, headers) => fetch(base + "/api/webhooks/" + path, { method: "POST", body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json", ...headers } });
    try {
        const salla = { event: "order.created", merchant: 1234, created_at: "2026-12-21T08:59:00Z",
            data: { id: 77, amounts: { total: { amount: 249, currency: "SAR" } }, customer: { first_name: "X", email: "x@example.com", city: "جدة", country: "SA" } } };
        const body = JSON.stringify(salla);
        const sig = crypto.createHmac("sha256", "salla-secret").update(body).digest("hex");
        assert.equal((await post("salla/orders", salla, { "X-Salla-Security-Strategy": "Signature", "X-Salla-Signature": "00" + sig.slice(2) })).status, 401);
        assert.equal((await post("salla/orders", salla, { "X-Salla-Security-Strategy": "Signature", "X-Salla-Signature": sig })).status, 200);
        assert.equal((await post("salla/orders", { ...salla, event: "product.created" }, { "X-Salla-Security-Strategy": "Token", Authorization: "Bearer salla-secret" })).status, 202);
        const zid = { id: 9, store_id: 55, order_total: "120.50", currency_code: "SAR", created_at: "2026-12-21T08:59:40Z",
            customer: { name: "Y", mobile: "0500000000" }, shipping: { address: { city: { name: "الرياض" }, country: { code: "SA" }, street: "Z" } } };
        assert.equal((await post("zid/orders", zid, { Authorization: "wrong" })).status, 401);
        assert.equal((await post("zid/orders", zid, { Authorization: "Bearer zid-token" })).status, 200);
        const live = await (await fetch(base + "/api/owner/store-studio/live")).json();
        assert.deepEqual(live.totals, [{ currency: "SAR", orders: 2, sales: 369.5 }]);
        assert.equal(live.stores, 2);
        assert.deepEqual(live.connections, { shopify: false, salla: true, zid: true });
        assert.deepEqual(live.recent.map(o => o.city).sort(), ["الرياض", "جدة"]);
        const stored = JSON.stringify(db.prepare("SELECT * FROM store_orders").all());
        for (const secret of ["x@example.com", "0500000000", "\"Y\"", "\"X\""]) assert.ok(!stored.includes(secret), secret);
    } finally { server.close(); }
});

test("connections report configuration, webhook links and last order per platform", async () => {
    const db = new Database(":memory:");
    const auth = (req, _res, next) => { req.owner = { id: 1 }; next(); };
    const studio = createStoreStudio(db, { env: { NEXUS_SALLA_WEBHOOK_SECRET: "s", NEXUS_PUBLIC_ORIGIN: "https://shop.example" },
        clock: () => Date.parse("2026-12-21T09:00:00Z"), auth });
    db.prepare("INSERT INTO store_orders VALUES ('salla:1:7','salla:1','2026-12-21T08:00:00.000Z',99,'SAR','جدة','SA',21.5,39.2)").run();
    const app = express();
    app.use("/api/owner/store-studio", studio.owner);
    const server = http.createServer(app).listen(0);
    try {
        const { platforms } = await (await fetch("http://127.0.0.1:" + server.address().port + "/api/owner/store-studio/connections")).json();
        const byId = Object.fromEntries(platforms.map(p => [p.id, p]));
        assert.equal(byId.salla.configured, true);
        assert.equal(byId.salla.webhookUrl, "https://shop.example/api/webhooks/salla/orders");
        assert.equal(byId.salla.ordersLast24h, 1);
        assert.equal(byId.zid.configured, false);
        assert.equal(byId.zid.lastOrderAt, null);
        assert.ok(!JSON.stringify(platforms).includes("\"s\""), "secret is never returned");
    } finally { server.close(); }
});
