"use strict";

// The ad team: six agents take one idea from choice to post. Nothing goes public before the owner approves that exact text.
const { TOPICS } = require("./adLibrary");
const { checkClaims } = require("./claimCheck");

const CHANNELS = { tiktok: "تيك توك", instagram: "إنستغرام", facebook: "فيسبوك", snapchat: "سناب شات", x: "X", whatsapp: "واتساب" };
const SOURCES = [...Object.keys(CHANNELS), "direct"];
const AGENTS = [["strategist", "الاستراتيجي"], ["writer", "الكاتب"], ["director", "المخرج"], ["auditor", "المراجع"], ["publisher", "الناشر"], ["analyst", "المحلل"]];
const KINDS = { academy: "أكاديمية التداول", product: "منتجات المتجر" };
const DAY = 86_400_000, WRITER_PATIENCE = 30 * 60_000, WAITING = 3;

const digits = text => (String(text).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).match(/\d+(?:[.,]\d+)*/g) ?? []);
// A model may reword a product ad, but it may not bring a number that is not in the approved text.
const newNumber = (topic, text) => { const known = digits(`${topic.body} ${topic.shows}`); return digits(text).find(n => !known.includes(n)); };
const check = (topic, text) => checkClaims(text, { needNotice: true, shop: topic.kind === "product" });

class AdError extends Error { constructor(status, message) { super(message); this.status = status; } }

function createAdTeam(db, { runtime, publisher, siteUrl, clock = Date.now, intervalMs = 60_000 } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS academy_ads (id INTEGER PRIMARY KEY, topic TEXT NOT NULL, caption TEXT NOT NULL, status TEXT NOT NULL, task TEXT, trail TEXT NOT NULL, posts TEXT NOT NULL, created_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS academy_visits (day TEXT NOT NULL, source TEXT NOT NULL, event TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day, source, event));
        CREATE TABLE IF NOT EXISTS academy_ad_settings (id INTEGER PRIMARY KEY CHECK(id=1), automatic INTEGER NOT NULL, last_day TEXT)`);
    db.prepare("INSERT OR IGNORE INTO academy_ad_settings VALUES (1,0,NULL)").run();
    const day = () => new Date(clock() + 3 * 3_600_000).toISOString().slice(0, 10);
    const get = id => { const row = db.prepare("SELECT * FROM academy_ads WHERE id=?").get(Number(id)); return row && { ...row, trail: JSON.parse(row.trail), posts: JSON.parse(row.posts) }; };
    const save = ad => db.prepare("UPDATE academy_ads SET caption=?,status=?,task=?,trail=?,posts=? WHERE id=?").run(ad.caption, ad.status, ad.task, JSON.stringify(ad.trail), JSON.stringify(ad.posts), ad.id);
    const topicOf = ad => TOPICS.find(topic => topic.id === ad.topic);
    // A restart in the middle of a post: it may have gone out, so it is never sent again by itself.
    for (const { id } of db.prepare("SELECT id FROM academy_ads WHERE posts LIKE '%\"sending\"%'").all()) {
        const ad = get(id); for (const post of Object.values(ad.posts)) if (post.state === "sending") post.state = "uncertain"; save(ad);
    }

    function visit(source, event) {
        if (!["visit", "lesson"].includes(event)) return;
        db.prepare("INSERT INTO academy_visits VALUES (?,?,?,1) ON CONFLICT(day,source,event) DO UPDATE SET n=n+1").run(day(), SOURCES.includes(source) ? source : "direct", event);
    }
    const visits = () => db.prepare("SELECT source, SUM(n*(event='visit')) AS visits, SUM(n*(event='lesson')) AS lessons FROM academy_visits WHERE day>? GROUP BY source ORDER BY visits DESC")
        .all(new Date(clock() - 7 * DAY + 3 * 3_600_000).toISOString().slice(0, 10));

    function create(kind) {
        if (kind !== undefined && !Object.hasOwn(KINDS, kind)) throw new AdError(400, "نوع الإعلان غير معروف.");
        // The owner's business is products only; an academy ad is made only when he picks it.
        const pool = TOPICS.filter(topic => topic.kind === (kind ?? "product"));
        if (db.prepare("SELECT COUNT(*) AS n FROM academy_ads WHERE status IN ('writing','review')").get().n >= WAITING) throw new AdError(409, "ثلاثة إعلانات تنتظر قرارك. احسم واحدًا منها أولًا.");
        const last = Object.fromEntries(db.prepare("SELECT topic, MAX(id) AS id FROM academy_ads GROUP BY topic").all().map(row => [row.topic, row.id]));
        const topic = pool.reduce((best, item) => ((last[item.id] ?? 0) < (last[best.id] ?? 0) ? item : best)), best = visits().find(row => row.source !== "direct" && row.visits > 0);
        const trail = [["analyst", best ? `أكثر الزوار هذا الأسبوع من ${CHANNELS[best.source]}: ${best.visits}.` : "لا زوار من المنصات بعد، فلا رقم أبني عليه."],
            ["strategist", `اخترت «${topic.title}»: ${last[topic.id] ? "أقدم فكرة استخدمناها" : "فكرة لم تُستخدم بعد"}.`], ["director", `الفيديو: ${topic.shows}.`]];
        const owner = runtime?.activeOwnerId();
        const task = owner && runtime.ready() ? runtime.submit(owner, topic.kind === "product" ? productBrief(topic) : [`Write one short Arabic caption (at most 45 words, no hashtags, no emoji, no title) for a vertical film promoting the free room of the MIRACLE trading academy.`,
            `Film: ${topic.shows}.`, `Facts you may use, and no others: ${topic.body.split("\n").slice(0, 2).join(" ")}`,
            "Say plainly that the money is imaginary if you mention trades. No profit, no promise, no recommendation, no urgency. End by inviting the reader to the free room through the link in the profile. Return the caption only."].join("\n")) : null;
        const id = db.prepare("INSERT INTO academy_ads(topic,caption,status,task,trail,posts,created_at) VALUES (?,?,'writing',?,'[]','{}',?)").run(topic.id, topic.caption, task, clock()).lastInsertRowid;
        const ad = get(id); ad.trail = trail;
        if (task) save(ad); else finish(ad, null, "النموذج غير متاح، فاستخدمت النص المعتمد.");
        return id;
    }
    const productBrief = topic => [`Write one short Arabic caption (at most 45 words, no hashtags, no emoji, no title, no link) for a vertical film selling "${topic.product.name}" for ${topic.product.price} SAR.`,
        `Film: ${topic.shows}.`, `Facts you may use, and no others: ${topic.body.replaceAll("\n", " ")}`,
        `Plain Gulf Arabic. No promise of profit or results, no urgency, no scarcity, no customer numbers. End by inviting the reader to write «${topic.word}» in the comments. Return the caption only.`].join("\n");
    function finish(ad, text, why) {
        const topic = topicOf(ad), honest = topic.kind === "product" ? "فحصت النص: لا وعد ولا استعجال ولا رقم جديد." : "فحصت النص: لا وعد بربح، والتنبيه موجود.";
        const clean = typeof text === "string" ? text.trim().replace(/^["«]|["»]$/g, "").trim() : "", full = `${clean}\n${topic.tail}`;
        const ok = clean.length >= 30 && clean.length <= 600 && !/https?:|www\.|[#@*<>]/.test(clean), claims = ok ? check(topic, full) : null;
        const extra = claims && topic.kind === "product" ? newNumber(topic, clean) : undefined;
        if (extra !== undefined) claims.problems.unshift({ reason: `رقم غير موجود في بيانات المنتج (${extra})` });
        if (claims && !claims.problems.length) { ad.caption = full; ad.trail.push(["writer", "كتبت نصًا جديدًا لهذا الفيديو."], ["auditor", honest]); }
        else {
            if (claims) ad.trail.push(["writer", "كتبت نصًا جديدًا."], ["auditor", `أوقفته: ${claims.problems[0].reason}. عدنا إلى النص المعتمد.`]);
            else ad.trail.push(["writer", why ?? "لم يصلح النص الجديد، فاستخدمت النص المعتمد."], ["auditor", honest]);
        }
        ad.trail.push(["publisher", "أنتظر موافقتك قبل النشر."]); ad.status = "review"; ad.task = null; save(ad);
    }
    function collect() {
        for (const { id } of db.prepare("SELECT id FROM academy_ads WHERE status='writing'").all()) {
            const ad = get(id), result = runtime?.result(runtime.activeOwnerId(), ad.task);
            if (result?.status === "completed") finish(ad, result.text);
            else if (!result || result.status === "failed" || clock() - ad.created_at > WRITER_PATIENCE) finish(ad, null, "لم يصل نص من النموذج، فاستخدمت النص المعتمد.");
        }
    }
    function tick() {
        collect();
        const set = db.prepare("SELECT * FROM academy_ad_settings").get();
        if (!set.automatic || set.last_day === day()) return;
        try { create(); } catch (error) { if (!(error instanceof AdError)) throw error; }
        db.prepare("UPDATE academy_ad_settings SET last_day=?").run(day());
    }
    const site = (() => { try { const url = new URL(siteUrl); return url.protocol === "https:" ? url.origin : null; } catch { return null; } })();
    async function post(id, channel) {
        const start = get(id);
        let state;
        try { state = { state: "posted", ref: String(await publisher.publish(channel, { film: `${site}/academy/media/${topicOf(start).film}`, caption: start.caption }) ?? "").slice(0, 80) }; }
        catch (error) { state = { state: error.uncertain ? "uncertain" : "failed", error: String(error.message).slice(0, 120) }; }
        const ad = get(id); ad.posts[channel] = { ...state, at: clock() }; save(ad);
    }
    const automatic = () => (site ? publisher?.channels() ?? [] : []);

    // The approval names the text the owner read. If it changed since, the approval does not count.
    function decide(id, { approve, caption, channels = [] }) {
        const ad = get(id);
        if (!ad || ad.status !== "review") throw new AdError(404, "الإعلان غير موجود أو حُسم من قبل.");
        if (approve !== true) { ad.status = "rejected"; ad.trail.push(["publisher", "رفضته، فلن يُنشر."]); save(ad); return { pending: null }; }
        if (typeof caption !== "string" || caption.length > 2000 || !Array.isArray(channels) || channels.some(c => !automatic().includes(c))) throw new AdError(400, "راجع النص والقنوات.");
        const topic = topicOf(ad), academy = topic?.kind !== "product", claims = check(topic ?? {}, caption);
        if (!caption.trim() || (academy && !claims.trading) || claims.verdict === "BLOCK") throw new AdError(422, claims.problems.length ? "أوقف المراجع النص: " + claims.problems.map(p => `${p.reason}. ${p.fix}`).join(" ") : academy ? "اذكر في النص أنه عن تعلم التداول." : "النص فارغ.");
        ad.caption = caption.trim(); ad.status = "approved"; for (const c of new Set(channels)) ad.posts[c] = { state: "sending", at: clock() };
        ad.trail.push(["publisher", channels.length ? `وافقتَ، وأنشر الآن في ${[...new Set(channels)].map(c => CHANNELS[c]).join(" و")}.` : "وافقتَ. انشره من جوالك بزر المشاركة."]); save(ad);
        return { pending: Promise.all([...new Set(channels)].map(c => post(ad.id, c))) };
    }
    function shared(id, channel) {
        const ad = get(id);
        if (!ad || ad.status !== "approved" || !Object.hasOwn(CHANNELS, channel) || ["sending", "posted"].includes(ad.posts[channel]?.state)) throw new AdError(404, "تعذّر تسجيل النشر.");
        ad.posts[channel] = { state: "shared", at: clock() }; save(ad);
    }
    const view = () => ({ agents: AGENTS, kinds: KINDS, channels: CHANNELS, connected: automatic(), writer: Boolean(runtime?.ready()), automatic: Boolean(db.prepare("SELECT automatic FROM academy_ad_settings").get().automatic), visits: visits(),
        ads: db.prepare("SELECT id FROM academy_ads ORDER BY id DESC LIMIT 20").all().map(({ id }) => { const { task: _task, ...ad } = get(id), topic = topicOf(ad); return { ...ad, title: topic?.title ?? ad.topic, kind: topic?.kind ?? "academy", product: topic?.product ?? null, film: topic && `/academy/media/${topic.film}` }; }) });
    const timer = setInterval(() => { try { tick(); } catch (error) { console.error("Ad team could not finish its round:", error.message); } }, intervalMs); timer.unref();
    return { create, tick, decide, shared, visit, view, setAutomatic: on => db.prepare("UPDATE academy_ad_settings SET automatic=?").run(Number(on)), close: () => clearInterval(timer) };
}
module.exports = { createAdTeam, AdError, AGENTS, CHANNELS };
