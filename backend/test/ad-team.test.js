"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs"), path = require("node:path");
const Database = require("better-sqlite3");
const express = require("express");
const { createAdTeam, AdError } = require("../services/adTeam");
const { createAdPublisher } = require("../services/adPublisher");
const { TOPICS } = require("../services/adLibrary");
const { checkClaims } = require("../services/claimCheck");
const SITE = "https://miracle.example";

function team(t, options = {}) {
    const db = new Database(":memory:"), ads = createAdTeam(db, { siteUrl: SITE, ...options }); t.after(() => { ads.close(); db.close(); });
    return { db, ads, first: () => ads.view().ads[0] };
}
const writer = text => ({ activeOwnerId: () => 1, ready: () => true, submit: () => "task", result: () => text === undefined ? { status: "running" } : { status: "completed", text } });

test("every film in the library exists and its caption passes the honest auditor", () => {
    for (const topic of TOPICS) {
        const product = topic.kind === "product";
        assert.equal(checkClaims(topic.caption).trading, !product, topic.id); assert.deepEqual(checkClaims(topic.caption, { shop: product }).problems, [], topic.id);
        if (product) { assert.match(topic.product.url, /^https:\/\//); assert.ok(topic.caption.includes(String(topic.product.price))); }
        assert.ok(fs.statSync(path.join(__dirname, "../public/academy/media", topic.film)).size > 100_000, topic.film);
    }
});

test("the team works without a model, uses every idea before repeating one, and keeps at most three waiting", t => {
    const { ads, first } = team(t), used = [], products = TOPICS.filter(topic => topic.kind === "product");
    for (let i = 0; i < products.length; i++) { const id = ads.create(); assert.equal(first().status, "review"); used.push(first().topic); ads.decide(id, { approve: false }); }
    assert.deepEqual([...used].sort(), products.map(x => x.id).sort(), "products only unless the owner asks for the academy");
    ads.create(); assert.equal(first().topic, used[0]); ads.create(); ads.create();
    assert.throws(() => ads.create(), error => error instanceof AdError && error.status === 409);
});

test("a caption from the model is used only when the auditor passes it", t => {
    const good = team(t, { runtime: writer("غرفة يتدرب فيها وكلاء ذكاء اصطناعي على التداول بمال وهمي. ادخلها مجانًا من الرابط في الصفحة.") });
    good.ads.create("academy"); assert.equal(good.first().status, "writing"); good.ads.tick();
    assert.match(good.first().caption, /^غرفة يتدرب[\s\S]*خسارة رأس المال/);
    const bad = team(t, { runtime: writer("تعلم التداول معنا وحقق أرباحًا مضمونة كل يوم، الرابط في الصفحة.") });
    bad.ads.create("academy"); bad.ads.tick();
    assert.equal(bad.first().caption, TOPICS[0].caption); assert.match(JSON.stringify(bad.first().trail), /أوقفته/);
    let now = Date.now(); const slow = team(t, { runtime: writer(undefined), clock: () => now });
    slow.ads.create("academy"); slow.ads.tick(); assert.equal(slow.first().status, "writing"); now += 31 * 60_000; slow.ads.tick(); assert.equal(slow.first().status, "review");
});

test("nothing is posted before approval, and the approved text is what goes out", async t => {
    const sent = [], publisher = { channels: () => ["instagram", "facebook"], publish: async (channel, post) => { sent.push([channel, post]); if (channel === "facebook") throw Object.assign(new Error("Meta 500"), { uncertain: true }); return "77"; } };
    const { ads, first } = team(t, { publisher }), id = ads.create("academy"); ads.setAutomatic(true); ads.tick(); ads.tick();
    assert.equal(sent.length, 0); assert.equal(ads.view().ads.length, 2, "one ad a day");
    assert.throws(() => ads.decide(id, { approve: true, caption: "تداول معنا واربح 500 يوميًا", channels: ["instagram"] }), error => error.status === 422);
    assert.throws(() => ads.decide(id, { approve: true, caption: TOPICS[0].caption, channels: ["tiktok"] }), error => error.status === 400);
    assert.equal(sent.length, 0);
    const caption = TOPICS[0].caption + "\n#السعودية"; await ads.decide(id, { approve: true, caption, channels: ["instagram", "facebook", "instagram"] }).pending;
    assert.deepEqual(sent.map(x => x[0]), ["instagram", "facebook"]); assert.equal(sent[0][1].caption, caption); assert.equal(sent[0][1].film, `${SITE}/academy/media/${TOPICS[0].film}`);
    const ad = ads.view().ads.find(x => x.id === Number(id)); assert.equal(ad.posts.instagram.state, "posted"); assert.equal(ad.posts.facebook.state, "uncertain");
    assert.throws(() => ads.decide(id, { approve: true, caption, channels: ["instagram"] }), error => error.status === 404); assert.throws(() => ads.shared(id, "instagram"));
    ads.shared(id, "tiktok"); assert.equal(ads.view().ads.find(x => x.id === Number(id)).posts.tiktok.state, "shared"); assert.ok(first());
});

test("a restart never repeats a post that was under way", t => {
    const { db, ads } = team(t, { publisher: { channels: () => ["instagram"], publish: () => new Promise(() => {}) } }), id = ads.create("academy");
    ads.decide(id, { approve: true, caption: TOPICS[0].caption, channels: ["instagram"] });
    const again = createAdTeam(db, { siteUrl: SITE }); t.after(() => again.close());
    assert.equal(again.view().ads[0].posts.instagram.state, "uncertain");
});

test("the Meta publisher is off by default, waits for the film and marks a lost answer as uncertain", async () => {
    assert.deepEqual(createAdPublisher({ env: { NEXUS_META_PAGE_TOKEN: "t", NEXUS_INSTAGRAM_ACCOUNT_ID: "1784100000" } }).channels(), []);
    const env = { NEXUS_AD_PUBLISHING: "true", NEXUS_META_PAGE_TOKEN: "secret", NEXUS_INSTAGRAM_ACCOUNT_ID: "1784100000" }, calls = []; let states = ["IN_PROGRESS", "FINISHED"], lost = false;
    const fetch = async (url, options) => { calls.push([options.method, url]); assert.ok(!url.includes("secret"));
        if (url.endsWith("/media_publish")) { if (lost) throw new Error("socket"); return Response.json({ id: "9" }); }
        return Response.json(url.includes("fields=") ? { status_code: states.shift() } : { id: "55" }); };
    const publisher = createAdPublisher({ env, fetch, wait: async () => {} }), post = { film: SITE + "/a.mp4", caption: "x" };
    assert.deepEqual(publisher.channels(), ["instagram"]); assert.equal(await publisher.publish("instagram", post), "9"); assert.equal(calls.length, 4);
    states = ["FINISHED"]; lost = true; await assert.rejects(publisher.publish("instagram", post), error => error.uncertain === true);
    states = ["ERROR"]; await assert.rejects(publisher.publish("instagram", post), error => !error.uncertain);
    assert.throws(() => publisher.publish("facebook", post));
});

test("visits are counted by source only, and the owner's routes need the owner", async t => {
    const { ads, db } = team(t), app = express(); app.use(express.json());
    const academy = { session: () => null, overview: () => ({}), lesson: () => ({}) };
    const routers = require("../routes/academy").createAcademyRouters(academy, { ads, auth: (req, res, next) => { if (req.get("Authorization") !== "Bearer owner") return res.sendStatus(401); req.owner = { id: 1 }; next(); } });
    app.use("/v", routers.visitor); app.use("/o", routers.owner); const server = app.listen(0, "127.0.0.1"); await new Promise(done => server.once("listening", done)); t.after(() => server.close());
    const at = "http://127.0.0.1:" + server.address().port, owner = { Authorization: "Bearer owner", "Content-Type": "application/json" };
    for (const url of ["/v/overview?from=tiktok&visit=1", "/v/overview?from=tiktok", "/v/lessons/a?from=tiktok", "/v/overview?from=%3Cscript%3E&visit=1", "/v/overview?from=x&from=y&visit=1"]) assert.equal((await fetch(at + url)).status, 200);
    assert.deepEqual(ads.view().visits, [{ source: "direct", visits: 2, lessons: 0 }, { source: "tiktok", visits: 1, lessons: 1 }]);
    assert.deepEqual(db.prepare("SELECT name FROM pragma_table_info('academy_visits')").all().map(x => x.name), ["day", "source", "event", "n"]);
    assert.equal((await fetch(at + "/o/ads")).status, 401); assert.equal((await fetch(at + "/o/ads", { method: "POST", headers: owner, body: "{}" })).status, 201);
    const { ads: [ad] } = await (await fetch(at + "/o/ads", { headers: owner })).json(); assert.equal(ad.film, `/academy/media/${ad.topic}.mp4`);
    assert.equal((await fetch(`${at}/o/ads/${ad.id}/decision`, { method: "POST", headers: owner, body: JSON.stringify({ approve: true, caption: ad.caption, channels: [] }) })).status, 200);
    assert.equal((await fetch(`${at}/o/ads/${ad.id}/shared`, { method: "POST", headers: owner, body: JSON.stringify({ channel: "tiktok" }) })).status, 200);
});

test("a product ad is chosen on request, and the owner approves it without any mention of trading", async t => {
    const sent = [], publisher = { channels: () => ["instagram"], publish: async (_channel, post) => { sent.push(post); return "1"; } };
    const { ads, first } = team(t, { publisher }), id = ads.create("product"); assert.equal(first().kind, "product"); assert.equal(first().product.price, 49);
    for (const bad of ["الدليل يحقق لك أرباحًا مضمونة كل شهر", "بقي 5 نسخ فقط من الدليل", "أكثر من 500 عميل اشتروا الدليل", "   ", "تعلم التداول مع الدليل"])
        assert.throws(() => ads.decide(id, { approve: true, caption: bad, channels: [] }), error => error.status === 422, bad);
    await ads.decide(id, { approve: true, caption: first().caption, channels: ["instagram"] }).pending;
    assert.equal(sent[0].film, `${SITE}/academy/media/guide-profit.mp4`); assert.throws(() => ads.create("other"), error => error.status === 400);
    ads.create("academy"); assert.equal(first().kind, "academy");
    assert.throws(() => ads.decide(first().id, { approve: true, caption: "دليل المتجر بـ49 ريالًا", channels: [] }), error => error.status === 422);
});

test("a model may reword a product ad but may not bring a new number", t => {
    const good = team(t, { runtime: writer("بعت بـ100 ريال وبقي لك 10؟ تعلّم الحساب من الدليل بـ49 ريالًا، واكتب «دليل» في التعليقات.") });
    good.ads.create("product"); good.ads.tick(); assert.match(good.first().caption, /تعلّم الحساب/, "10 follows from the approved figures");
    const bad = team(t, { runtime: writer("الدليل الآن بـ29 ريالًا فقط، اكتب «دليل» في التعليقات ونرسل لك الرابط.") });
    bad.ads.create("product"); bad.ads.tick(); assert.match(bad.first().caption, /49/); assert.match(JSON.stringify(bad.first().trail), /رقم غير موجود/);
});
