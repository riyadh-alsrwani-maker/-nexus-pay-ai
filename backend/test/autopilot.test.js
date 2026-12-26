"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const Database = require("better-sqlite3");
const rules = require("../services/profitRules");
const { createAutopilot } = require("../services/autopilot");
const { createAutopilotRouter } = require("../routes/autopilot");
const { createPublisher, PublishError } = require("../services/storePublisher");
const { SupplierError } = require("../services/cjSupplier");
const { createProviders } = require("../agents/providers");

const row = (sku, extra = {}) => ({ sku, name: "منظم مكتب خشبي", category: "المنزل", supplier: "مورد", cost: "60", shipping: "25", stock: "40", weight: "0.5",
    image: "https://cdn.example/a.jpg", url: "https://supplier.example/a", ...extra });
const copy = extra => JSON.stringify({ title: "منظم مكتب خشبي أنيق", intro: "رتّب مكتبك <b>بسهولة</b>.", benefits: ["يجمع أدواتك في مكان واحد"], faq: [], reel: ["مكتب فوضوي"], caption: "رتّب يومك", ...extra });

const T0 = Date.parse("2026-12-22T09:00:00Z");
const english = JSON.stringify({ title: "Wooden desk organiser", intro: "Tidy your <b>desk</b>.", benefits: ["Holds your tools in one place"], faq: [{ q: "Where does it go?", a: "On a desk." }, { q: "When does it arrive?", a: "[to be confirmed]" }] });
function setup({ picks = [{ sku: "A1", score: 90, why: "طلب" }], text = copy(), publisher, verdict = { decision: "approve", reason: "سعر مناسب وسهل البيع" }, supplier } = {}) {
    const say = { verdict, now: T0 };
    const calls = { list: [], hide: [], asked: [] };
    const db = new Database(":memory:");
    const tasks = new Map();
    const runtime = { activeOwnerId: () => 1, ready: () => true,
        submit(_owner, agent, input, options) {
            const id = String(tasks.size + 1);
            calls.asked.push({ agent, input, options });
            tasks.set(id, { status: "completed", text: agent === "ARABIC_COPYWRITER" ? (input.startsWith("Write the English") ? english : text) : agent === "OFFER_PRICING_ANALYST" ? JSON.stringify(say.verdict) :
                "نتيجة:\n" + JSON.stringify({ ideas: [{ name: "حقيبة سفر", why: "موسم", source: "javascript:alert(1)" }], picks }) });
            return id;
        },
        result: (_owner, id) => tasks.get(id) };
    const pilot = createAutopilot(db, { runtime, supplier, clock: () => say.now, pollMs: 1, publisher: publisher ?? { configured: () => true,
        async list(store, item, visible) { calls.list.push({ store, item, visible }); return { id: "9", url: "https://store.example/9" }; },
        async hide(store, id) { calls.hide.push({ store, id }); } } });
    return { pilot, calls, db, say, runtime };
}

test("prices keep the smallest margin and at least 5 riyals of profit after cost, shipping and fees", () => {
    for (const cost of [3, 12, 37, 60, 145, 900]) for (const shipping of [0, 25]) for (const vatPercent of [0, 15]) {
        const s = { ...rules.DEFAULTS, vatPercent }, item = { cost, shipping }, offer = rules.priceFor(item, s);
        assert.ok(offer, cost + "/" + shipping);
        assert.ok(offer.percent >= 10 && offer.profit >= 5 && (offer.percent <= 30 || offer.profit <= 8), JSON.stringify(offer));
        assert.ok(offer.price >= rules.floorPrice(item, s));
        const net = offer.price / (1 + vatPercent / 100);
        assert.ok(Math.abs(offer.profit - (net - cost - shipping - 1 - offer.price * 0.03)) < 0.011);
    }
    assert.deepEqual(rules.priceFor({ cost: 60, shipping: 25 }, rules.DEFAULTS), { price: 104, profit: 14.88, percent: 14.31 });
    assert.deepEqual(rules.priceFor({ cost: 4, shipping: 12 }, rules.DEFAULTS), { price: 24, profit: 6.28, percent: 26.17 });
    assert.throws(() => rules.cleanSettings({ minMargin: 40 }), RangeError);
    assert.throws(() => rules.cleanSettings({ enabled: "yes" }), RangeError);
});

test("off by default: no research, no listing, and cycles repeat day and night at the owner's interval", async () => {
    const { pilot, calls, say } = setup();
    assert.equal(pilot.view(1).settings.enabled, false);
    assert.equal(pilot.tick(), false);
    pilot.update(1, { enabled: true });
    assert.equal((await pilot.tick()).ok, true);
    assert.equal(pilot.tick(), false);
    assert.equal(calls.asked.length, 1); // no catalogue: ideas only
    assert.match(calls.asked[0].input, /No supplier catalogue yet/);
    assert.equal(calls.asked[0].options.webSearch, true);
    assert.equal(pilot.view(1).ideas[0].source, null);
    assert.equal(pilot.view(1).nextRun, new Date(T0 + 4 * 3_600_000).toISOString());
    say.now += 4 * 3_600_000 - 1; assert.equal(pilot.tick(), false);
    say.now += 1; assert.equal((await pilot.tick()).ok, true);
    pilot.update(1, { everyHours: 2 }); say.now += 2 * 3_600_000; assert.equal((await pilot.tick()).ok, true);
    pilot.close();
});

test("review mode prepares without listing; publish mode lists safe products with code-set price and escaped text", async () => {
    const { pilot, calls } = setup({ picks: [{ sku: "A1", score: 90, why: "طلب", price: 1 }, { sku: "GHOST", score: 99 }, { sku: "A2", score: 20 }] });
    pilot.importRows(1, [row("A1"), row("A2")]);
    pilot.update(1, { enabled: true });
    assert.deepEqual((({ prepared, listed }) => ({ prepared, listed }))(await pilot.start(1)), { prepared: 1, listed: 0 });
    assert.equal(calls.list.length, 0);
    const item = pilot.view(1).items[0];
    assert.equal(item.price, 104);
    assert.equal(await pilot.listItem(1, item.id, true), "published");
    assert.equal(calls.list[0].item.price, 104);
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
        if (extra.name) assert.ok(!calls.asked.some(c => c.agent === "OFFER_PRICING_ANALYST")); // the owner decides on licences
    }
    const { pilot } = setup();
    pilot.importRows(1, [row("A1", { name: "حبوب تخسيس سريعة" }), row("A2", { image: "http://x.example/a.jpg" }), row("A3", { stock: "1" })]);
    assert.equal(pilot.view(1).catalogue.sellable, 0);
    assert.deepEqual(pilot.importRows(1, [row("A4", { cost: "" }), row("A5", { shipping: "" })]).rejected.map(r => r.field), ["cost", "shipping"]);
});

test("only what the approval agent accepts is listed; a rejected product costs no page and frees its place", async () => {
    for (const [verdict, status, listed] of [
        [{ decision: "reject", reason: "أغلى من السوق" }, "rejected", 0],
        [{ decision: "hold", reason: "تحقق من الشهادة" }, "review", 0],
        [{ decision: "approve", reason: "جيد", local: 90, source: "https://shop.example/x" }, "rejected", 0], // 104 against a local 90
        [{ decision: "approve", reason: "جيد", local: 100 }, "published", 1], // a local price without a source is not used
        [{ decision: "yes" }, "review", 0], ["ليس JSON", "review", 0]]) {
        const { pilot, calls } = setup({ verdict });
        pilot.importRows(1, [row("A1")]);
        pilot.update(1, { enabled: true, mode: "publish" });
        const result = await pilot.start(1), item = pilot.view(1).items[0];
        assert.equal(result.ok, true); assert.equal(item.status, status, JSON.stringify(verdict)); assert.equal(result.listed, listed); assert.equal(calls.list.length, listed);
        assert.equal(calls.asked.some(c => c.agent === "ARABIC_COPYWRITER"), status !== "rejected");
        if (status === "rejected") await assert.rejects(pilot.listItem(1, item.id, true), /رفض/);
        assert.equal(calls.asked.find(c => c.agent === "OFFER_PRICING_ANALYST").options.webSearch, true);
    }
});

test("the agent may move the price only inside the owner's margin", async () => {
    for (const [price, expected] of [[99, 99], [115, 115], [90, 104], [400, 104], ["x", 104]]) {
        const { pilot, calls } = setup({ verdict: { decision: "approve", reason: "جيد", price } });
        pilot.importRows(1, [row("A1")]);
        pilot.update(1, { enabled: true, mode: "publish" });
        await pilot.start(1);
        const item = pilot.view(1).items[0];
        assert.equal(calls.list[0].item.price, expected); assert.ok(item.margin >= 10 && item.margin <= 30); assert.equal(item.verdict.decision, "approve");
    }
});

test("products prepared earlier are decided next cycle, and approved ones go live once the owner allows publishing", async () => {
    const { pilot, calls, say } = setup({ verdict: "تعذّر" });
    pilot.importRows(1, [row("A1")]);
    pilot.update(1, { enabled: true });
    assert.equal((await pilot.start(1)).undecided, 1);
    say.verdict = { decision: "approve", reason: "جيد" };
    assert.equal((await pilot.start(1)).approved, 1);
    assert.equal(calls.list.length, 0); // review mode: the agent decides, the owner lists
    const asked = () => calls.asked.filter(c => c.agent === "OFFER_PRICING_ANALYST").length, before = asked();
    pilot.update(1, { mode: "publish" });
    assert.equal((await pilot.start(1)).listed, 1);
    assert.equal(asked(), before); // not asked twice
    assert.equal(pilot.view(1).items[0].status, "published");
    await pilot.hideItem(1, pilot.view(1).items[0].id);
    await pilot.start(1);
    assert.equal(calls.list.length, 1); // what the owner hides stays hidden
});

test("the daily number holds across cycles and starts again the next Riyadh day", async () => {
    const { pilot, calls, say } = setup({ picks: ["A1", "A2", "A3"].map(sku => ({ sku, score: 90, why: "طلب" })) });
    pilot.importRows(1, [row("A1"), row("A2"), row("A3")]);
    pilot.update(1, { enabled: true, mode: "publish", dailyLimit: 2 });
    assert.equal((await pilot.start(1)).listed, 2);
    const asked = calls.asked.length; say.now += 4 * 3_600_000;
    assert.equal((await pilot.start(1)).doneToday, true);
    assert.equal(calls.asked.length, asked); // no paid request once the day's number is reached
    say.now += 9 * 3_600_000; // past midnight in Riyadh
    assert.equal((await pilot.start(1)).listed, 1);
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

test("a paused search turn is continued with its content unchanged, and every step is counted", async () => {
    const bodies = [], reserved = [];
    const paused = [{ type: "text", text: "{\"a\":" }, { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "q" } }];
    const providers = createProviders({ env: { NEXUS_AI_ANTHROPIC_URL: "https://api.example/v1/messages", NEXUS_AI_ANTHROPIC_MODEL: "m", NEXUS_AI_ANTHROPIC_API_KEY: "k" },
        reserveRequest: name => { reserved.push(name); return true; },
        fetchImpl: async (_url, options) => { bodies.push(JSON.parse(options.body)); return new Response(JSON.stringify(bodies.length === 1
            ? { stop_reason: "pause_turn", content: paused } : { stop_reason: "end_turn", content: [{ type: "text", text: "1}" }] })); } });
    assert.equal(await providers.anthropic.generate("p", { webSearch: true }), "{\"a\":1}");
    assert.deepEqual(bodies[1].messages, [{ role: "user", content: "p" }, { role: "assistant", content: paused }]);
    assert.equal(reserved.length, 2);
});

function scouted(answers) {
    const asked = [], tasks = new Map();
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: (_owner, id) => tasks.get(id),
        submit(_owner, agent, input, options) { const id = String(tasks.size + 1); asked.push({ agent, input, options }); tasks.set(id, { status: "completed", text: answers[asked.length - 1] ?? "{\"picks\":[]}" }); return id; } };
    const pilot = createAutopilot(new Database(":memory:"), { runtime, clock: () => T0, pollMs: 1, publisher: { configured: () => false } });
    pilot.importRows(1, [row("A1")]);
    pilot.update(1, { enabled: true });
    return { pilot, asked };
}
const IDEAS = "{\"ideas\":[{\"name\":\"حقيبة\",\"why\":\"سطر\nآخر\",\"source\":\"https://a.example\",\"query\":\"bag\"}],\"picks\":[]}";

test("an answer wrapped in prose with braces and raw line breaks is read without a second request", async () => {
    const { pilot, asked } = scouted(["وجدت {نتائج} كثيرة:\n```json\n" + IDEAS + "\n```\nانتهى {تم}."]);
    assert.equal((await pilot.start(1)).ok, true);
    assert.equal(asked.length, 2); // the research, then the choice from the catalogue
    pilot.close();
});

test("a cut-off answer is rewritten once without a new search; two bad answers stop the cycle", async () => {
    const cut = IDEAS.slice(0, -14), good = scouted([cut, IDEAS]);
    assert.equal((await good.pilot.start(1)).ok, true);
    assert.equal(good.asked.length, 3);
    assert.equal(good.asked[1].options.webSearch, false);
    good.pilot.close();
    const bad = scouted([cut, "لا أستطيع"]), outcome = await bad.pilot.start(1);
    assert.equal(outcome.ok, false);
    assert.match(outcome.message, /غير مكتمل مرتين/);
    assert.equal(bad.asked.length, 2);
    bad.pilot.close();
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

test("when the web names no exact product, the scout chooses from the catalogue without a search and approval still decides", async () => {
    for (const decision of ["approve", "reject"]) {
        const asked = [], tasks = new Map(), listed = [];
        const runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent, input, options) {
            asked.push({ agent, input, options });
            const id = String(tasks.size + 1), scouts = asked.filter(call => call.agent === "OPPORTUNITY_SCOUT").length;
            tasks.set(id, { status: "completed", text: agent === "ARABIC_COPYWRITER" ? copy() : JSON.stringify(agent === "OFFER_PRICING_ANALYST" ? { decision, reason: "سبب" } :
                scouts === 1 ? { ideas: [], picks: [] } : { picks: [{ sku: "A1", score: 80, why: "عملي" }, { sku: "NOPE", score: 99, why: "x" }] }) });
            return id;
        } };
        const pilot = createAutopilot(new Database(":memory:"), { runtime, clock: () => T0, pollMs: 1, publisher: { configured: () => true, async list(_s, item) { listed.push(item.sku); return { id: "9", url: null }; }, async hide() {} } });
        pilot.importRows(1, [row("A1")]);
        pilot.update(1, { enabled: true, mode: "publish" });
        assert.equal((await pilot.start(1)).picked, 1);
        assert.deepEqual(asked.map(call => [call.agent, call.options.webSearch]).slice(0, 3), [["OPPORTUNITY_SCOUT", true], ["OPPORTUNITY_SCOUT", false], ["OFFER_PRICING_ANALYST", true]]);
        assert.ok(asked.every(call => call.input.length <= 4000));
        assert.deepEqual(listed, decision === "approve" ? ["A1"] : []);
        pilot.close();
    }
});

test("a US-warehouse product stays hidden until it is in a shipping profile that covers the US alone", async () => {
    const run = async ({ countries = ["US"], denied = false, linkError = [] } = {}) => {
        const calls = [], env = { NEXUS_SHOPIFY_SHOP: "demo.myshopify.com", NEXUS_SHOPIFY_CLIENT_ID: "id", NEXUS_SHOPIFY_CLIENT_SECRET: "s" };
        const publisher = createPublisher({ env, fetchImpl: async (url, options) => {
            const reply = data => new Response(JSON.stringify(data)), body = options.body && JSON.parse(options.body), q = body?.query ?? "";
            if (url.endsWith("/access_token")) return reply({ access_token: "t", expires_in: 86399 });
            if (q.includes("currencyCode")) return reply({ data: { shop: { currencyCode: "SAR" } } });
            calls.push({ name: /(deliveryProfiles|productSet|deliveryProfileUpdate|productUpdate|publishablePublish|publications)\(/.exec(q)[1], variables: body.variables });
            if (q.includes("deliveryProfiles(")) return reply(denied ? { errors: [{ message: "Access denied" }] } : { data: { deliveryProfiles: { nodes: [{ id: "gp", name: "General", default: true, profileLocationGroups: [] },
                { id: "us", name: "MIRACLE US", default: false, profileLocationGroups: [{ locationGroupZones: { nodes: [{ zone: { countries: countries.map(countryCode => ({ code: { countryCode, restOfWorld: false } })) } }] } }] }] } } });
            if (q.includes("productSet(")) return reply({ data: { productSet: { product: { id: "p", variants: { nodes: [{ id: "v" }] } }, userErrors: [] } } });
            if (q.includes("deliveryProfileUpdate(")) return reply({ data: { deliveryProfileUpdate: { userErrors: linkError } } });
            if (q.includes("productUpdate(")) return reply({ data: { productUpdate: { userErrors: [] } } });
            if (q.includes("publications(")) return reply({ data: { publications: { nodes: [{ id: "pub", name: "Online Store" }] } } });
            return reply({ data: { publishablePublish: { userErrors: [] } } });
        } });
        const item = { sku: "U-1", title: "Clip", html: "<p>x</p>", price: 119, cost: 60, stock: 40, weight: 0.5, image: "https://cdn.example/a.jpg", origin: "US" };
        const error = await publisher.list("shopify", item, true).then(() => null, e => e.message);
        return { calls, error, names: calls.map(call => call.name) };
    };
    const good = await run();
    assert.equal(good.error, null);
    assert.deepEqual(good.names, ["deliveryProfiles", "productSet", "deliveryProfileUpdate", "productUpdate", "publications", "publishablePublish"]);
    assert.equal(good.calls[1].variables.input.status, "DRAFT");
    assert.deepEqual(good.calls[2].variables, { id: "us", profile: { variantsToAssociate: ["v"] } });
    assert.match((await run({ denied: true })).error, /write_shipping/);
    const wide = await run({ countries: ["US", "SA"] });
    assert.deepEqual([/دولًا غير أمريكا/.test(wide.error), wide.names], [true, ["deliveryProfiles"]]);
    const broken = await run({ linkError: [{ message: "x" }] });
    assert.ok(/بقي المنتج مخفيًا/.test(broken.error) && !broken.names.includes("productUpdate"));
});

test("a rejected product gives its place to the next choice, within the day's number and a few checks", async () => {
    const run = async refuse => {
        const asked = [], tasks = new Map(), listed = [], skus = Array.from({ length: 9 }, (_, i) => "P" + i);
        const runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent, input) {
            asked.push(agent);
            const id = String(tasks.size + 1), sku = /Item (P\d)/.exec(input)?.[1];
            tasks.set(id, { status: "completed", text: agent === "ARABIC_COPYWRITER" ? copy() : JSON.stringify(agent === "OFFER_PRICING_ANALYST" ? { decision: refuse.includes(sku) ? "reject" : "approve", reason: "سبب " + sku } :
                asked.filter(a => a === "OPPORTUNITY_SCOUT").length === 1 ? { ideas: [], picks: [{ sku: "P0", score: 95, why: "x" }] } : { picks: skus.map((sku, i) => ({ sku, score: 90 - i, why: "عملي" })) }) });
            return id;
        } };
        const pilot = createAutopilot(new Database(":memory:"), { runtime, clock: () => T0, pollMs: 1, publisher: { configured: () => true, async list(_s, item) { listed.push(item.sku); return { id: item.sku, url: null }; }, async hide() {} } });
        pilot.importRows(1, skus.map(sku => ({ ...row(sku), name: "Item " + sku })));
        pilot.update(1, { enabled: true, mode: "publish", dailyLimit: 2 });
        const result = await pilot.start(1);
        pilot.close();
        return { listed, result, checks: asked.filter(a => a === "OFFER_PRICING_ANALYST").length };
    };
    const some = await run(["P0", "P2"]);
    assert.deepEqual([some.listed, some.checks, some.result.refusals.map(x => x.reason)], [["P1", "P3"], 4, ["سبب P0", "سبب P2"]]);
    const none = await run(["P0", "P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]);
    assert.deepEqual([none.listed.length, none.checks], [0, 6]);
});

test("the first default margins move once to the owner's smaller profit, and margins he chose himself stay", () => {
    const db = new Database(":memory:"), runtime = { activeOwnerId: () => 1, ready: () => true }, publisher = { configured: () => false };
    const open = () => createAutopilot(db, { runtime, publisher });
    open().close();
    const save = (owner, state) => db.prepare("INSERT OR REPLACE INTO autopilot_settings(owner_id,state) VALUES (?,?)").run(owner, JSON.stringify(state));
    save(1, { ...rules.DEFAULTS, minMargin: 20, targetMargin: 25, minProfit: undefined, maxShipDays: 20 });
    save(2, { ...rules.DEFAULTS, minMargin: 22, targetMargin: 28, minProfit: undefined });
    let pilot = open(), pick = owner => { const { minMargin, targetMargin, minProfit, maxShipDays } = pilot.view(owner).settings; return [minMargin, targetMargin, minProfit, maxShipDays]; };
    assert.deepEqual([pick(1), pick(2)], [[10, 15, 5, 20], [22, 28, 5, 12]]);
    pilot.update(1, { minMargin: 20, targetMargin: 25 });
    pilot.close(); pilot = open();
    assert.deepEqual(pick(1), [20, 25, 5, 20]); // his later choice is not touched
    pilot.close();
});

test("a refused Shopify link says what to do and repeats nothing the store sent", async () => {
    const env = { NEXUS_SHOPIFY_SHOP: "demo.myshopify.com", NEXUS_SHOPIFY_CLIENT_ID: "client-id", NEXUS_SHOPIFY_CLIENT_SECRET: "hidden-value" }, ask = body => createPublisher({ env, fetchImpl: async () => new Response(body, { status: 400 }) }).check("shopify");
    for (const [body, wanted] of [['{"error":"app_not_installed"} hidden-value', /غير مثبّت.*ينتهي بـ nt-id/], ['{"error":"shop_not_permitted"}', /ليسا في المؤسسة نفسها/], ['{"error":"application_cannot_be_found"}', /لا يعرف.*ينتهي بـ nt-id/], ['{"error":"invalid_client"}', /غير صحيح/], ["<html>other hidden-value</html>", /HTTP 400/]]) await assert.rejects(ask(body), error => wanted.test(error.message) && !error.message.includes("hidden-value"));
});

test("auto mode never waits for the owner: held and over-claiming products are refused, not published", async () => {
    for (const [extra, options] of [[{}, { verdict: { decision: "hold", reason: "حقوق علامة" } }], [{}, { text: copy({ intro: "يعالج آلام الظهر" }) }]]) {
        const { pilot, calls } = setup(options);
        pilot.importRows(1, [row("A1", extra)]);
        pilot.update(1, { enabled: true, mode: "auto" });
        await pilot.start(1); await pilot.start(1);
        assert.equal(calls.list.length, 0);
        assert.equal(pilot.view(1).items[0].status, "rejected");
        const { note, verdict } = pilot.view(1).items[0]; assert.match(note ?? verdict.reason, /تلقائيًا/);
        pilot.close();
    }
});

test("auto mode publishes in the owner's store when it is ready, in another ready one otherwise, and retries when none is", async () => {
    for (const [broken, used] of [[[], ["shopify"]], [["shopify"], ["salla"]], [["shopify", "salla"], []]]) {
        const listed = [], down = new Set(broken);
        const { pilot } = setup({ publisher: { configured: () => true, async check(store) { if (down.has(store)) throw new Error("down"); }, async hide() {},
            async list(store, item, visible) { listed.push([store, visible, item.images.length]); return { id: "9", url: null }; } } });
        pilot.importRows(1, [row("A1", { images: ["https://a.example/1.jpg", "https://a.example/2.jpg", "https://a.example/3.jpg"] })]);
        pilot.update(1, { enabled: true, mode: "auto", stores: ["shopify"] });
        await pilot.start(1);
        assert.deepEqual(listed, used.map(store => [store, true, 3]));
        if (!used.length) { down.clear(); await pilot.start(1); assert.deepEqual(listed, [["shopify", true, 3]]); }
        pilot.close();
    }
});

test("the owner's switch to auto is applied once to saved settings, and his later choice stays", () => {
    const db = new Database(":memory:"), runtime = { activeOwnerId: () => 1, ready: () => false }, open = () => createAutopilot(db, { runtime, publisher: { configured: () => false } });
    open().close();
    db.exec("ALTER TABLE supplier_products DROP COLUMN images");
    db.prepare("INSERT INTO autopilot_settings(owner_id,state) VALUES (1,?)").run(JSON.stringify({ ...rules.DEFAULTS, maxProducts: 7 }));
    let pilot = open();
    assert.deepEqual((({ enabled, autoSource, mode, stores, maxProducts }) => ({ enabled, autoSource, mode, stores, maxProducts }))(pilot.settings(1)), { enabled: true, autoSource: true, mode: "auto", stores: ["shopify"], maxProducts: 7 });
    pilot.update(1, { mode: "review" }); pilot.close();
    pilot = open(); assert.equal(pilot.settings(1).mode, "review"); pilot.close();
});

test("Shopify's online store is found whatever language the admin uses", async () => {
    const env = { NEXUS_SHOPIFY_SHOP: "demo.myshopify.com", NEXUS_SHOPIFY_CLIENT_ID: "id", NEXUS_SHOPIFY_CLIENT_SECRET: "s" };
    const shop = names => { const published = [], publisher = createPublisher({ env, fetchImpl: async (url, options) => {
        if (url.endsWith("/access_token")) return Response.json({ access_token: "t", expires_in: 3600 });
        const { query, variables } = JSON.parse(options.body);
        if (query.includes("productSet(")) return Response.json({ data: { productSet: { product: { id: "p", variants: { nodes: [{ id: "v" }] } }, userErrors: [] } } });
        if (query.includes("publishablePublish(")) { published.push(variables.input[0].publicationId); return Response.json({ data: { publishablePublish: { userErrors: [] } } }); }
        const nodes = names.map(([name, handle], i) => query.includes("handle") ? { id: "pub" + i, catalog: { apps: { nodes: [{ handle }] } } } : { id: "pub" + i, name });
        return Response.json({ data: { shop: { name: "MIRACLE", currencyCode: "SAR" }, publications: { nodes } } });
    } }); return { publisher, published }; };
    for (const name of ["Online Store", "المتجر الإلكتروني", "Boutique en ligne"]) {
        const { publisher, published } = shop([["نقطة البيع", "pos"], [name, "online_store"]]);
        await publisher.check("shopify");
        await publisher.list("shopify", { sku: "A1", title: "x", html: "", price: 9, cost: 3, weight: 1, image: "https://a.example/1.jpg" }, true);
        assert.deepEqual(published, ["pub1"], name);
    }
    await assert.rejects(shop([["نقطة البيع", "pos"]]).publisher.check("shopify"), /قناة/);
});

test("a product that did not reach the store is reported with its reason and tried again, not left behind", async () => {
    for (const where of ["check", "list"]) {
        let broken = true; const listed = [], fail = () => { if (broken) throw new PublishError("Shopify: لم أجد قناة المتجر الإلكتروني"); };
        const { pilot, say } = setup({ publisher: { configured: () => true, async hide() {}, async check() { if (where === "check") fail(); }, async list(store) { if (where === "list") fail(); listed.push(store); return { id: "9", url: null }; } } });
        pilot.importRows(1, [row("A1")]); pilot.update(1, { enabled: true, mode: "auto", stores: ["shopify"], dailyLimit: 1 });
        const why = run => run.storeError ?? run.notListed[0]?.reason ?? ""; assert.match(why(await pilot.start(1)), /لم أجد قناة/); assert.equal(listed.length, 0);
        say.now += 4 * 3_600_000; assert.match(why(await pilot.start(1)), /لم أجد قناة/, "still said on every cycle");
        broken = false; say.now += 4 * 3_600_000; const fixed = await pilot.start(1);
        assert.deepEqual([listed.length, fixed.listed, fixed.notListed.length, pilot.view(1).items[0].status], [1, 1, 0, "published"], where); pilot.close();
    }
});

test("between cycles a short round every 3 minutes works the store without spending an AI request", async () => {
    const shop = { reason: "Shopify: غير جاهز" }, calls = { list: [], hide: [], check: 0 };
    const publisher = { configured: store => store === "shopify", async check() { calls.check++; if (shop.reason) throw new PublishError(shop.reason); },
        async list(store, item) { calls.list.push(item.sku); return { id: "9", url: "https://store.example/9" }; }, async hide(store, id) { calls.hide.push(id); } };
    const { pilot, calls: { asked }, db, say } = setup({ publisher });
    pilot.importRows(1, [row("A1")]);
    assert.equal(await pilot.round(), false); // off: nothing runs
    pilot.update(1, { enabled: true, mode: "auto", stores: ["shopify"] });
    const blocked = await pilot.tick();
    assert.match(blocked.storeError, /غير جاهز/); assert.equal(asked.length, 0);
    // The store is still closed: one check, no agent, and no new cycle.
    say.now += 3 * 60_000; assert.equal(await pilot.round(), true); assert.equal(asked.length, 0); assert.deepEqual(calls.list, []);
    // It opens: the next round starts the waiting cycle at once instead of hours later.
    shop.reason = null; say.now += 3 * 60_000; await pilot.round();
    assert.deepEqual(calls.list, ["A1"]); assert.equal(pilot.view(1).items[0].status, "published");
    // Stock ran out: the next round hides the product, again without an agent.
    const before = asked.length;
    db.prepare("UPDATE supplier_products SET stock=0 WHERE sku='A1'").run();
    say.now += 3 * 60_000; await pilot.round();
    assert.deepEqual(calls.hide, ["9"]); assert.equal(asked.length, before);
    assert.equal(pilot.view(1).roundMinutes, 3); assert.equal(pilot.view(1).lastRound, new Date(say.now).toISOString());
    pilot.close();
});

test("a store problem is remembered across a restart, and an approved product waits only for the next round", async () => {
    const shop = { reason: "Shopify: غير جاهز" }, listed = [];
    const publisher = { configured: store => store === "shopify", async check() { if (shop.reason) throw new PublishError(shop.reason); },
        async list(store, item) { listed.push(item.sku); return { id: "9", url: "https://store.example/9" }; }, async hide() {} };
    const { pilot, db, say, calls } = setup({ publisher });
    pilot.importRows(1, [row("A1")]);
    pilot.update(1, { enabled: true, mode: "auto", stores: ["shopify"] });
    await pilot.tick(); pilot.close();
    shop.reason = null; say.now += 60_000;
    const again = createAutopilot(db, { runtime: { activeOwnerId: () => 1, ready: () => true, submit: (...x) => { calls.asked.push({ agent: x[1] }); return "none"; }, result: () => ({ status: "failed" }) }, clock: () => say.now, pollMs: 1, publisher });
    await again.round();
    assert.ok(calls.asked.length > 0); // the cycle started again right after the restart
    // An approved product that is not in the store yet is listed by a round alone.
    const asked = calls.asked.length;
    db.prepare(`INSERT INTO autopilot_items(id,owner_id,sku,status,price,margin,profit,score,why,copy,note,verdict,created_at,updated_at)
        VALUES ('i1',1,'A1','review',104,14,14,90,'',?,NULL,'{"decision":"approve"}',?,?)`).run(copy(), new Date(say.now).toISOString(), new Date(say.now).toISOString());
    say.now += 3 * 60_000; await again.round();
    assert.deepEqual(listed, ["A1"]); assert.equal(calls.asked.length, asked);
    assert.equal(rules.cleanSettings({ everyHours: 1 }).everyHours, 1); assert.throws(() => rules.cleanSettings({ everyHours: 0.5 }), RangeError);
    again.close();
});

test("research can run every 3 minutes while CJ keeps its own two-hour pace", async () => {
    const asked = [], searches = [], say = { now: T0 }, db = new Database(":memory:");
    const supplier = { configured: () => true, async search(phrases) { searches.push(phrases[0]); return []; }, async refresh() { return null; } };
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit(_o, agent) { asked.push(agent); return "1"; }, result: () => ({ status: "completed", text: JSON.stringify({ ideas: [], picks: [] }) }) };
    const publisher = { configured: store => store === "shopify", async check() {}, async list() { return { id: "9", url: "" }; }, async hide() {} };
    const pilot = createAutopilot(db, { runtime, supplier, publisher, clock: () => say.now, pollMs: 1 });
    pilot.update(1, { enabled: true, autoSource: true, mode: "auto", stores: ["shopify"], everyHours: 0.05 });
    await pilot.tick();
    const cj = searches.length, ai = asked.length; assert.ok(cj > 0 && ai > 0);
    say.now += 2 * 60_000; assert.equal(pilot.tick(), false);
    say.now += 60_000 - 40; assert.equal((await pilot.tick()).ok, true); // a timer that fires a moment early does not skip a turn
    assert.equal(asked.length, ai); assert.equal(searches.length, cj); // the turn ran; with nothing new to judge it cost no request
    say.now += 2 * 3_600_000; await pilot.tick(); assert.ok(searches.length > cj);
    // The owner's own button, and new countries, ask CJ at once.
    let before = searches.length; await pilot.start(1); assert.ok(searches.length > before);
    before = searches.length; pilot.update(1, { countries: ["SA", "AE"] }); say.now += 3 * 60_000; await pilot.tick(); assert.ok(searches.length > before);
    pilot.close();
});

test("the live settings move to 3-minute research once, and the owner can change them back", () => {
    const db = new Database(":memory:"), runtime = { activeOwnerId: () => 1, ready: () => false }, publisher = { configured: () => false }, open = () => createAutopilot(db, { runtime, publisher });
    let pilot = open(); pilot.update(1, { enabled: true, everyHours: 4 }); pilot.close();
    db.exec("ALTER TABLE autopilot_settings DROP COLUMN last_sync"); // as the live database is today
    pilot = open(); assert.equal(pilot.settings(1).everyHours, 0.05); assert.equal(pilot.settings(1).enabled, true);
    pilot.update(1, { everyHours: 4 }); pilot.close();
    pilot = open(); assert.equal(pilot.settings(1).everyHours, 4); pilot.close();
});

test("a wrong Shopify secret is named as such, and spaces copied with the ID or secret do no harm", async () => {
    const env = { NEXUS_SHOPIFY_SHOP: " q0ek0y-h5.myshopify.com ", NEXUS_SHOPIFY_CLIENT_ID: " 25a9e5515\n", NEXUS_SHOPIFY_CLIENT_SECRET: " s3cret \n" }, sent = [];
    // The answer Shopify gave on 2026-12-25 to the right ID with a wrong secret.
    const publisher = createPublisher({ env, fetchImpl: async (url, options) => { sent.push([url, JSON.parse(options.body)]);
        return new Response(JSON.stringify({ error: "invalid_request", error_description: "Missing or invalid client secret" }), { status: 400, headers: { "Content-Type": "application/json" } }); } });
    assert.equal(publisher.configured("shopify"), true);
    await assert.rejects(publisher.check("shopify"), error => error instanceof PublishError && /السر/.test(error.message) && /e5515$/.test(error.message) && !/s3cret/.test(error.message));
    assert.equal(sent[0][0], "https://q0ek0y-h5.myshopify.com/admin/oauth/access_token");
    assert.equal(sent[0][1].client_id, "25a9e5515"); assert.equal(sent[0][1].client_secret, "s3cret");
});

test("the server log says how each cycle ended, once per change, so a closed store can be traced", async t => {
    const shop = { reason: "Shopify: السر غير صحيح" }, lines = [], original = console.log;
    const { pilot } = setup({ publisher: { configured: store => store === "shopify", async check() { if (shop.reason) throw new PublishError(shop.reason); },
        async list() { return { id: "9", url: "https://store.example/9" }; }, async hide() {} } });
    console.log = line => lines.push(String(line)); t.after(() => { console.log = original; pilot.close(); });
    pilot.importRows(1, [row("A1")]);
    pilot.update(1, { enabled: true, mode: "auto" });
    await pilot.start(1); await pilot.start(1);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^Autopilot: .*السر غير صحيح/);
    shop.reason = null;
    await pilot.start(1);
    assert.equal(lines.length, 2);
    assert.match(lines[1], /prepared 1, listed 1/);
});

test("a refused Shopify secret is described by its kind, never by its value", async () => {
    const id = "25a9f0efaa995dee3c060308a61e5515", hex = "0123456789abcdef0123456789abcdef";
    const refused = async secret => { const sent = []; const publisher = createPublisher({ env: { NEXUS_SHOPIFY_SHOP: "demo.myshopify.com", NEXUS_SHOPIFY_CLIENT_ID: id, NEXUS_SHOPIFY_CLIENT_SECRET: secret },
        fetchImpl: async (url, options) => { sent.push(JSON.parse(options.body).client_secret); return new Response('{"error":"invalid_request","error_description":"Missing or invalid client secret"}', { status: 400 }); } });
        return { message: await publisher.check("shopify").then(() => "", error => error.message), sent: sent[0] }; };
    for (const [secret, wanted] of [[id, /المعرّف \(Client ID\) مكان السر/], ["\u2022".repeat(12), /نقاط الإخفاء/], ["shpat_" + hex, /رمز وصول/], ["shpss_" + hex, /سليم الشكل.*تطبيقًا آخر/], [hex, /سليم الشكل/],
        ["shpss_" + hex.slice(4), /ناقصة أو فيها زيادة/], ["Client secret", /ناقصة أو فيها زيادة/]]) {
        const { message } = await refused(secret);
        assert.match(message, wanted); assert.match(message, /NEXUS_SHOPIFY_CLIENT_SECRET.*e5515/);
        assert.ok(!message.includes(hex.slice(4, 12)) && !message.includes(id), message);
    }
    assert.equal((await refused(' "shpss_' + hex + '" ')).sent, "shpss_" + hex, "quotes pasted with it are dropped");
});

test("the server log shows why a cycle added nothing: what was on offer, chosen and refused", async t => {
    const lines = [], original = console.log; console.log = line => lines.push(String(line));
    const { pilot } = setup({ verdict: { decision: "reject", reason: "أرخص في المتاجر المحلية" } });
    t.after(() => { console.log = original; pilot.close(); });
    pilot.update(1, { enabled: true, mode: "auto" });
    await pilot.start(1);
    assert.match(lines.at(-1), /prepared 0, listed 0, on offer 0, chosen 0/);
    pilot.importRows(1, [row("A1")]);
    await pilot.start(1);
    assert.match(lines.at(-1), /prepared 0, listed 0, on offer 1, chosen 1, rejected 1.*أرخص في المتاجر المحلية/);
});

test("in auto mode products that need a licence are never offered to the agents, so they do not use up a cycle", async t => {
    const { pilot, calls } = setup({ picks: [{ sku: "P1", score: 95, why: "x" }, { sku: "A1", score: 80, why: "x" }, { sku: "B1", score: 50, why: "x" }] }), lines = [], original = console.log;
    console.log = line => lines.push(String(line)); t.after(() => { console.log = original; pilot.close(); });
    pilot.importRows(1, [row("P1", { name: "عطر عود فاخر" }), row("A1"), row("B1")]);
    pilot.update(1, { enabled: true, mode: "auto" });
    await pilot.start(1);
    assert.ok(calls.asked.every(({ input }) => !input.includes("P1")));
    assert.deepEqual(calls.list.map(({ item }) => item.sku), ["A1"]);
    assert.match(lines.at(-1), /on offer 2, need a licence 1, chosen 1, scored too low 1/);
    // An owner who reviews products himself still gets them, marked for a check.
    const other = setup({ picks: [{ sku: "P1", score: 95, why: "x" }] }); t.after(() => other.pilot.close());
    other.pilot.importRows(1, [row("P1", { name: "عطر عود فاخر" })]); other.pilot.update(1, { enabled: true, mode: "review" });
    await other.pilot.start(1);
    assert.match(other.pilot.view(1).items[0].note, /ترخيص/);
});

test("with 3-minute research a product the agents passed over is not paid for again until its price changes or a day passes", async t => {
    const { pilot, calls, say } = setup({ picks: [{ sku: "A1", score: 40, why: "x" }] }); t.after(() => pilot.close());
    const asked = async run => { const before = calls.asked.length; const result = await run(); return { count: calls.asked.length - before, result }; }, later = () => { say.now += 3 * 60_000; return pilot.tick(); };
    pilot.importRows(1, [row("A1"), row("B1")]);
    pilot.update(1, { enabled: true, mode: "auto", everyHours: rules.FASTEST });
    assert.equal((await asked(() => pilot.tick())).count, 2);
    const quiet = await asked(later);
    assert.equal(quiet.count, 0); assert.equal(quiet.result.waiting, true); assert.equal(quiet.result.judged, 2);
    pilot.importRows(1, [row("B1", { shipping: "5" })]); // cheaper now: worth another look
    const again = await asked(later);
    assert.equal(again.count, 1); assert.ok(!calls.asked.at(-1).input.includes("A1 |")); assert.ok(calls.asked.at(-1).input.includes("B1 |"));
    assert.equal((await asked(later)).count, 0);
    assert.equal((await asked(() => pilot.start(1))).count, 2, "the owner's own button looks at everything again");
    say.now += 24 * 3_600_000; assert.equal((await asked(later)).count, 2);
});

test("with 3-minute research the web is searched for ideas every two hours, and the turns between only judge the catalogue", async t => {
    const { pilot, calls, say } = setup({ picks: [] }); t.after(() => pilot.close());
    const turn = async run => { const before = calls.asked.length; const result = await (run ?? (() => { say.now += 3 * 60_000; return pilot.tick(); }))(); return { result, web: calls.asked.slice(before).map(call => Boolean(call.options?.webSearch)) }; };
    pilot.importRows(1, [row("A1")]);
    pilot.update(1, { enabled: true, mode: "auto", everyHours: rules.FASTEST });
    assert.deepEqual((await turn(() => pilot.tick())).web, [true, false]);
    pilot.importRows(1, [row("B1")]);
    const next = await turn();
    assert.deepEqual(next.web, [false]); assert.match(calls.asked.at(-1).input, /B1 \|/); assert.equal(next.result.ideas, 0);
    assert.equal(pilot.view(1).ideas.length, 1, "the ideas found earlier stay");
    pilot.importRows(1, [row("C1")]); say.now += 2 * 3_600_000;
    assert.deepEqual((await turn()).web, [true, false]);
    pilot.importRows(1, [row("D1")]);
    assert.deepEqual((await turn(() => pilot.start(1))).web, [true, false], "the owner's own button searches again");
});

test("with 3-minute research a failed judging turn says why instead of reporting an empty choice", async t => {
    const db = new Database(":memory:"), say = { now: T0, broken: false }, tasks = new Map();
    const runtime = { activeOwnerId: () => 1, ready: () => true,
        submit(_o, agent) { const id = String(tasks.size + 1); tasks.set(id, say.broken ? { status: "failed", error: "Provider request limit reached" } : { status: "completed", text: JSON.stringify({ ideas: [{ name: "x", why: "y" }], picks: [] }) }); return id; },
        result: (_o, id) => tasks.get(id) };
    const pilot = createAutopilot(db, { runtime, clock: () => say.now, pollMs: 1, publisher: { configured: () => true, async list() { return { id: "9", url: "" }; }, async hide() {} } }); t.after(() => pilot.close());
    pilot.importRows(1, [row("A1")]); pilot.update(1, { enabled: true, mode: "auto", everyHours: rules.FASTEST });
    await pilot.tick(); pilot.importRows(1, [row("B1")]); say.broken = true; say.now += 3 * 60_000;
    const result = await pilot.tick();
    assert.equal(result.ok, false); assert.match(result.message, /limit/);
});

test("in auto mode the agents choose the product and a reasonable margin; the other modes keep the owner's exact range", async t => {
    const run = async (mode, verdict, score = 65) => {
        const { pilot, calls } = setup({ picks: [{ sku: "A1", score, why: "x" }], verdict: { decision: "approve", reason: "مناسب", ...verdict } }); t.after(() => pilot.close());
        pilot.importRows(1, [row("A1")]); pilot.update(1, { enabled: true, mode, minMargin: 15, targetMargin: 18, maxMargin: 20 });
        await pilot.start(1);
        return { item: pilot.view(1).items[0], asked: calls.asked, settings: pilot.view(1).settings };
    };
    const market = { local: 170, source: "https://www.amazon.sa/x" };
    const raised = await run("auto", { price: 149, ...market });
    assert.equal(raised.item.price, 149); assert.equal(raised.item.status, "published"); assert.ok(raised.item.margin > 20);
    assert.equal(raised.settings.maxMargin, 20, "the owner's own numbers stay as he saved them");
    assert.match(raised.asked.find(call => call.agent === "OFFER_PRICING_ANALYST").input, /You set the margin/);
    const usual = (await run("auto", {})).item.price;
    assert.equal((await run("auto", { price: 149 })).item.price, usual, "no higher price without a local price that supports it");
    assert.equal((await run("auto", { price: 400, local: 900, source: market.source })).item.price, usual, "an unreasonable margin is refused");
    assert.equal((await run("auto", { price: 90, ...market })).item.price, usual, "never below the smallest margin");
    assert.equal((await run("auto", { price: 101, local: 103, source: market.source })).item.price, usual, "never under 10 dollars of profit");
    const lower = await run("auto", { price: 128, local: 130, source: market.source });
    assert.equal(lower.item.price, 128); assert.ok(lower.item.price < usual);
    assert.equal((await run("auto", {}, 55)).item, undefined);
    assert.equal((await run("publish", {}, 65)).item, undefined, "the stricter limit stays when the owner reviews");
    assert.equal((await run("publish", { price: 149, ...market }, 90)).item.price, 109, "with the owner reviewing, his own range decides the price");
});

test("the product page names the one colour that ships", async t => {
    const html = []; const { pilot } = setup({ publisher: { configured: () => true, async list(_store, item) { html.push(item.html); return { id: "9", url: "" }; }, async hide() {} } }); t.after(() => pilot.close());
    pilot.importRows(1, [row("A1", { name: "Desk Tray [Black]" })]); pilot.update(1, { enabled: true, mode: "auto" });
    await pilot.start(1);
    assert.match(html[0], /اللون:<\/strong> أسود/);
});

test("the owner's order of 2026-12-26 opens room for five products once, and never lowers or repeats it", () => {
    const db = new Database(":memory:"), open = () => createAutopilot(db, { runtime: { activeOwnerId: () => 1, ready: () => false }, publisher: { configured: () => true } });
    let pilot = open(); pilot.update(1, { mode: "auto", maxProducts: 1 }); pilot.update(2, { mode: "auto", maxProducts: 20 }); pilot.update(3, { mode: "review", maxProducts: 1 }); pilot.close();
    db.exec("ALTER TABLE autopilot_settings DROP COLUMN room_opened");
    pilot = open(); assert.deepEqual([1, 2, 3].map(owner => pilot.view(owner).settings.maxProducts), [5, 20, 1]);
    pilot.update(1, { maxProducts: 1 }); pilot.close();
    pilot = open(); assert.equal(pilot.view(1).settings.maxProducts, 1); pilot.close();
});

test("the agents learn from the market: real shipping cost and earlier refusals reach the next choice", async t => {
    const { pilot, calls, say } = setup({ verdict: { decision: "reject", reason: "أغلى من السوق", local: 78, source: "https://www.noon.com/x" } }); t.after(() => pilot.close());
    pilot.importRows(1, [row("A1", { name: "Watch storage box" })]); pilot.update(1, { enabled: true, mode: "auto" });
    await pilot.start(1);
    pilot.importRows(1, [row("B1", { shipping: "40" }), row("C1", { shipping: "40" })]); say.now += 3_600_000;
    await pilot.start(1);
    const scouts = calls.asked.filter(call => call.agent === "OPPORTUNITY_SCOUT").slice(-2);
    for (const { input } of scouts) { assert.match(input, /Shipping one piece costs us about 40 SAR/); assert.match(input, /120 SAR or more/); assert.match(input, /Watch storage box \(local 78, our lowest \d+\)/); }
});

test("new supply rules ask the supplier and the web again once, not on every start", () => {
    const db = new Database(":memory:"), open = () => createAutopilot(db, { runtime: { activeOwnerId: () => 1, ready: () => false }, publisher: { configured: () => true } });
    const synced = () => db.prepare("SELECT last_sync FROM autopilot_settings WHERE owner_id=1").get().last_sync;
    let pilot = open(); pilot.update(1, { mode: "auto" }); pilot.close();
    db.prepare("UPDATE autopilot_settings SET last_sync=5, supply_rules=0").run(); pilot = open(); assert.equal(synced(), null); pilot.close();
    db.prepare("UPDATE autopilot_settings SET last_sync=5").run(); pilot = open(); assert.equal(synced(), 5); pilot.close();
});

test("with every lesson, country and a long catalogue, no request passes the agents' 4000 characters", async t => {
    const { pilot, calls, say } = setup({ picks: Array.from({ length: 6 }, (_, turn) => ({ sku: "LONGSKU" + turn + "X1", score: 90, why: "طلب" })), verdict: { decision: "reject", reason: "أغلى من السوق", local: 12345, source: "https://www.noon.com/x" } }); t.after(() => pilot.close());
    const long = (sku, n) => row(sku + n, { name: "A fairly long supplier product name that keeps going, number " + n, shipping: "40" });
    pilot.update(1, { enabled: true, mode: "auto", countries: Object.keys(rules.COUNTRIES) });
    for (let turn = 0; turn < 6; turn++) {
        pilot.importRows(1, Array.from({ length: 80 }, (_, n) => long("LONGSKU" + turn + "X", n)));
        say.now += 3 * 3_600_000; await pilot.start(1);
    }
    assert.ok(calls.asked.some(call => /Refused earlier/.test(call.input)));
    const longest = Math.max(...calls.asked.map(call => call.input.length)); assert.ok(longest <= 4000, String(longest));
    t.diagnostic("longest " + longest + ", refusals told " + Math.max(...calls.asked.map(call => (call.input.match(/our lowest/g) ?? []).length)));
});

test("notes to the editor never reach a product page", async t => {
    const { pilot, calls } = setup({ text: JSON.stringify({ title: "ماسح أعطال", intro: "أداة لقراءة أعطال السيارة. سنضيف الطرازات المتوافقة بعد التحقق منها.", benefits: ["سهل الاستخدام", "الوزن: [يُضاف لاحقًا]"], reel: ["لقطة"], caption: "نص",
        faq: [{ q: "متى يصل الطلب؟", a: "[مدة التوصيل تُضاف بعد تأكيدها من المورد]" }, { q: "ما اللغات؟", a: "سنوضح اللغات المتوفرة بعد التأكد منها." }, { q: "أين يوصل؟", a: "بمنفذ السيارة." }] }) }); t.after(() => pilot.close());
    pilot.importRows(1, [row("A1")]); pilot.update(1, { enabled: true, mode: "auto" });
    await pilot.start(1);
    const { html } = calls.list[0].item;
    assert.doesNotMatch(html, /[\[\]]|سنضيف|سنوضح|تُضاف/);
    assert.match(html, /أداة لقراءة أعطال السيارة\./); assert.match(html, /سهل الاستخدام/); assert.match(html, /بمنفذ السيارة/);
    assert.match(calls.asked.find(call => call.agent === "ARABIC_COPYWRITER").input, /no question about delivery, payment or returns/);
});

test("every product page is in Arabic and English, also when we sell in Saudi Arabia only", async t => {
    const { pilot, calls } = setup({ text: copy({ faq: [{ q: "أين يوضع؟", a: "على المكتب." }] }) }); t.after(() => pilot.close());
    pilot.importRows(1, [row("A1")]); pilot.update(1, { enabled: true, mode: "auto", countries: ["SA"] });
    await pilot.start(1);
    const { title, html } = calls.list[0].item;
    assert.equal(title, "منظم مكتب خشبي أنيق | Wooden desk organiser");
    assert.match(html, /على المكتب[^]*dir="ltr" lang="en"><p>Tidy your &lt;b&gt;desk[^]*On a desk\./); assert.doesNotMatch(html, /to be confirmed|When does it arrive/);
    assert.match(calls.asked.filter(call => call.agent === "ARABIC_COPYWRITER")[1].input, /أين يوضع/);
});

test("electronic devices and named brands need review, ordinary goods do not", () => {
    for (const name of ["Ancel AS200 OBD2 Scanner", "Car engine fault code reader", "LED desk lamp", "USB coffee warmer", "Digital kitchen scale", "Smart watch", "ماسح أعطال السيارة", "مصباح مكتب"]) assert.ok(rules.needsReview({ name, category: "" }), name);
    assert.ok(rules.needsReview({ name: "Holder", category: "Consumer Electronics" }));
    for (const name of ["Leather crossbody bag", "Manual coffee grinder", "Phone camera lens kit", "Camera bag", "Phone tripod stand", "Watch roll case", "Fancy scarf", "Pedestal vase", "Magnetic chess set"]) assert.ok(!rules.needsReview({ name, category: "Home & Garden" }), name);
});

test("a product on sale that the new rules exclude is hidden once in auto mode", async () => {
    const db = new Database(":memory:"), hidden = [], publisher = { configured: () => true, async hide(store, id) { hidden.push(store + id); } };
    const open = () => createAutopilot(db, { runtime: { activeOwnerId: () => 1, ready: () => false }, publisher, clock: () => T0 });
    let pilot = open(); pilot.importRows(1, [row("A1", { name: "OBD2 car scanner" }), row("B1")]); pilot.update(1, { enabled: true, mode: "auto", minMargin: 5 }); pilot.close();
    const add = db.prepare(`INSERT INTO autopilot_items (id, owner_id, sku, status, price, margin, profit, score, why, copy, listings, created_at, updated_at) VALUES (?,1,?,'published',149,20,20,80,'x','{}','{"shopify":{"id":"7","visible":true}}',?,?)`);
    for (const sku of ["A1", "B1"]) add.run(sku, sku, new Date(T0).toISOString(), new Date(T0).toISOString());
    db.prepare("UPDATE autopilot_settings SET supply_rules=0").run();
    pilot = open(); await pilot.round(); await pilot.round(); pilot.close();
    assert.deepEqual(db.prepare("SELECT sku, status FROM autopilot_items ORDER BY sku").all().map(item => item.sku + item.status), ["A1hidden", "B1published"]);
    assert.deepEqual(hidden, ["shopify7"]);
});

test("a restart in the middle of a supplier search is quiet, and the search runs again afterwards", async t => {
    const db = new Database(":memory:"), errors = t.mock.method(console, "error", () => {}); let release, began;
    const started = new Promise(resolve => { began = resolve; });
    const supplier = { configured: () => true, search: () => { began(); return new Promise(resolve => { release = () => resolve([]); }); }, async refresh() { return null; } };
    const pilot = createAutopilot(db, { runtime: { activeOwnerId: () => 1, ready: () => true }, supplier, clock: () => T0, publisher: { configured: () => true } });
    pilot.update(1, { enabled: true, mode: "auto", autoSource: true });
    const job = pilot.start(1); await started;
    assert.equal(db.prepare("SELECT last_sync FROM autopilot_settings").get().last_sync, T0);
    pilot.close(); assert.equal(db.prepare("SELECT last_sync FROM autopilot_settings").get().last_sync, null);
    db.close(); release(); await job;
    assert.equal(errors.mock.callCount(), 0);
});

test("a CJ product on sale opens only for the areas CJ really reaches, and is checked again every day", async () => {
    const tagged = [], asked = []; let areas = ["gulf"], down = false;
    const supplier = { NAME: "CJ Dropshipping", configured: () => true, async search() { return []; }, async refresh() { return null; },
        async reach(sku, options) { asked.push([sku, options.maxCost]); if (down) throw new SupplierError("CJ لا يرد"); return areas; } };
    const publisher = { configured: store => store === "shopify", async check() {}, async list() { return { id: "9", url: null }; }, async hide() {}, async reach(store, id, open) { tagged.push([store, id, open]); } };
    const { pilot, db, say } = setup({ publisher, supplier });
    pilot.importRows(1, [{ ...row("A1"), supplier: "CJ Dropshipping" }, row("B1")]);
    pilot.update(1, { enabled: true, mode: "auto", stores: ["shopify"], autoSource: false });
    await pilot.start(1);
    const { shipping } = db.prepare("SELECT shipping FROM supplier_products WHERE sku='A1'").get();
    assert.deepEqual([tagged, asked], [[["shopify", "9", ["gulf"]]], [["A1", shipping + rules.AREA_FEE]]]);
    const open = () => pilot.view(1).items.find(item => item.sku === "A1").listings.shopify.areas;
    assert.deepEqual(open(), ["gulf"]);
    say.now += 3 * 3_600_000; await pilot.start(1); assert.equal(asked.length, 1, "once a day is enough");
    // CJ does not answer: what is open stays open. The next answer closes the area it no longer reaches.
    db.prepare("UPDATE supplier_products SET updated_at=?").run(new Date(say.now + 22 * 3_600_000).toISOString());
    down = true; say.now += 22 * 3_600_000; await pilot.start(1); assert.deepEqual([tagged.length, open()], [1, ["gulf"]]);
    down = false; areas = []; await pilot.start(1); assert.deepEqual([tagged.at(-1), open()], [["shopify", "9", []], []]);
    pilot.close();
});

test("Shopify opens an area by its tag and closes the others", async () => {
    const env = { NEXUS_SHOPIFY_SHOP: "demo.myshopify.com", NEXUS_SHOPIFY_CLIENT_ID: "id", NEXUS_SHOPIFY_CLIENT_SECRET: "s" }, calls = []; let refuse = [];
    const publisher = createPublisher({ env, fetchImpl: async (url, options) => {
        if (url.endsWith("/access_token")) return Response.json({ access_token: "t", expires_in: 3600 });
        const { query, variables } = JSON.parse(options.body), name = /(tagsAdd|tagsRemove)\(/.exec(query)[1];
        calls.push([name, variables.id, variables.tags]); return Response.json({ data: { [name]: { userErrors: refuse } } });
    } });
    await publisher.reach("shopify", "p1", ["gulf"]);
    assert.deepEqual(calls, [["tagsRemove", "p1", ["ships-world"]], ["tagsAdd", "p1", ["ships-gulf"]]]);
    calls.length = 0; await publisher.reach("shopify", "p1", []);
    assert.deepEqual(calls, [["tagsRemove", "p1", ["ships-gulf", "ships-world"]]]);
    refuse = [{ message: "no" }]; await assert.rejects(publisher.reach("shopify", "p1", ["world"]), PublishError);
});

test("the scouts score like a dropshipping buyer: a daily problem, hard to find, clear on video, few returns", async () => {
    const { pilot, calls } = setup({});
    pilot.importRows(1, [row("A1")]); pilot.update(1, { enabled: true, mode: "auto", dailyLimit: 3 });
    await pilot.start(1);
    const scouts = calls.asked.filter(call => call.agent === "OPPORTUNITY_SCOUT");
    assert.ok(scouts.length); for (const { input } of scouts) { assert.match(input, /Score out of 100: solves a daily problem \(30\)/); assert.ok(input.length <= 4000); }
    pilot.close();
});

test("in auto mode the supplier search is told which goods to leave out", async () => {
    for (const mode of ["auto", "review"]) {
        const asked = [], supplier = { NAME: "CJ Dropshipping", configured: () => true, async refresh() { return null; }, async search(_q, options) { asked.push(options.refuse); return []; } };
        const { pilot } = setup({ supplier });
        pilot.update(1, { enabled: true, mode, autoSource: true, stores: ["shopify"] }); await pilot.start(1);
        assert.ok(asked.length);
        assert.deepEqual([asked[0]?.({ name: "LED lamp", category: "" }) ?? null, asked[0]?.({ name: "Desk tray", category: "" }) ?? null], mode === "auto" ? [true, false] : [null, null]);
        pilot.close();
    }
});

test("the log says why the best products were passed over, and new rules bring a new look at them", async t => {
    const lines = []; t.mock.method(console, "log", line => lines.push(line));
    const { pilot, calls, db, say } = setup({ picks: [{ sku: "A1", score: 40, why: "متوفر محليًا" }, { sku: "B1", score: 55, why: "شحنه غالٍ" }] });
    pilot.importRows(1, [row("A1"), row("B1", { name: "حامل كتب" })]); pilot.update(1, { enabled: true, mode: "auto", stores: ["shopify"], everyHours: 0.05 });
    await pilot.start(1);
    assert.match(lines.at(-1), /scored too low 2 · passed over: حامل كتب \(55, \d+ SAR\): شحنه غالٍ · passed over: منظم مكتب خشبي \(40, \d+ SAR\): متوفر محليًا/);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM autopilot_passed").get().n, 2);
    pilot.close(); db.prepare("UPDATE autopilot_settings SET supply_rules=0").run();
    createAutopilot(db, { runtime: { activeOwnerId: () => 1, ready: () => false }, publisher: { configured: () => false }, clock: () => say.now }).close();
    assert.equal(db.prepare("SELECT COUNT(*) n FROM autopilot_passed").get().n, 0); assert.ok(calls.asked.length);
});

test("keyboards, gimbals and MagSafe goods never reach the paid judging, while their plain accessories do", () => {
    for (const name of ["Ultra-thin Tri-fold Folding Touch Keyboard [black]", "360 Auto Face Tracking Gimbal", "Car MagSafe Auto-Clamping Phone Holder"]) assert.equal(rules.needsReview({ name }), true, name);
    for (const name of ["Wooden Keyboard Stand", "Keyboard Wrist Rest", "Car Phone Holder"]) assert.equal(rules.needsReview({ name }), false, name);
});

test("the customer psychologist guides the page and the buying advisor says who it suits, in both languages", async t => {
    const insight = { buyer: "موظف مكتبه مزدحم", problem: "يضيع وقته في البحث", want: "مكتب مرتب", doubt: "هل يستحق المكان؟", words: ["ترتيب"] };
    const guide = { fits: ["مكتبك مزدحم بالأدوات", "[يُضاف لاحقًا]"], skip: ["تبحث عن منظم للأدراج"], fits_en: ["Your desk is crowded"], skip_en: ["You need a drawer organiser"] };
    const run = async answers => {
        const world = setup(), submit = world.runtime.submit, given = new Map(); t.after(() => world.pilot.close());
        world.runtime.submit = (owner, agent, input, options) => { const id = submit(owner, agent, input, options); if (agent in answers) given.set(id, answers[agent]); return id; };
        const result = world.runtime.result; world.runtime.result = (owner, id) => given.has(id) ? given.get(id) : result(owner, id);
        world.pilot.importRows(1, [row("A1")]); world.pilot.update(1, { enabled: true, mode: "auto" });
        const outcome = await world.pilot.start(1);
        return { ...world, outcome, html: world.calls.list[0]?.item.html, of: agent => world.calls.asked.filter(call => call.agent === agent) };
    };
    const done = value => ({ status: "completed", text: JSON.stringify(value) });
    const good = await run({ CUSTOMER_PSYCHOLOGIST: done(insight), PURCHASE_ADVISOR: done(guide) });
    assert.match(good.of("ARABIC_COPYWRITER")[0].input, /هل يستحق المكان؟/);
    assert.match(good.html, /يناسبك إذا[^]*مكتبك مزدحم[^]*قد لا يناسبك إذا[^]*للأدراج[^]*lang="en"[^]*A good fit if[^]*crowded[^]*Not the best choice if[^]*drawer/);
    assert.doesNotMatch(good.html, /[\[\]]/);
    for (const agent of ["CUSTOMER_PSYCHOLOGIST", "PURCHASE_ADVISOR"]) { assert.equal(good.of(agent).length, 1); assert.equal(good.of(agent)[0].options.webSearch, false); assert.match(good.of(agent)[0].input, /pressure|fear/); }
    // Their help is optional: a failed or unreadable answer costs one request each and never stops the product.
    const bad = await run({ CUSTOMER_PSYCHOLOGIST: { status: "failed", error: "x" }, PURCHASE_ADVISOR: { status: "completed", text: "لا أعرف" } });
    assert.equal(bad.outcome.listed, 1); assert.doesNotMatch(bad.html, /يناسبك إذا/);
    assert.equal(bad.of("CUSTOMER_PSYCHOLOGIST").length, 1); assert.equal(bad.of("PURCHASE_ADVISOR").length, 1);
    // A claim we cannot prove waits for the owner, wherever it was written.
    const risky = await run({ CUSTOMER_PSYCHOLOGIST: done(insight), PURCHASE_ADVISOR: done({ ...guide, fits: ["يعالج آلام الظهر"] }) });
    assert.equal(risky.calls.list.length, 0);
});

test("the approval agent sees the price our study found for the same goods, and the writer never leans on the product name", async t => {
    const { pilot, calls } = setup(); t.after(() => pilot.close());
    pilot.importRows(1, [row("A1", { name: "Thickened compression travel cubes organizer" })]); pilot.update(1, { enabled: true, mode: "auto" });
    await pilot.start(1);
    assert.match(calls.asked.find(call => call.agent === "OFFER_PRICING_ANALYST").input, /travel packing cubes set: 19\.71/);
    assert.match(calls.asked.find(call => call.agent === "ARABIC_COPYWRITER").input, /never write that something is in the product name/);
    const other = setup(); t.after(() => other.pilot.close());
    other.pilot.importRows(1, [row("A1")]); other.pilot.update(1, { enabled: true, mode: "auto" }); await other.pilot.start(1);
    assert.doesNotMatch(other.calls.asked.find(call => call.agent === "OFFER_PRICING_ANALYST").input, /Our own study/);
});

test("in auto mode one sale leaves at least 10 dollars, on a low margin too, and the search looks for goods with that room", () => {
    const auto = rules.freedom({ ...rules.DEFAULTS, mode: "auto" });
    for (const item of [{ cost: 4, shipping: 12 }, { cost: 60, shipping: 25 }, { cost: 280, shipping: 40 }]) {
        const offer = rules.priceFor(item, auto);
        assert.ok(offer.profit >= 37.5, `${offer.price} leaves ${offer.profit}`); assert.ok(offer.price >= rules.floorPrice(item, auto));
    }
    const dear = { cost: 280, shipping: 40 };
    assert.ok(rules.margin(rules.floorPrice(dear, auto), dear, auto).percent < 12, "a dear product may go down to a low margin");
    assert.equal(rules.freedom({ ...rules.DEFAULTS, mode: "auto", minProfit: 60 }).minProfit, 60, "a higher limit of the owner stays");
    assert.equal(rules.freedom({ ...rules.DEFAULTS, mode: "review" }).minProfit, rules.DEFAULTS.minProfit, "the other modes keep his number");
});
