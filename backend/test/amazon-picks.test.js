"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const Database = require("better-sqlite3");
const { createAmazonPicks, asinFrom, STALE } = require("../services/amazonPicks");
const { createAmazonPicksRouter } = require("../routes/amazonPicks");

const code = n => "B0" + String(n).padStart(8, "0");
const pick = (n, extra = {}) => ({ url: `https://www.amazon.sa/-/en/Item/dp/${code(n)}?ref=x`, name: "Travel organiser " + n, theme: "travel", why: "useful", ...extra });
const text = (n, extra = {}) => ({ asin: code(n), title: "منظم سفر " + n, body: "منظم يساعدك على ترتيب حقيبتك قبل الرحلة، ويناسب من يسافر كثيرًا ويريد الوصول إلى أغراضه بسرعة.", points: ["تأكد من المقاس"], post: "رتّب حقيبتك قبل الرحلة", ...extra });

function setup({ picks = [1, 2, 3, 4].map(n => pick(n)), decide = () => "approve", write = n => text(n), gate = true } = {}) {
    const asked = [], tasks = new Map(), say = { now: Date.parse("2026-12-24T00:00:00Z"), gate, picks };
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent, input, options) {
        assert.ok(input.length <= 4000);
        asked.push({ agent, input, options });
        const codes = [...new Set([...input.matchAll(/^(B0\d{8}) \|/gm)].map(match => match[1]))], number = asin => Number(asin.slice(2)), id = String(tasks.size + 1);
        tasks.set(id, { status: "completed", text: JSON.stringify(agent === "OPPORTUNITY_SCOUT" ? { picks: say.picks } :
            agent === "OFFER_PRICING_ANALYST" ? { decisions: codes.map(asin => ({ asin, decision: decide(number(asin)), reason: "سبب" })) } : { items: codes.map(asin => write(number(asin))) }) });
        return id;
    } };
    const service = createAmazonPicks(new Database(":memory:"), { runtime, gate: () => say.gate, clock: () => say.now, pollMs: 1 });
    return { service, asked, say };
}

test("only a real amazon.sa product address is accepted, and its code must match", () => {
    assert.equal(asinFrom(pick(7)), code(7));
    assert.equal(asinFrom({ url: "https://www.amazon.sa/dp/" + code(7), asin: code(7) }), code(7));
    for (const url of ["https://www.amazon.com/dp/" + code(7), "http://www.amazon.sa/dp/" + code(7), "https://amazon.sa.evil.example/dp/" + code(7), "https://www.amazon.sa/dp/short", "https://www.amazon.sa/s?k=bag", "x", undefined])
        assert.equal(asinFrom({ url }), null, url);
    assert.equal(asinFrom({ url: "https://www.amazon.sa/dp/" + code(7), asin: code(8) }), null);
});

test("a cycle finds, the council decides, and only checked, honest texts reach the page", async () => {
    const { service, asked } = setup({ picks: [pick(1), pick(1), pick(2), pick(3), pick(4), pick(5, { url: "https://evil.example/dp/" + code(5) }), pick(6, { name: "Vape kit" })],
        decide: n => n === 2 ? "reject" : "approve", write: n => text(n, n === 3 ? { body: text(3).body + " بسعر 99 ريال" } : n === 4 ? { title: "<script>x</script> منظم" } : {}) });
    const result = await service.start(1);
    assert.deepEqual([result.ok, result.found, result.added, result.refused], [true, 4, 2, 1]);
    assert.deepEqual(asked.map(call => [call.agent, call.options.webSearch]), [["OPPORTUNITY_SCOUT", true], ["OFFER_PRICING_ANALYST", true], ["ARABIC_COPYWRITER", false]]);
    const page = service.page();
    assert.ok(page.includes("https://www.amazon.sa/dp/" + code(1)) && page.includes(code(4)));
    assert.ok(!page.includes(code(2)) && !page.includes(code(3)) && !page.includes("<script>"));
    assert.ok(!page.includes("نكسب عمولة")); // no tag, no commission, nothing to disclose
    service.close();
});

test("the tag goes on every link with the disclosure, and the owner can hide a pick", async () => {
    const { service } = setup();
    await service.start(1);
    assert.throws(() => service.update(1, { tag: "bad tag" }), RangeError);
    service.update(1, { tag: "miracle-21" });
    const page = service.page();
    assert.equal(page.match(/\?tag=miracle-21/g).length, 4);
    assert.match(page, /نكسب عمولة/);
    assert.match(page, /rel="sponsored nofollow noopener"/);
    const item = service.view(1).items[0];
    service.setStatus(1, item.id, "hidden");
    assert.ok(!service.page().includes(item.asin));
    assert.throws(() => service.setStatus(2, item.id, "live"), /غير موجود/);
    service.close();
});

test("it runs by itself every four hours, never repeats a product, and stops with the main switch", async () => {
    const { service, asked, say } = setup();
    assert.equal((await service.tick()).added, 4);
    assert.equal(service.tick(), false);
    say.now += 4 * 3_600_000;
    assert.deepEqual((({ found, added }) => ({ found, added }))(await service.tick()), { found: 0, added: 0 });
    const themes = asked.filter(call => call.agent === "OPPORTUNITY_SCOUT").map(call => /Themes: ([^.]+)/.exec(call.input)[1]);
    assert.notEqual(themes[0], themes[1]);
    say.now += 4 * 3_600_000; say.gate = false;
    assert.equal(service.tick(), false);
    say.gate = true; service.update(1, { enabled: false });
    assert.equal(service.tick(), false);
    service.close();
});

test("stale or untrue claims are recognised", () => {
    for (const bad of ["بسعر 99 ريال", "خصم كبير", "تقييم عالٍ", "جرّبناه وأعجبنا", "جربناه", "شحن مجاني", "20% off", "5 stars", "٩٩ ريال"]) assert.ok(STALE.test(bad), bad);
    for (const good of ["منظم من 3 قطع يناسب السفر", "تأكد من المقاس 40 سم", "اختر اللون المناسب"]) assert.ok(!STALE.test(good), good);
});

test("the owner routes guard the switch, the tag and unknown actions", async t => {
    const { service, say } = setup();
    const app = express(); app.use(express.json());
    app.use("/a", createAmazonPicksRouter(service, { auth: (req, _res, next) => { req.owner = { id: 1 }; next(); } }));
    const server = http.createServer(app).listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(() => { server.close(); service.close(); });
    const post = (path, body = {}) => fetch(`http://127.0.0.1:${server.address().port}/a${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    say.gate = false; assert.equal((await post("/run")).status, 409);
    say.gate = true; assert.equal((await post("/run")).status, 202);
    assert.equal((await post("/settings", { tag: "x y" })).status, 400);
    assert.equal((await (await post("/settings", { tag: "miracle-21" })).json()).tag, "miracle-21");
    assert.equal((await post("/items/none/hide")).status, 422);
    assert.equal((await post("/items/none/delete")).status, 400);
});
