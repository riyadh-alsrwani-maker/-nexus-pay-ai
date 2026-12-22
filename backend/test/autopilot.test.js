"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const Database = require("better-sqlite3");
const rules = require("../services/profitRules");
const { createAutopilot } = require("../services/autopilot");
const { createAutopilotRouter } = require("../routes/autopilot");
const { createPublisher } = require("../services/storePublisher");
const { createProviders } = require("../agents/providers");

const row = (sku, extra = {}) => ({ sku, name: "منظم مكتب خشبي", category: "المنزل", supplier: "مورد", cost: "60", shipping: "25", stock: "40", weight: "0.5",
    image: "https://cdn.example/a.jpg", url: "https://supplier.example/a", ...extra });
const copy = extra => JSON.stringify({ title: "منظم مكتب خشبي أنيق", intro: "رتّب مكتبك <b>بسهولة</b>.", benefits: ["يجمع أدواتك في مكان واحد"], faq: [], reel: ["مكتب فوضوي"], caption: "رتّب يومك", ...extra });

function setup({ picks = [{ sku: "A1", score: 90, why: "طلب" }], text = copy(), publisher } = {}) {
    const calls = { list: [], hide: [], asked: [] };
    const db = new Database(":memory:");
    const tasks = new Map();
    const runtime = { activeOwnerId: () => 1, ready: () => true,
        submit(_owner, agent, input, options) {
            const id = String(tasks.size + 1);
            calls.asked.push({ agent, input, options });
            tasks.set(id, { status: "completed", text: agent === "ARABIC_COPYWRITER" ? text :
                "نتيجة:\n" + JSON.stringify({ ideas: [{ name: "حقيبة سفر", why: "موسم", source: "javascript:alert(1)" }], picks }) });
            return id;
        },
        result: (_owner, id) => tasks.get(id) };
    const pilot = createAutopilot(db, { runtime, clock: () => Date.parse("2026-12-22T09:00:00Z"), pollMs: 1, publisher: publisher ?? { configured: () => true,
        async list(store, item, visible) { calls.list.push({ store, item, visible }); return { id: "9", url: "https://store.example/9" }; },
        async hide(store, id) { calls.hide.push({ store, id }); } } });
    return { pilot, calls, db };
}

test("prices land inside the 20-30% margin after cost, shipping and fees, or are refused", () => {
    for (const cost of [3, 12, 37, 60, 145, 900]) for (const shipping of [0, 25]) for (const vatPercent of [0, 15]) {
        const s = { ...rules.DEFAULTS, vatPercent }, item = { cost, shipping }, offer = rules.priceFor(item, s);
        assert.ok(offer, cost + "/" + shipping);
        assert.ok(offer.percent >= 20 && offer.percent <= 30, JSON.stringify(offer));
        const net = offer.price / (1 + vatPercent / 100);
        assert.ok(Math.abs(offer.profit - (net - cost - shipping - 1 - offer.price * 0.03)) < 0.011);
    }
    assert.deepEqual(rules.priceFor({ cost: 60, shipping: 25 }, rules.DEFAULTS), { price: 119, profit: 29.43, percent: 24.73 });
    assert.throws(() => rules.cleanSettings({ minMargin: 40 }), RangeError);
    assert.throws(() => rules.cleanSettings({ enabled: "yes" }), RangeError);
});

test("off by default: no research, no listing, and the daily run happens once per Riyadh day", async () => {
    const { pilot, calls } = setup();
    assert.equal(pilot.view(1).settings.enabled, false);
    assert.equal(pilot.tick(), false);
    pilot.update(1, { enabled: true });
    assert.equal((await pilot.tick()).ok, true);
    assert.equal(pilot.tick(), false);
    assert.equal(calls.asked.length, 1); // no catalogue: ideas only
    assert.match(calls.asked[0].input, /No supplier catalogue yet/);
    assert.equal(calls.asked[0].options.webSearch, true);
    assert.equal(pilot.view(1).ideas[0].source, null);
    pilot.close();
});

test("review mode prepares without listing; publish mode lists safe products with code-set price and escaped text", async () => {
    const { pilot, calls } = setup({ picks: [{ sku: "A1", score: 90, why: "طلب", price: 1 }, { sku: "GHOST", score: 99 }, { sku: "A2", score: 20 }] });
    pilot.importRows(1, [row("A1"), row("A2")]);
    pilot.update(1, { enabled: true });
    assert.deepEqual((({ prepared, listed }) => ({ prepared, listed }))(await pilot.start(1)), { prepared: 1, listed: 0 });
    assert.equal(calls.list.length, 0);
    const item = pilot.view(1).items[0];
    assert.equal(item.price, 119);
    assert.equal(await pilot.listItem(1, item.id, true), "published");
    assert.equal(calls.list[0].item.price, 119);
    assert.match(calls.list[0].item.html, /&lt;b&gt;/);

    const auto = setup();
    auto.pilot.importRows(1, [row("A1")]);
    auto.pilot.update(1, { enabled: true, mode: "publish", stores: ["salla", "shopify"] });
    assert.equal((await auto.pilot.start(1)).listed, 1);
    assert.deepEqual(auto.calls.list.map(c => [c.store, c.visible]), [["salla", true], ["shopify", true]]);
});

test("blocked goods never enter; regulated goods and risky claims wait for the owner even in publish mode", async () => {
    for (const [extra, text] of [[{ name: "عطر عود فاخر" }, copy()], [{}, copy({ intro: "يعالج آلام الظهر" })]]) {
        const { pilot, calls } = setup({ text });
        pilot.importRows(1, [row("A1", extra)]);
        pilot.update(1, { enabled: true, mode: "publish" });
        await pilot.start(1);
        assert.equal(calls.list.length, 0);
        assert.equal(pilot.view(1).items[0].status, "review");
        assert.ok(pilot.view(1).items[0].note);
    }
    const { pilot } = setup();
    pilot.importRows(1, [row("A1", { name: "حبوب تخسيس سريعة" }), row("A2", { image: "http://x.example/a.jpg" }), row("A3", { stock: "1" })]);
    assert.equal(pilot.view(1).catalogue.sellable, 0);
    assert.deepEqual(pilot.importRows(1, [row("A4", { cost: "" }), row("A5", { shipping: "" })]).rejected.map(r => r.field), ["cost", "shipping"]);
});

test("a cost rise or empty supplier stock hides a live product, and listing re-checks the margin", async () => {
    const { pilot, calls } = setup();
    pilot.importRows(1, [row("A1")]);
    pilot.update(1, { enabled: true, mode: "publish" });
    await pilot.start(1);
    pilot.importRows(1, [row("A1", { cost: "80" })]);
    await pilot.protect(1);
    assert.deepEqual(calls.hide, [{ store: "salla", id: "9" }]);
    const item = pilot.view(1).items[0];
    assert.equal(item.status, "hidden");
    await assert.rejects(pilot.listItem(1, item.id, true), /الهامش/);
    await assert.rejects(pilot.listItem(2, item.id, true), /غير موجود/);
});

test("publisher updates an existing SKU instead of duplicating, upserts Shopify by handle and hides secrets in errors", async () => {
    const seen = [];
    const env = { NEXUS_SALLA_ACCESS_TOKEN: "salla-secret", NEXUS_SHOPIFY_SHOP: "demo.myshopify.com", NEXUS_SHOPIFY_CLIENT_ID: "id", NEXUS_SHOPIFY_CLIENT_SECRET: "shop-secret" };
    let sallaList = [], fail = false;
    const reply = body => new Response(JSON.stringify(body), { status: 200 });
    const publisher = createPublisher({ env, fetchImpl: async (url, options) => {
        const body = options.body && JSON.parse(options.body);
        seen.push({ url, method: options.method, body });
        if (fail) return new Response("salla-secret", { status: 401 });
        if (url.includes("salla")) return options.method === "GET" ? reply({ data: sallaList }) : reply({ data: { id: 5, urls: { customer: "https://salla.sa/x/p5" } } });
        if (url.endsWith("/access_token")) return reply({ access_token: "t", expires_in: 86399 });
        if (body.query.includes("currencyCode")) return reply({ data: { shop: { currencyCode: "SAR" } } });
        if (body.query.includes("productSet(")) return reply({ data: { productSet: { product: { id: "gid://shopify/Product/1" }, userErrors: [] } } });
        if (body.query.includes("publications(")) return reply({ data: { publications: { nodes: [{ id: "pub", name: "Online Store" }] } } });
        return reply({ data: { publishablePublish: { userErrors: [] } } });
    } });
    const item = { sku: "A-1", title: "منتج", html: "<p>x</p>", price: 119, cost: 60, stock: 40, weight: 0.5, image: "https://cdn.example/a.jpg" };
    await publisher.list("salla", item, false);
    assert.equal(seen[1].method, "POST");
    assert.equal(seen[1].body.status, "hidden");
    sallaList = [{ id: 44, sku: "A-10" }, { id: 5, sku: "A-1" }];
    await publisher.list("salla", item, true);
    assert.equal(seen[3].method, "PUT");
    assert.match(seen[3].url, /\/products\/5$/);
    assert.equal(seen[3].body.status, "sale");
    await publisher.list("shopify", item, true);
    const set = seen.find(call => call.body?.query?.includes("productSet("));
    assert.deepEqual(set.body.variables.identifier, { handle: "miracle-a-1" });
    assert.equal(set.body.variables.input.status, "ACTIVE");
    fail = true;
    await assert.rejects(publisher.list("salla", item, true), error => !/secret/.test(error.message) && /رمز الربط/.test(error.message));
    assert.equal(createPublisher({ env: {} }).configured("salla"), false);
});

test("anthropic research request carries web search and joins cited text blocks into valid JSON", async () => {
    let sent;
    const providers = createProviders({ env: { NEXUS_AI_ANTHROPIC_URL: "https://api.example/v1/messages", NEXUS_AI_ANTHROPIC_MODEL: "m", NEXUS_AI_ANTHROPIC_API_KEY: "k" },
        fetchImpl: async (_url, options) => { sent = JSON.parse(options.body); return new Response(JSON.stringify({ content: [{ type: "text", text: "{\"a\":\"x" }, { type: "web_search_tool_result", content: [] }, { type: "text", text: "y\"}" }] })); } });
    assert.deepEqual(JSON.parse(await providers.anthropic.generate("p", { webSearch: true })), { a: "xy" });
    assert.equal(sent.tools[0].name, "web_search");
    await providers.anthropic.generate("p");
    assert.equal(sent.tools, undefined);
});

test("routes need the owner's switch and supplier permission", async t => {
    const { pilot } = setup();
    const app = express();
    app.use(express.json());
    app.use("/a", createAutopilotRouter(pilot, { auth: (req, _res, next) => { req.owner = { id: 1 }; next(); } }));
    const server = http.createServer(app).listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(() => { server.close(); pilot.close(); });
    const post = (path, body) => fetch(`http://127.0.0.1:${server.address().port}/a${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await post("/run", {})).status, 409);
    assert.equal((await post("/import", { rows: [row("A1")] })).status, 400);
    assert.equal((await post("/import", { rows: [row("A1")], permission: true })).status, 200);
    assert.equal((await post("/settings", { mode: "everything" })).status, 400);
    assert.equal((await post("/settings", { enabled: true })).status, 200);
    assert.equal((await post("/items/none/publish", {})).status, 422);
    assert.equal((await post("/run", {})).status, 202);
});
