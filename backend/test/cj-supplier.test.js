"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { createCjSupplier, SupplierError, NAME } = require("../services/cjSupplier");
const { createAutopilot } = require("../services/autopilot");

const variant = (sku, extra = {}) => ({ vid: "v-" + sku, variantSku: sku, variantSellPrice: 4, variantWeight: 120, inventories: [{ countryCode: "CN", totalInventory: 300 }, { countryCode: "US", totalInventory: 9 }], ...extra });
const products = {
    p1: { productNameEn: "Hair claw clip", categoryName: "Hair", bigImage: "https://cf.example/1.jpg", variants: [variant("CJ1")] },
    p2: { productNameEn: "Dress", bigImage: "https://cf.example/2.jpg", variants: [variant("CJ2-S"), variant("CJ2-M")] },
    p3: { productNameEn: "Slow box", bigImage: "https://cf.example/3.jpg", variants: [variant("CJ3")] }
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
    assert.deepEqual(rows, [{ sku: "CJ1", name: "Hair claw clip", category: "Hair", supplier: NAME, cost: 15, shipping: 22.5, stock: 300, weight: 0.12, image: "https://cf.example/1.jpg", url: "" }]);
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
    assert.deepEqual((({ sourced, listed }) => ({ sourced, listed }))(await pilot.start(1)), { sourced: 4, listed: 2 });
    assert.deepEqual(queries[0], ["winter shawl"]);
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
        if (pathname.endsWith("/product/query")) { const id = searchParams.get("pid"); opened.push(id); return ok({ productNameEn: "Item " + id, bigImage: "https://a.example/1.jpg", variants: [variant(id, { inventories: undefined })] }); }
        return ok([{ logisticAging: opened.at(-1) === "u" ? "10-18" : "6-10", logisticPrice: 3 }]);
    } });
    const stats = {}, rows = await supplier.search(["box"], { maxShipDays: 12, minStock: 5, stats });
    assert.deepEqual(opened, ["s", "u"]);
    assert.deepEqual(rows.map(row => [row.sku, row.stock]), [["s", 40]]);
    assert.deepEqual(stats, { found: 32, variants: 30, opened: 2, slow: 1, fastest: 18 });
});
