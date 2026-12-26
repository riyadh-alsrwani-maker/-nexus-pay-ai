"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { createCjSupplier, SupplierError, NAME } = require("../services/cjSupplier");
const { createAutopilot } = require("../services/autopilot");

const variant = (sku, extra = {}) => ({ vid: "v-" + sku, variantSku: sku, variantSellPrice: 4, variantWeight: 120, inventories: [{ countryCode: "CN", totalInventory: 300 }, { countryCode: "US", totalInventory: 9 }], ...extra });
const shots = ["https://cf.example/a.jpg", "https://cf.example/b.jpg"];
const products = {
    p1: { productNameEn: "Hair claw clip", categoryName: "Hair", bigImage: "https://cf.example/1.jpg", productImageSet: shots, variants: [variant("CJ1")] },
    p2: { productNameEn: "Dress", bigImage: "https://cf.example/2.jpg", productImageSet: shots, variants: [variant("CJ2-S"), variant("CJ2-M")] },
    p3: { productNameEn: "Slow box", bigImage: "https://cf.example/3.jpg", productImageSet: shots, variants: [variant("CJ3")] }
};
function cj(override = {}) {
    const seen = [];
    const supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "cj-secret" }, fetchImpl: async (url, options) => {
        const { pathname, searchParams } = new URL(url), body = options.body && JSON.parse(options.body);
        seen.push({ pathname, searchParams, body, headers: options.headers, method: options.method });
        const ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
        if (override.status) return new Response("cj-secret", { status: override.status });
        if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "tok" });
        if (pathname.endsWith("/listV2")) return ok({ content: [{ productList: Object.keys(products).map(id => ({ id })) }] });
        if (pathname.endsWith("/product/query")) return ok(products[searchParams.get("pid")] ?? Object.values(products).find(p => p.variants.some(v => v.variantSku === searchParams.get("variantSku"))) ?? null);
        return ok(body.products[0].vid === "v-CJ3" ? [{ logisticAging: "15-30", logisticPrice: 1 }] :
            [{ logisticAging: "20-40", logisticPrice: 1 }, { logisticAging: "7-12", logisticPrice: 5, totalPostageFee: 6 }, { logisticAging: "3-5", logisticPrice: 20 }]);
    } });
    return { supplier, seen };
}

test("CJ feed keeps single-variant products that arrive in time, in SAR, and never orders", async () => {
    const { supplier, seen } = cj();
    const rows = await supplier.search(["hair clip"], { maxShipDays: 12, minStock: 5 });
    assert.deepEqual(rows, [{ sku: "CJ1", name: "Hair claw clip", category: "Hair", supplier: NAME, cost: 15, shipping: 22.5, stock: 300, weight: 0.12, image: "https://cf.example/1.jpg", images: ["https://cf.example/1.jpg", ...shots], url: "", origin: "CN" }]);
    assert.equal(seen.filter(c => c.pathname.endsWith("/getAccessToken")).length, 1);
    assert.equal(seen.at(-1).headers["CJ-Access-Token"], "tok");
    assert.equal(seen.find(c => c.pathname.endsWith("/freightCalculate")).body.endCountryCode, "SA");
    assert.ok(seen.every(c => !/order|pay|shopping/i.test(c.pathname)));
    assert.equal(await supplier.refresh("GONE", { maxShipDays: 12 }), null);
    assert.equal((await supplier.search(["x"], { maxShipDays: 12, minStock: 5, known: new Set(["CJ1"]) })).length, 0);
    await assert.rejects(cj({ status: 401 }).supplier.refresh("CJ1", { maxShipDays: 12 }), error => error instanceof SupplierError && !/secret/.test(error.message));
    assert.equal(createCjSupplier({ env: {} }).configured(), false);
});

function pilotWith(supplier, now = { value: Date.parse("2026-12-22T09:00:00Z") }) {
    const tasks = new Map(), hidden = [], asked = [];
    const db = new Database(":memory:");
    // The table as created by the previous release, without the query column.
    db.exec("CREATE TABLE autopilot_ideas (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, created_at TEXT NOT NULL, name TEXT NOT NULL, why TEXT NOT NULL, source TEXT)");
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent, input) {
        asked.push(agent);
        const id = String(tasks.size + 1), skus = [...input.matchAll(/^(S\d+) \|/gm)].map(m => m[1]);
        tasks.set(id, { status: "completed", text: JSON.stringify(agent === "ARABIC_COPYWRITER" ? { title: "مشبك", intro: "أنيق", benefits: ["خفيف"] } :
            agent === "OFFER_PRICING_ANALYST" ? { decision: "approve", reason: "سعر مناسب" } :
            { ideas: [{ name: "شال", why: "شتاء", query: "winter shawl" }, { name: "x", why: "y", query: "a&b=c" }], picks: skus.map(sku => ({ sku, score: 90, why: "طلب" })) }) });
        return id;
    } };
    const pilot = createAutopilot(db, { runtime, supplier, pollMs: 1, clock: () => now.value, publisher: { configured: () => true,
        async list() { return { id: "9", url: null }; }, async hide(_s, id) { hidden.push(id); } } });
    return { pilot, hidden, asked, now };
}
const feedRow = (sku, extra) => ({ sku, name: "Hair clip", category: "Hair", supplier: NAME, cost: 15, shipping: 22.5, stock: 300, weight: 0.1, image: "https://cf.example/1.jpg", url: "", ...extra });

test("the autopilot sources only after the owner's switch, stops at the test size, and reuses the scout's phrases", async () => {
    const queries = [];
    const supplier = { configured: () => true, async search(q, o) { queries.push(q); assert.equal(o.maxShipDays, 12); return ["S1", "S2", "S3", "S4"].map(sku => feedRow(sku)); }, async refresh(sku) { return feedRow(sku); } };
    const { pilot, asked, now } = pilotWith(supplier);
    pilot.update(1, { enabled: true, mode: "publish", maxProducts: 3, dailyLimit: 2 });
    await pilot.start(1);
    assert.equal(queries.length, 0);
    pilot.update(1, { autoSource: true });
    assert.equal((await pilot.start(1)).listed, 2);
    assert.equal(pilot.view(1).catalogue.total, 4); // the same four products, whichever phrase found them
    assert.ok(queries.some(q => q[0] === "winter shawl"));
    now.value += 86_400_000; // the daily number starts again
    assert.equal((await pilot.start(1)).listed, 1);
    const before = asked.length, done = await pilot.start(1);
    assert.equal(done.full, true);
    assert.equal(asked.length, before); // no paid model call once the test is full
    assert.equal(pilot.view(1).items.length, 3);
    pilot.close();
});

test("a product the supplier dropped, or one not refreshed for 3 days, is hidden; a supplier outage does not stop the cycle", async () => {
    let mode = "ok";
    const supplier = { configured: () => true, async search() { return mode === "ok" ? [feedRow("S1")] : []; },
        async refresh(sku) { if (mode === "down") throw new SupplierError("CJ: تعذّر الاتصال بالمورد"); return mode === "gone" ? null : feedRow(sku); } };
    for (const failure of ["gone", "down"]) {
        mode = "ok";
        const { pilot, hidden, now } = pilotWith(supplier);
        pilot.update(1, { enabled: true, mode: "publish", autoSource: true });
        await pilot.start(1);
        mode = failure;
        const first = await pilot.start(1);
        assert.equal(first.ok, true);
        assert.equal(hidden.length, failure === "gone" ? 1 : 0);
        if (failure === "down") {
            assert.match(first.supplierError, /CJ/);
            now.value += 73 * 3_600_000;
            await pilot.start(1);
            assert.equal(hidden.length, 1);
        }
        pilot.close();
    }
});

test("a pasted key is cleaned, and a refused one is described without being shown", async () => {
    const sent = [], make = value => createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: value }, fetchImpl: async (_url, options) => {
        sent.push(JSON.parse(options.body).apiKey); return new Response(JSON.stringify({ code: 1600005, result: false, message: "APIkey is wrong" })); } });
    for (const [value, says] of [[' NEXUS_CJ_API_KEY="CJ123@api@abcSECRET"\n', /أنشئ مفتاحًا جديدًا/], ["CJ1******SECRET", /نجوم/], ["CJ123@mcp@SECRET", /MCP/], ["SECRET", /لا يشبه/]])
        await assert.rejects(make(value).check(), error => error instanceof SupplierError && says.test(error.message) && !/SECRET|123/.test(error.message));
    assert.equal(sent[0], "CJ123@api@abcSECRET");
    assert.equal(make('  "" ').configured(), false);
});

test("CJ search opens single-variant products first, asks for stock when it is missing, and explains what it left out", async () => {
    const opened = [], ids = n => JSON.stringify(Array.from({ length: n }, (_, i) => ({ vid: "x" + i })));
    const list = [...Array.from({ length: 30 }, (_, i) => ({ id: "m" + i, variantInventories: ids(4) })), { id: "u", variantInventories: "not json" }, { id: "s", variantInventories: ids(1) }];
    const supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async url => {
        const { pathname, searchParams } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
        if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
        if (pathname.endsWith("/listV2")) return ok({ content: [{ productList: list }] });
        if (pathname.endsWith("/queryByVid")) return ok([{ countryCode: "CN", totalInventoryNum: 40 }]);
        if (pathname.endsWith("/product/query")) { const id = searchParams.get("pid"); opened.push(id); return ok({ productNameEn: "Item " + id, bigImage: "https://a.example/1.jpg", productImageSet: shots, variants: /^m/.test(id) ? [variant(id + "-S"), variant(id + "-M")] : [variant(id, { inventories: undefined })] }); }
        return ok([{ logisticAging: opened.at(-1) === "u" ? "10-18" : "6-10", logisticPrice: 3 }]);
    } });
    const stats = {}, rows = await supplier.search(["box"], { maxShipDays: 12, minStock: 5, stats });
    assert.deepEqual(opened, ["s", "u", "m0", "m1", "m2", "m3", "m4"]); // a few of the others are opened to see whether only the colour differs
    assert.deepEqual(rows.map(row => [row.sku, row.stock]), [["s", 40]]);
    assert.deepEqual(stats, { found: 32, variants: 30, opened: 7, slow: 1, fastest: 18, away: { SA: 1 } });
});

test("the choice grows towards 500 from changing phrases, and stops there", async () => {
    let made = 0; const phrases = [];
    const supplier = { configured: () => true, async search(q, o) { phrases.push(q[0] + "/" + o.page); return Array.from({ length: o.perQuery }, () => feedRow("C" + String(++made).padStart(4, "0"))); }, async refresh(sku) { return feedRow(sku); } };
    const { pilot } = pilotWith(supplier);
    pilot.update(1, { enabled: true, mode: "review", autoSource: true, dailyLimit: 1 });
    for (let i = 0; i < 20; i++) await pilot.start(1);
    const { total } = pilot.view(1).catalogue;
    assert.equal(total, 500);
    assert.ok(new Set(phrases).size > 20);
    pilot.close();
});

test("a full store trades one week-old product for a stronger one, and only when the scout names it", async () => {
    const now = { value: Date.parse("2026-12-22T09:00:00Z") }, db = new Database(":memory:"), tasks = new Map(), hidden = [], prompts = [];
    let research = { ideas: [], picks: [{ sku: "A1", score: 90, why: "طلب" }] };
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent, input) {
        assert.ok(input.length <= 4000); prompts.push(input);
        const id = String(tasks.size + 1);
        tasks.set(id, { status: "completed", text: JSON.stringify(agent === "ARABIC_COPYWRITER" ? { title: "منتج", intro: "أنيق", benefits: ["خفيف"] } : agent === "OFFER_PRICING_ANALYST" ? { decision: "approve", reason: "مناسب" } : research) });
        return id;
    } };
    const pilot = createAutopilot(db, { runtime, pollMs: 1, clock: () => now.value, publisher: { configured: () => true, async list(_s, item) { return { id: item.sku, url: null }; }, async hide(_s, id) { hidden.push(id); } } });
    pilot.importRows(1, ["A1", "B2", ...Array.from({ length: 200 }, (_, i) => "Z" + i)].map(sku => feedRow(sku, { supplier: "mine", name: "A fairly long supplier product name for " + sku })));
    pilot.update(1, { enabled: true, mode: "publish", maxProducts: 1, dailyLimit: 3 });
    assert.equal((await pilot.start(1)).listed, 1);
    research = { ideas: [], picks: [{ sku: "B2", score: 95, why: "أقوى" }], drop: { sku: "A1", why: "طلب أضعف" } };
    now.value += 2 * 86_400_000;
    assert.equal((await pilot.start(1)).full, true); // too new to replace
    now.value += 6 * 86_400_000;
    const kept = research; research = { ideas: [], picks: kept.picks };
    assert.equal((await pilot.start(1)).listed, 0); // nothing named: the store stays as it is
    research = kept;
    const swapped = await pilot.start(1);
    assert.deepEqual([swapped.listed, swapped.swapped, hidden], [1, 1, ["A1"]]);
    pilot.close();
});

test("with several countries the price carries the dearest shipping, and a product must reach all of them in time", async () => {
    const freight = { SA: [{ logisticAging: "6-10", logisticPrice: 3 }], AU: [{ logisticAging: "7-11", logisticPrice: 6 }], CA: [{ logisticAging: "15-25", logisticPrice: 4 }] };
    const supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async (url, options) => {
        const { pathname } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
        if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
        if (pathname.endsWith("/listV2")) return ok({ content: [{ productList: [{ id: "p1" }] }] });
        if (pathname.endsWith("/product/query")) return ok(products.p1);
        return ok(freight[JSON.parse(options.body).endCountryCode]);
    } });
    const look = async countries => { const stats = {}; return { stats, rows: await supplier.search(["x"], { countries, maxShipDays: 12, minStock: 5, stats }) }; };
    assert.equal((await look(["SA"])).rows[0].shipping, 11.25);
    assert.equal((await look(["SA", "AU"])).rows[0].shipping, 22.5);
    const blocked = await look(["SA", "AU", "CA"]);
    assert.equal(blocked.rows.length, 0);
    assert.deepEqual(blocked.stats.away, { CA: 1 });
    assert.equal((await supplier.refresh("CJ1", { countries: ["SA", "CA"], maxShipDays: 12 })), null);
});

test("opening the world adds an English page, clears choices priced for the old countries, and keeps prompts in size", async () => {
    const { COUNTRIES } = require("../services/profitRules"), db = new Database(":memory:"), tasks = new Map(), pages = [];
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent, input) {
        assert.ok(input.length <= 4000, agent + " " + input.length);
        const id = String(tasks.size + 1);
        tasks.set(id, { status: "completed", text: JSON.stringify(input.startsWith("Write the English") ? { title: "Hair clip", intro: "Simple <b>clip</b>.", benefits: ["Light"] } :
            agent === "ARABIC_COPYWRITER" ? { title: "مشبك", intro: "أنيق", benefits: ["خفيف"] } : agent === "OFFER_PRICING_ANALYST" ? { decision: "approve", reason: "مناسب" } :
            { ideas: [], picks: [{ sku: "S001", score: 90, why: "عملي" }] }) });
        return id;
    } };
    const pilot = createAutopilot(db, { runtime, pollMs: 1, clock: () => Date.parse("2026-12-22T09:00:00Z"), publisher: { configured: () => true, async list(_s, item) { pages.push(item); return { id: "1", url: null }; }, async hide() {} } });
    assert.throws(() => pilot.update(1, { countries: ["DE"] }), RangeError);
    assert.throws(() => pilot.update(1, { countries: [] }), RangeError);
    const rows = Array.from({ length: 80 }, (_, i) => feedRow("S" + String(i).padStart(3, "0"), { name: "A fairly long supplier product name number " + i }));
    pilot.importRows(1, rows);
    pilot.update(1, { enabled: true, mode: "publish", dailyLimit: 1, countries: Object.keys(COUNTRIES) });
    assert.equal(pilot.view(1).catalogue.total, 0);
    pilot.importRows(1, rows);
    pilot.update(1, { countries: Object.keys(COUNTRIES).reverse() }); // same countries: nothing is cleared
    assert.equal((await pilot.start(1)).listed, 1);
    assert.equal(pages[0].title, "مشبك | Hair clip");
    assert.match(pages[0].html, /lang="en"><p>Simple &lt;b&gt;clip/);
    pilot.close();
});

test("US stock is searched, priced and refreshed from the US warehouse for US shoppers only", async () => {
    const { supplier, seen } = cj();
    const [found] = await supplier.search(["clip"], { origin: "US", countries: ["US"], maxShipDays: 12, minStock: 5 });
    assert.equal(found.origin, "US");
    assert.equal(found.stock, 9); // the US shelf, not the Chinese one
    assert.equal(seen.find(c => c.pathname.endsWith("/listV2")).searchParams.get("countryCode"), "US");
    const freight = seen.filter(c => c.pathname.endsWith("/freightCalculate"));
    assert.ok(freight.length && freight.every(c => c.body.startCountryCode === "US" && c.body.endCountryCode === "US"));

    const lanes = [], hidden = [], pages = [], tasks = new Map(), prompts = [], now = { value: Date.parse("2026-12-22T09:00:00Z") };
    const feed = { configured: () => true, async search(_q, o) { lanes.push(o.origin + ":" + o.countries); return [feedRow(o.origin === "US" ? "U1" : "C1", { origin: o.origin })]; },
        async refresh(sku, o) { lanes.push("refresh " + sku + ":" + o.origin + ":" + o.countries); return feedRow(sku, { origin: o.origin }); } };
    const runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent, input) {
        prompts.push({ agent, input }); const id = String(tasks.size + 1);
        tasks.set(id, { status: "completed", text: JSON.stringify(input.startsWith("Write the English") ? { title: "Clip", intro: "Simple.", benefits: ["Light"] } : agent === "ARABIC_COPYWRITER" ? { title: "مشبك", intro: "أنيق", benefits: ["خفيف"] } :
            agent === "OFFER_PRICING_ANALYST" ? { decision: "approve", reason: "مناسب" } : { ideas: [], picks: ["U1", "C1"].map(sku => ({ sku, score: 90, why: "عملي" })) }) });
        return id;
    } };
    const pilot = createAutopilot(new Database(":memory:"), { runtime, supplier: feed, pollMs: 1, clock: () => now.value, publisher: { configured: () => true,
        async list(store, item) { pages.push(store + ":" + item.sku + ":" + item.title); return { id: item.sku, url: null }; }, async hide(_s, id) { hidden.push(id); } } });
    pilot.update(1, { enabled: true, mode: "publish", autoSource: true, stores: ["salla", "shopify"], countries: ["SA", "US"] });
    assert.equal((await pilot.start(1)).listed, 2);
    assert.deepEqual([...new Set(lanes)].sort(), ["CN:SA", "US:US"]);
    assert.deepEqual(pages.sort(), ["salla:C1:مشبك | Clip", "shopify:C1:مشبك | Clip", "shopify:U1:Clip | مشبك"]);
    const checks = prompts.filter(p => p.agent === "OFFER_PRICING_ANALYST").map(p => /in: ([^.]+)\./.exec(p.input)[1]);
    assert.deepEqual(checks.sort(), ["Saudi Arabia", "United States"]);
    pilot.update(1, { countries: ["SA"] });
    await pilot.start(1);
    assert.ok(lanes.includes("refresh C1:CN:SA") && !lanes.some(l => l.startsWith("refresh U1")));
    assert.deepEqual(hidden, ["U1"]);
    pilot.close();
});

test("the owner learns when a longer wait makes shipping much cheaper, and a new limit reprices the choices", async () => {
    const supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async url => {
        const { pathname } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
        if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
        if (pathname.endsWith("/listV2")) return ok({ content: [{ productList: [{ id: "p1" }] }] });
        if (pathname.endsWith("/product/query")) return ok(products.p1);
        return ok([{ logisticAging: "5-9", logisticPrice: 16 }, { logisticAging: "10-18", logisticPrice: 4 }, { logisticAging: "30-60", logisticPrice: 1 }]);
    } });
    const stats = {}, tight = await supplier.search(["x"], { maxShipDays: 12, minStock: 5, stats });
    assert.deepEqual([tight.length, stats.dearShipping], [0, 1]); // 60 of shipping on a 15 product never meets a local price
    assert.deepEqual(stats.cheaper, { count: 1, days: 18, now: 60, then: 15 });
    assert.equal((await supplier.search(["x"], { maxShipDays: 20, minStock: 5 }))[0].shipping, 15);

    const pages = [], feed = { configured: () => true, async search() { return [feedRow("S1")]; }, async refresh(sku) { return feedRow(sku); } };
    const tasks = new Map(), runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent) { const id = String(tasks.size + 1);
        tasks.set(id, { status: "completed", text: JSON.stringify(agent === "ARABIC_COPYWRITER" ? { title: "مشبك", intro: "أنيق", benefits: ["خفيف"] } : agent === "OFFER_PRICING_ANALYST" ? { decision: "approve", reason: "مناسب" } : { ideas: [], picks: [{ sku: "S1", score: 90, why: "x" }] }) }); return id; } };
    const pilot = createAutopilot(new Database(":memory:"), { runtime, supplier: feed, pollMs: 1, publisher: { configured: () => true, async list(_s, item) { pages.push(item.html); return { id: "1", url: null }; }, async hide() {} } });
    pilot.importRows(1, [feedRow("S1"), feedRow("S2")]);
    pilot.update(1, { enabled: true, mode: "publish", autoSource: true, maxShipDays: 20 });
    assert.equal(pilot.view(1).catalogue.total, 0);
    assert.equal((await pilot.start(1)).listed, 1);
    assert.match(pages[0], /حتى 20 يومًا/);
    pilot.close();
});

test("changing the delivery limit or countries during a cycle stops it, and no old price gets in", async () => {
    for (const stage of ["search", "approval"]) {
        let pilot, changed = false;
        const change = () => { if (!changed) { changed = true; pilot.update(1, { maxShipDays: 20 }); } };
        const feed = { configured: () => true, async search() { if (stage === "search") change(); return [feedRow("S1")]; }, async refresh(sku) { return feedRow(sku); } };
        const tasks = new Map(), listed = [], runtime = { activeOwnerId: () => 1, ready: () => true, result: (_o, id) => tasks.get(id), submit(_o, agent) { const id = String(tasks.size + 1);
            if (agent === "OFFER_PRICING_ANALYST") change();
            tasks.set(id, { status: "completed", text: JSON.stringify(agent === "ARABIC_COPYWRITER" ? { title: "مشبك", intro: "أنيق", benefits: ["خفيف"] } : agent === "OFFER_PRICING_ANALYST" ? { decision: "approve", reason: "مناسب" } : { ideas: [], picks: [{ sku: "S1", score: 90, why: "x" }] }) }); return id; } };
        pilot = createAutopilot(new Database(":memory:"), { runtime, supplier: feed, pollMs: 1, publisher: { configured: () => true, async list(_s, item) { listed.push(item.sku); return { id: "1", url: null }; }, async hide() {} } });
        pilot.update(1, { enabled: true, mode: "publish", autoSource: true });
        const stopped = await pilot.start(1), view = pilot.view(1);
        assert.equal(stopped.ok, false);
        assert.match(stopped.message, /ابدأ دورة جديدة/);
        assert.deepEqual([view.catalogue.total, view.items.length, listed.length], [0, 0, 0]);
        assert.equal((await pilot.start(1)).listed, 1);
        pilot.close();
    }
});

test("the CJ check quotes real shipping per country, and a missing quote does not fail it", async () => {
    let empty = false;
    const supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async (url, options) => {
        const { pathname } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
        if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
        if (pathname.endsWith("/listV2")) return ok(empty ? null : { content: [{ productList: [{ id: "p1" }] }] });
        if (pathname.endsWith("/product/query")) return ok(products.p1);
        return ok(JSON.parse(options.body).endCountryCode === "SA" ? [{ logisticName: "Fast", logisticAging: "5-9", logisticPrice: 6, totalPostageFee: 17 }, { logisticName: "Slow", logisticAging: "10-18", logisticPrice: 5 }] : []);
    } });
    const { text } = await supplier.check({ countries: ["SA", "AE", "US"] });
    assert.match(text, /SA: Slow 10-18 يومًا 5\$، Fast 5-9 يومًا 6\$ \(الإجمالي 17\$\) \| AE: لا توجد طريقة شحن$/);
    empty = true;
    assert.match((await supplier.check()).text, /^متصل/);
});

test("cheap products pass with cheap shipping; after several costly quotes the search moves to dearer products", async () => {
    const run = async usd => {
        const starts = []; let opened = 0;
        const supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async url => {
            const { pathname, searchParams } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
            if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
            if (pathname.endsWith("/listV2")) { starts.push(searchParams.get("startSellPrice")); return ok({ content: [{ productList: Array.from({ length: 20 }, (_, i) => ({ id: starts.length + "-" + i })) }] }); }
            if (pathname.endsWith("/product/query")) { opened++; return ok({ productNameEn: "Item", bigImage: "https://a.example/1.jpg", productImageSet: shots, variants: [variant(searchParams.get("pid"), { variantSellPrice: 1 })] }); }
            return ok([{ logisticAging: "5-9", logisticPrice: usd }]);
        } });
        const stats = {}, rows = [...await supplier.search(["a"], { maxShipDays: 12, minStock: 5, stats }), ...await supplier.search(["b"], { maxShipDays: 12, minStock: 5, stats })];
        return { rows: rows.length, starts, opened };
    };
    assert.deepEqual(await run(4), { rows: 6, starts: ["1", "1"], opened: 6 });
    assert.deepEqual(await run(16), { rows: 0, starts: ["1", "10"], opened: 20 }); // 5 checks, then 15 of the dearer ones
});

test("a product with fewer than three photos is left out and counted", async () => {
    for (const [set, kept] of [[["https://a.example/2.jpg"], 0], [JSON.stringify(["https://a.example/2.jpg", "https://a.example/3.jpg", "http://a.example/4.jpg"]), 1]]) {
        const supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async url => {
            const { pathname } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
            if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
            if (pathname.endsWith("/listV2")) return ok({ content: [{ productList: [{ id: "p1" }] }] });
            if (pathname.endsWith("/product/query")) return ok({ productNameEn: "Item", bigImage: "https://a.example/1.jpg", productImageSet: set, variants: [variant("P1")] });
            return ok([{ logisticAging: "7-12", logisticPrice: 5 }]);
        } });
        const stats = {}, rows = await supplier.search(["x"], { maxShipDays: 12, minStock: 5, stats });
        assert.equal(rows.length, kept);
        assert.equal(stats.photos ?? 0, 1 - kept);
        if (kept) assert.equal(rows[0].images.length, 3);
    }
});

const colours = (keys, extra = {}) => ({ productNameEn: "Desk lamp", categoryName: "Home", productKeyEn: "Color", bigImage: "https://cf.example/all.jpg",
    productImageSet: [...shots, "https://cf.example/red.jpg", "https://cf.example/black.jpg", "https://cf.example/c.jpg"],
    variants: keys.map((key, i) => variant("CJ9-" + key, { variantKey: key, variantImage: `https://cf.example/${key.toLowerCase()}.jpg`, inventories: [{ countryCode: "CN", totalInventory: 100 + i }] })), ...extra });
const shop = product => createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async url => {
    const { pathname } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
    if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
    if (pathname.endsWith("/listV2")) return ok({ content: [{ productList: [{ id: "m", variantInventories: JSON.stringify(product.variants.map(v => ({ vid: v.vid }))) }] }] });
    if (pathname.endsWith("/product/query")) return ok(product);
    return ok([{ logisticAging: "6-10", logisticPrice: 3 }]);
} });

test("a product that differs only in colour is offered as one named colour, shown in its own photo first", async () => {
    const options = { maxShipDays: 12, minStock: 5 }, supplier = shop(colours(["Red", "Black"]));
    const [row, ...more] = await supplier.search(["lamp"], options);
    assert.equal(more.length, 0); assert.equal(row.sku, "CJ9-Black"); assert.equal(row.name, "Desk lamp [Black]"); assert.equal(row.image, "https://cf.example/black.jpg");
    assert.equal(row.images[0], row.image); assert.ok(!row.images.includes("https://cf.example/red.jpg")); assert.equal(new Set(row.images).size, row.images.length);
    const again = await supplier.refresh("CJ9-Black", options);
    assert.deepEqual([again.sku, again.name, again.image], [row.sku, row.name, row.image]);
    // Sizes, unknown colours and colours without their own photo still stay out: the shopper could get something else than shown.
    for (const product of [colours(["S", "M"], { productKeyEn: "Size" }), colours(["Black-XL", "Red-S"], { productKeyEn: "Color-Size" }), colours(["Style A", "Style B"]),
        colours(["Black", "Red"], { variants: ["Black", "Red"].map(key => variant("X-" + key, { variantKey: key })) })]) {
        const stats = {}; assert.equal((await shop(product).search(["lamp"], { ...options, stats })).length, 0); assert.equal(stats.variants, 1);
    }
});

test("shipping dearer than the product itself is left out, and a phrase with a known local price keeps to its ceiling", async () => {
    const quoted = (sell, freight) => createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async url => {
        const { pathname } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
        if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
        if (pathname.endsWith("/listV2")) return ok({ content: [{ productList: [{ id: "a" }] }] });
        if (pathname.endsWith("/product/query")) return ok({ productNameEn: "Watch box", bigImage: "https://a.example/1.jpg", productImageSet: shots, variants: [variant("W1", { variantSellPrice: sell })] });
        return ok([{ logisticAging: "6-10", logisticPrice: freight }]);
    } });
    const options = { maxShipDays: 12, minStock: 5 }, count = async (supplier, extra) => (await supplier.search(["x"], { ...options, ...extra })).length;
    assert.equal(await count(quoted(24, 28)), 0); // 90 + 105 SAR: the 195 landed cost the market refused
    assert.equal(await count(quoted(30, 20)), 1);
    assert.equal(await count(quoted(2, 6)), 1, "a cheap product with cheap shipping stays");
    assert.equal(await count(quoted(30, 20), { maxLanded: 100 }), 0);
});

test("reach names only the areas where every country gets the product in time and within the checkout delivery fee", async () => {
    const quote = { AE: [{ logisticAging: "6-10", logisticPrice: 8 }], KW: [{ logisticAging: "6-10", logisticPrice: 9 }], CA: [{ logisticAging: "7-11", logisticPrice: 8 }], AU: [{ logisticAging: "20-40", logisticPrice: 3 }] };
    const asked = [], supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async (url, options) => {
        const { pathname } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
        if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
        if (pathname.endsWith("/product/query")) return ok(products.p1);
        const country = JSON.parse(options.body).endCountryCode; asked.push(country); return ok(quote[country]);
    } });
    const areas = { gulf: ["AE", "KW"], world: ["CA", "AU"] };
    assert.deepEqual(await supplier.reach("CJ1", { areas, maxShipDays: 12, maxCost: 40 }), ["gulf"]); // AU is too slow
    assert.deepEqual(await supplier.reach("CJ1", { areas, maxShipDays: 40, maxCost: 40 }), ["gulf", "world"]);
    asked.length = 0;
    assert.deepEqual(await supplier.reach("CJ1", { areas: { gulf: ["AE", "KW"] }, maxShipDays: 12, maxCost: 20 }), []);
    assert.deepEqual(asked, ["AE"], "the first country that fails settles its area");
    assert.deepEqual(await supplier.reach("gone", { areas, maxShipDays: 12, maxCost: 40 }), []);
});

test("goods the agents may not sell are passed over before they cost a request or take a place", async () => {
    const opened = [], supplier = createCjSupplier({ gapMs: 0, env: { NEXUS_CJ_API_KEY: "k" }, fetchImpl: async (url, options) => {
        const { pathname, searchParams } = new URL(url), ok = data => new Response(JSON.stringify({ code: 200, result: true, data }));
        if (pathname.endsWith("/getAccessToken")) return ok({ accessToken: "t" });
        if (pathname.endsWith("/listV2")) return ok({ content: [{ productList: [{ id: "a", nameEn: "Rechargeable desk lamp" }, { id: "b", nameEn: "Handy item" }, { id: "c", nameEn: "Travel organizer" }] }] });
        if (pathname.endsWith("/product/query")) { const id = searchParams.get("pid"); opened.push(id); return ok({ productNameEn: id === "b" ? "Bluetooth speaker" : "Travel organizer", bigImage: "https://a.example/1.jpg", productImageSet: shots, variants: [variant("S" + id)] }); }
        return ok([{ logisticAging: "6-10", logisticPrice: 3 }]);
    } });
    const look = async refuse => { opened.length = 0; const stats = {}; return { stats, rows: (await supplier.search(["x"], { maxShipDays: 12, minStock: 5, perQuery: 1, stats, refuse })).map(row => row.sku) }; };
    const { rows, stats } = await look(item => /lamp|speaker/i.test(item.name));
    assert.deepEqual([rows, opened, stats.licence], [["Sc"], ["b", "c"], 2]);
    assert.deepEqual((await look()).rows, ["Sa"], "the owner still sees them when he decides himself");
});

test("a product sold both as one piece and as a set is left out, because its photos show more than the shopper gets", async () => {
    const options = { maxShipDays: 12, minStock: 5 };
    const mixed = (keys, prices) => { const product = colours(keys); product.variants.forEach((item, i) => { item.variantSellPrice = prices[i]; }); return product; };
    for (const product of [mixed(["Beige", "Beige 7 Pcs Set"], [4, 4]), mixed(["Beige", "Beige No. 1"], [4, 4]), mixed(["Beige", "Black"], [2, 12])]) {
        const stats = {}; assert.equal((await shop(product).search(["cubes"], { ...options, stats })).length, 0); assert.equal(stats.variants, 1);
    }
    assert.equal((await shop(mixed(["Beige", "Black"], [4, 4.2])).search(["cubes"], options)).length, 1);
});
