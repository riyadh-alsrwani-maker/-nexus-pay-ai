"use strict";

// The link tracker: one short link per video, counted clicks, and the orders that arrived through it.
// It stores counts only: no visitor address, device or cookie. Its advice comes from fixed rules, not from a model.
const crypto = require("node:crypto");
const { CHANNELS } = require("./adTeam");

const STORE_HOSTS = ["myshopify.com", "salla.sa", "zid.store"];
const CODE = /\bmrc-[a-z0-9]{8}\b/g, DAY = 86_400_000, ENOUGH = 100, MAX_LINKS = 500;
// Link previews and crawlers are not customers.
const ROBOT = /bot\b|crawl|spider|preview|facebookexternalhit|facebookcatalog|^whatsapp|headless|curl|wget|python/i;

class LinkError extends Error { constructor(status, message) { super(message); this.status = status; } }

function createLinkTracker(db, { env = process.env, siteUrl, clock = Date.now } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS tracked_links (code TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, channel TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS link_clicks (code TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(code, day));
        CREATE TABLE IF NOT EXISTS order_links (order_id TEXT PRIMARY KEY, code TEXT NOT NULL)`);
    const hosts = [...STORE_HOSTS, ...String(env.NEXUS_STORE_DOMAINS ?? "").split(",").map(h => h.trim().toLowerCase()).filter(h => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h))];
    const riyadhDay = (at = clock()) => new Date(at + 3 * 3_600_000).toISOString().slice(0, 10);
    const find = code => db.prepare("SELECT * FROM tracked_links WHERE code=?").get(String(code));
    const site = (() => { try { const url = new URL(siteUrl); return url.protocol === "https:" ? url.origin : null; } catch { return null; } })();

    function create({ name, url, channel } = {}) {
        const label = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
        if (!label || label.length > 80) throw new LinkError(400, "اكتب اسمًا للفيديو من حرف واحد إلى 80 حرفًا.");
        if (!Object.hasOwn(CHANNELS, channel ?? "")) throw new LinkError(400, "اختر المنصة.");
        let target;
        try { target = new URL(String(url).trim()); } catch { throw new LinkError(400, "الصق رابط صفحة المنتج كاملًا."); }
        const known = hosts.some(host => target.hostname === host || target.hostname.endsWith("." + host));
        if (target.protocol !== "https:" || target.username || target.password || target.port || !known || target.href.length > 1500)
            throw new LinkError(400, "الرابط يجب أن يكون لصفحة في متجرك على سلة أو زد أو Shopify.");
        if (db.prepare("SELECT COUNT(*) AS n FROM tracked_links").get().n >= MAX_LINKS) throw new LinkError(409, "بلغت الحد الأعلى للروابط.");
        const code = "mrc-" + Array.from(crypto.randomBytes(8), b => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
        db.prepare("INSERT INTO tracked_links(code,name,url,channel,created_at) VALUES (?,?,?,?,?)").run(code, label, target.href, channel, clock());
        return code;
    }
    function archive(code, archived) {
        if (!db.prepare("UPDATE tracked_links SET archived=? WHERE code=?").run(Number(archived === true), String(code)).changes) throw new LinkError(404, "الرابط غير موجود.");
    }
    // Where a visitor goes. An archived link still works, because its video may still be public.
    function open(code, { agent = "", count = true } = {}) {
        const link = find(code);
        if (!link) return null;
        if (count && agent && !ROBOT.test(agent)) db.prepare("INSERT INTO link_clicks VALUES (?,?,1) ON CONFLICT(code,day) DO UPDATE SET n=n+1").run(link.code, riyadhDay());
        const target = new URL(link.url);
        for (const [key, value] of [["utm_source", link.channel], ["utm_medium", "social"], ["utm_campaign", "miracle"], ["utm_content", link.code]]) target.searchParams.set(key, value);
        return target.href;
    }
    // Called with the verified order message. Only the link's code is kept from it.
    function matchOrder(orderId, message) {
        const code = [...new Set(String(message).match(CODE) ?? [])].find(find);
        if (code) db.prepare("INSERT OR IGNORE INTO order_links VALUES (?,?)").run(orderId, code);
        return code ?? null;
    }

    function verdict(clicks, orders) {
        if (orders) return { state: "winner", text: "جلب طلبات. اصنع نسخة ثانية من هذا الفيديو." };
        if (clicks >= ENOUGH) return { state: "review", text: "زيارات بلا طلبات. راجع السعر والشحن وصفحة المنتج قبل فيديو جديد." };
        return { state: "wait", text: `العدد قليل للحكم. ننتظر ${ENOUGH} نقرة.` };
    }
    function view() {
        const week = riyadhDay(clock() - 6 * DAY);
        const links = db.prepare("SELECT * FROM tracked_links ORDER BY archived, created_at DESC").all().map(link => {
            const { total, recent } = db.prepare("SELECT COALESCE(SUM(n),0) AS total, COALESCE(SUM(n*(day>=?)),0) AS recent FROM link_clicks WHERE code=?").get(week, link.code);
            const sales = db.prepare("SELECT o.currency, COUNT(*) AS orders, ROUND(SUM(o.amount),2) AS value FROM order_links l JOIN store_orders o ON o.id=l.order_id WHERE l.code=? GROUP BY o.currency ORDER BY orders DESC").all(link.code);
            const orders = sales.reduce((sum, row) => sum + row.orders, 0);
            return { code: link.code, name: link.name, url: link.url, channel: link.channel, archived: Boolean(link.archived), createdAt: new Date(link.created_at).toISOString(),
                path: "/go/" + link.code, clicks: total, clicksWeek: recent, orders, sales, verdict: verdict(total, orders) };
        });
        return { origin: site, channels: CHANNELS, enough: ENOUGH, links, brief: brief(links) };
    }
    // The daily brief: what happened, what is unknown, and one next step.
    function brief(links) {
        const today = db.prepare("SELECT COALESCE(SUM(n),0) AS n FROM link_clicks WHERE day=?").get(riyadhDay()).n;
        const since = new Date(clock() - 7 * DAY).toISOString();
        const { orders, matched } = db.prepare("SELECT COUNT(*) AS orders, COUNT(l.code) AS matched FROM store_orders o LEFT JOIN order_links l ON l.order_id=o.id WHERE o.created_at>=?").get(since);
        const active = links.filter(link => !link.archived), best = active.filter(link => link.orders).sort((a, b) => b.orders - a.orders)[0];
        const weak = active.find(link => link.verdict.state === "review");
        const next = !active.length ? "أنشئ رابطًا لأول فيديو قبل نشره." : best ? `اصنع نسخة ثانية من «${best.name}».`
            : weak ? `راجع سعر وصفحة منتج «${weak.name}».` : "انشر الروابط واجمع نقرات أكثر قبل أي حكم.";
        return { clicksToday: today, clicksWeek: active.reduce((sum, link) => sum + link.clicksWeek, 0), ordersWeek: orders, matchedWeek: matched, unknownWeek: orders - matched, best: best?.name ?? null, next };
    }
    function evidence() {
        const { links, brief: b } = view(), active = links.filter(link => !link.archived);
        if (!active.length) return [];
        return [{ type: "own_links_7d", clicks: b.clicksWeek, orders: b.ordersWeek, matched: b.matchedWeek, next: b.next,
            top: active.sort((x, y) => y.orders - x.orders || y.clicks - x.clicks).slice(0, 3).map(({ name, channel, clicks, orders }) => ({ name: name.slice(0, 40), channel, clicks, orders })) }];
    }
    return { create, archive, open, matchOrder, view, evidence };
}
module.exports = { createLinkTracker, LinkError };
