"use strict";

// Store studio: analyse a winning store, build a Gulf/Africa blueprint, and show live orders from the owner's own stores.

const crypto = require("node:crypto");
const express = require("express");
const { analyzeStore, blueprint, MARKETS } = require("../services/storeAnalyzer");
const { FetchError } = require("../services/safeFetch");

// Approximate country centroids for orders without coordinates (globe placement only).
const CENTROIDS = Object.freeze({
    SA: [24.7, 46.7], AE: [25.2, 55.3], KW: [29.4, 47.9], QA: [25.3, 51.5], BH: [26.2, 50.6], OM: [23.6, 58.4],
    EG: [30.0, 31.2], MA: [33.6, -7.6], NG: [6.5, 3.4], KE: [-1.3, 36.8], ZA: [-26.2, 28.0], JO: [31.9, 35.9],
    IQ: [33.3, 44.4], DZ: [36.7, 3.1], TN: [36.8, 10.2], GB: [51.5, -0.1], US: [40.7, -74.0], FR: [48.9, 2.4],
    DE: [52.5, 13.4], TR: [41.0, 29.0], IN: [19.1, 72.9], PK: [24.9, 67.0]
});

function createStoreStudio(db, { env = process.env, clock = Date.now, analyze = analyzeStore, auth = require("../security/ownerAuth") } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS store_orders (
        id TEXT PRIMARY KEY,
        shop TEXT NOT NULL,
        created_at TEXT NOT NULL,
        amount REAL NOT NULL CHECK (amount >= 0),
        currency TEXT NOT NULL,
        city TEXT,
        country TEXT,
        lat REAL,
        lon REAL
    )`);
    db.exec("CREATE INDEX IF NOT EXISTS store_orders_time ON store_orders(created_at)");
    db.exec(`CREATE TABLE IF NOT EXISTS store_analyses (
        id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, created_at TEXT NOT NULL, url TEXT NOT NULL, market TEXT NOT NULL, result TEXT NOT NULL
    )`);
    const insertOrder = db.prepare(`INSERT OR IGNORE INTO store_orders(id,shop,created_at,amount,currency,city,country,lat,lon)
        VALUES (?,?,?,?,?,?,?,?,?)`);
    const insertAnalysis = db.prepare("INSERT INTO store_analyses(id,owner_id,created_at,url,market,result) VALUES (?,?,?,?,?,?)");

    const owner = express.Router();
    owner.use(auth);
    owner.get("/markets", (_req, res) => res.json({ markets: Object.entries(MARKETS).map(([code, m]) => ({ code, name: m.name, currency: m.currency })) }));

    owner.post("/analyze", express.json({ limit: "4kb" }), async (req, res, next) => {
        const market = String(req.body?.market ?? "SA");
        if (!MARKETS[market]) return res.status(400).json({ message: "Unknown market" });
        const rate = req.body?.rate === undefined || req.body.rate === "" ? undefined : Number(req.body.rate);
        if (rate !== undefined && !(rate > 0 && rate < 100_000)) return res.status(400).json({ message: "Invalid exchange rate" });
        try {
            const analysis = await analyze(String(req.body?.url ?? ""));
            const plan = blueprint(analysis, market, { ownerRate: rate });
            const id = crypto.randomUUID();
            insertAnalysis.run(id, req.owner.id, new Date(clock()).toISOString(), analysis.url, market, JSON.stringify({ analysis, plan }));
            return res.json({ id, analysis, blueprint: plan });
        } catch (error) {
            if (error instanceof FetchError || error instanceof RangeError) return res.status(422).json({ message: error.message });
            return next(error);
        }
    });

    owner.get("/history", (req, res) => {
        const rows = db.prepare("SELECT id,created_at AS createdAt,url,market FROM store_analyses WHERE owner_id=? ORDER BY created_at DESC LIMIT 20").all(req.owner.id);
        res.json({ analyses: rows });
    });

    // Live view: only real orders received from connected stores.
    owner.get("/live", (_req, res) => {
        const now = clock();
        const riyadh = new Date(now + 3 * 3_600_000); // today starts at midnight in Riyadh (UTC+3)
        riyadh.setUTCHours(0, 0, 0, 0);
        const since = new Date(riyadh.getTime() - 3 * 3_600_000).toISOString();
        const totals = db.prepare(`SELECT currency, COUNT(*) AS orders, SUM(amount) AS sales FROM store_orders
            WHERE created_at >= ? GROUP BY currency ORDER BY sales DESC`).all(since);
        const stores = db.prepare("SELECT COUNT(DISTINCT shop) AS n FROM store_orders WHERE created_at >= ?")
            .get(new Date(now - 30 * 86_400_000).toISOString()).n;
        const activeShops = db.prepare("SELECT COUNT(DISTINCT shop) AS n FROM store_orders WHERE created_at >= ?").get(since).n;
        const recent = db.prepare(`SELECT created_at AS at, amount, currency, city, country, lat, lon FROM store_orders
            ORDER BY created_at DESC LIMIT 12`).all();
        const minute = db.prepare("SELECT created_at AS at, amount, currency FROM store_orders WHERE created_at >= ? ORDER BY created_at")
            .all(new Date(now - 60_000).toISOString());
        res.json({ since, totals, stores, activeShops, recent, minute, webhookConfigured: Boolean(env.NEXUS_SHOPIFY_WEBHOOK_SECRET) });
    });

    // Shopify orders/create webhook (raw body, HMAC-verified). Stores no customer names, emails or addresses beyond city/country.
    const webhook = express.Router();
    webhook.post("/shopify/orders", (req, res) => {
        const secret = env.NEXUS_SHOPIFY_WEBHOOK_SECRET;
        if (!secret) return res.status(503).json({ message: "Webhook not configured" });
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const expected = crypto.createHmac("sha256", secret).update(body).digest();
        let given;
        try { given = Buffer.from(String(req.get("X-Shopify-Hmac-Sha256") ?? ""), "base64"); } catch { given = Buffer.alloc(0); }
        if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return res.sendStatus(401);
        let order;
        try { order = JSON.parse(body.toString("utf8")); } catch { return res.sendStatus(400); }
        const shop = String(req.get("X-Shopify-Shop-Domain") ?? "unknown").slice(0, 120);
        const amount = Number(order.current_total_price ?? order.total_price);
        const currency = /^[A-Z]{3}$/.test(order.currency ?? "") ? order.currency : null;
        if (!Number.isFinite(amount) || amount < 0 || !currency || order.test === true) return res.sendStatus(202);
        const address = order.shipping_address ?? order.billing_address ?? {};
        const country = /^[A-Z]{2}$/.test(address.country_code ?? "") ? address.country_code : null;
        let lat = Number(address.latitude), lon = Number(address.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) [lat, lon] = CENTROIDS[country] ?? [null, null];
        const created = Number.isFinite(Date.parse(order.created_at)) ? new Date(order.created_at).toISOString() : new Date(clock()).toISOString();
        insertOrder.run(shop + ":" + String(order.id ?? crypto.randomUUID()).slice(0, 40), shop, created, amount, currency,
            typeof address.city === "string" ? address.city.slice(0, 60) : null, country, lat, lon);
        return res.sendStatus(200);
    });

    return { owner, webhook };
}

module.exports = { createStoreStudio, CENTROIDS };
