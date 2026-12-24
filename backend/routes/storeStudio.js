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

function createStoreStudio(db, { env = process.env, clock = Date.now, analyze = analyzeStore, auth = require("../security/ownerAuth"), onOrder } = {}) {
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

    const rawBody = req => (Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    const parse = body => { try { return JSON.parse(body.toString("utf8")); } catch { return null; } };
    const pick = (...values) => values.find(v => v !== undefined && v !== null && v !== "");
    const hexMatches = (given, expected) => {
        const a = Buffer.from(String(given ?? "").trim().toLowerCase(), "utf8"), b = Buffer.from(expected, "utf8");
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    };
    function tokenMatches(header, secret) {
        const value = String(header ?? "").trim();
        const candidates = [value, value.replace(/^Bearer\s+/i, "")];
        if (/^Basic\s+/i.test(value)) {
            const decoded = Buffer.from(value.replace(/^Basic\s+/i, ""), "base64").toString("utf8");
            candidates.push(decoded, decoded.split(":").pop());
        }
        const want = crypto.createHash("sha256").update(secret).digest();
        return candidates.some(c => c && crypto.timingSafeEqual(crypto.createHash("sha256").update(c).digest(), want));
    }
    // Stores only shop, amount, currency, time, city, country and coordinates. Returns an HTTP status.
    function record({ shop, id, amount, currency, createdAt, city, country, lat, lon, message }) {
        const value = Number(amount);
        const code = typeof currency === "string" ? currency.toUpperCase() : "";
        if (!Number.isFinite(value) || value < 0 || !/^[A-Z]{3}$/.test(code)) return 202;
        const cc = typeof country === "string" && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null;
        let la = Number(lat), lo = Number(lon);
        if (lat == null || lon == null || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) [la, lo] = CENTROIDS[cc] ?? [null, null];
        const time = Number.isFinite(Date.parse(createdAt)) ? new Date(createdAt).toISOString() : new Date(clock()).toISOString();
        const orderId = String(shop).slice(0, 120) + ":" + String(id ?? crypto.randomUUID()).slice(0, 40);
        insertOrder.run(orderId, String(shop).slice(0, 120), time, value, code,
            typeof city === "string" ? city.slice(0, 60) : null, cc, la, lo);
        // The sale is recorded even if its source cannot be read.
        try { onOrder?.(orderId, message); } catch (error) { console.error("Order source could not be read:", error.message); }
        return 200;
    }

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

    // Connection status per platform: configured secret, last real order, orders in the last 24 hours.
    owner.get("/connections", (req, res) => {
        const host = String(req.get("host") ?? "");
        const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
        const origin = (env.NEXUS_PUBLIC_ORIGIN || ((local ? "http://" : "https://") + host)).replace(/\/$/, "");
        const since = new Date(clock() - 86_400_000).toISOString();
        const stat = db.prepare("SELECT MAX(created_at) AS last, SUM(created_at >= ?) AS day FROM store_orders WHERE shop LIKE ?");
        const platforms = [["salla", env.NEXUS_SALLA_WEBHOOK_SECRET, "NEXUS_SALLA_WEBHOOK_SECRET"], ["zid", env.NEXUS_ZID_WEBHOOK_TOKEN, "NEXUS_ZID_WEBHOOK_TOKEN"],
            ["shopify", env.NEXUS_SHOPIFY_WEBHOOK_SECRET, "NEXUS_SHOPIFY_WEBHOOK_SECRET"]].map(([id, secret, variable]) => {
            const row = stat.get(since, id + ":%");
            return { id, configured: Boolean(secret), variable, webhookUrl: origin + "/api/webhooks/" + id + "/orders",
                lastOrderAt: row.last ?? null, ordersLast24h: row.day ?? 0 };
        });
        res.json({ platforms });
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
        res.json({ since, totals, stores, activeShops, recent, minute, webhookConfigured: Boolean(env.NEXUS_SHOPIFY_WEBHOOK_SECRET || env.NEXUS_SALLA_WEBHOOK_SECRET || env.NEXUS_ZID_WEBHOOK_TOKEN),
            connections: { shopify: Boolean(env.NEXUS_SHOPIFY_WEBHOOK_SECRET), salla: Boolean(env.NEXUS_SALLA_WEBHOOK_SECRET), zid: Boolean(env.NEXUS_ZID_WEBHOOK_TOKEN) } });
    });

    // Shopify orders/create webhook (raw body, HMAC-verified). Stores no customer names, emails or addresses beyond city/country.
    const webhook = express.Router();
    webhook.post("/shopify/orders", (req, res) => {
        const secret = env.NEXUS_SHOPIFY_WEBHOOK_SECRET;
        if (!secret) return res.status(503).json({ message: "Webhook not configured" });
        const body = rawBody(req);
        const expected = crypto.createHmac("sha256", secret).update(body).digest();
        let given;
        try { given = Buffer.from(String(req.get("X-Shopify-Hmac-Sha256") ?? ""), "base64"); } catch { given = Buffer.alloc(0); }
        if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return res.sendStatus(401);
        const order = parse(body);
        if (!order) return res.sendStatus(400);
        if (order.test === true) return res.sendStatus(202);
        const address = order.shipping_address ?? order.billing_address ?? {};
        return res.sendStatus(record({ shop: "shopify:" + String(req.get("X-Shopify-Shop-Domain") ?? "unknown"), id: order.id,
            amount: order.current_total_price ?? order.total_price, currency: order.currency, createdAt: order.created_at,
            city: address.city, country: address.country_code, lat: address.latitude, lon: address.longitude, message: body.toString("utf8") }));
    });

    // Salla (signature strategy: hex HMAC-SHA256 of the raw body; token strategy: Authorization header).
    webhook.post("/salla/orders", (req, res) => {
        const secret = env.NEXUS_SALLA_WEBHOOK_SECRET;
        if (!secret) return res.status(503).json({ message: "Webhook not configured" });
        const body = rawBody(req);
        const strategy = String(req.get("X-Salla-Security-Strategy") ?? "").toLowerCase();
        const ok = strategy === "token" ? tokenMatches(req.get("Authorization"), secret)
            : hexMatches(req.get("X-Salla-Signature"), crypto.createHmac("sha256", secret).update(body).digest("hex"));
        if (!ok) return res.sendStatus(401);
        const event = parse(body);
        if (!event) return res.sendStatus(400);
        if (event.event && !/^order\.created$/.test(event.event)) return res.sendStatus(202);
        const o = event.data ?? {};
        const address = o.shipping?.address ?? o.shipping?.pickup_address ?? o.customer ?? {};
        return res.sendStatus(record({ shop: "salla:" + String(event.merchant ?? o.store?.id ?? "unknown"), id: o.id ?? o.reference_id,
            amount: pick(o.amounts?.total?.amount, o.total?.amount, o.total), currency: pick(o.amounts?.total?.currency, o.total?.currency, o.currency),
            createdAt: pick(o.date?.date, o.created_at, event.created_at), city: pick(address.city, o.customer?.city),
            country: pick(address.country_code, address.country, o.customer?.country), message: body.toString("utf8") }));
    });

    // Zid (Authorization header configured when the webhook is created).
    webhook.post("/zid/orders", (req, res) => {
        const secret = env.NEXUS_ZID_WEBHOOK_TOKEN;
        if (!secret) return res.status(503).json({ message: "Webhook not configured" });
        if (!tokenMatches(req.get("Authorization"), secret)) return res.sendStatus(401);
        const event = parse(rawBody(req));
        if (!event) return res.sendStatus(400);
        const o = event.order ?? event.data ?? event;
        const address = o.shipping?.address ?? o.consignee?.address ?? o.customer ?? {};
        return res.sendStatus(record({ shop: "zid:" + String(o.store_id ?? event.store_id ?? "unknown"), id: o.id ?? o.code,
            amount: pick(o.order_total, o.total, o.transaction_amount), currency: pick(o.currency_code, o.currency?.code, o.currency),
            createdAt: o.created_at, city: pick(address.city?.name, address.city), country: pick(address.country?.code, address.country_code, address.country), message: rawBody(req).toString("utf8") }));
    });

    // Compact, non-personal evidence for the agents: own analyses, own order totals and configured market facts.
    const recentAnalyses = db.prepare("SELECT market, result FROM store_analyses WHERE created_at >= ? ORDER BY created_at DESC LIMIT 200");
    const weekOrders = db.prepare(`SELECT currency, country, COUNT(*) n, ROUND(SUM(amount),2) total FROM store_orders
        WHERE created_at >= ? GROUP BY currency, country ORDER BY n DESC LIMIT 12`);
    function evidence() {
        const now = clock(), day = 86_400_000, out = [];
        const analyses = recentAnalyses.all(new Date(now - 30 * day).toISOString());
        if (analyses.length) {
            const byMarket = {}, platforms = {};
            for (const row of analyses) {
                byMarket[row.market] = (byMarket[row.market] ?? 0) + 1;
                let platform = "unknown";
                try { platform = JSON.parse(row.result).analysis?.platform ?? "unknown"; } catch { /* keep unknown */ }
                platforms[platform] = (platforms[platform] ?? 0) + 1;
            }
            out.push({ type: "own_store_analyses_30d", count: analyses.length, byMarket, platforms });
        }
        const orders = weekOrders.all(new Date(now - 7 * day).toISOString());
        if (orders.length) out.push({ type: "own_orders_7d", groups: orders.map(o => ({ currency: o.currency, country: o.country ?? null, orders: o.n, total: o.total })) });
        out.push({ type: "configured_markets", markets: Object.entries(MARKETS).map(([code, m]) =>
            ({ code, currency: m.currency, vat: m.vat, payments: m.payments.slice(0, 3) })) });
        return out;
    }
    return { owner, webhook, evidence };
}

module.exports = { createStoreStudio, CENTROIDS };
