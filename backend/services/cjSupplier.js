"use strict";

// Read-only CJ Dropshipping feed for the autopilot: finds in-stock products that reach the shopper's country in time and returns
// catalogue rows in SAR. It never creates or pays an order. The API key comes from the environment only.

const { readJson } = require("./boundedJson");

class SupplierError extends Error {}
const BASE = "https://developers.cjdropshipping.com/api2.0/v1";
const NAME = "CJ Dropshipping";
const USD_TO_SAR = 3.75; // official peg
// Cheap products are welcome while their shipping is cheap. Shipping above both twice the cost and 25 SAR cannot meet local prices,
// and once a cycle has met that several times, its remaining searches start from dearer products.
const tooDear = row => row.shipping > Math.max(row.cost * 2, 25), DEAR_LIMIT = 5, CHEAP_USD = 1, SOLID_USD = 10;
// A pasted key often brings its variable name, quotes, spaces or invisible marks along; none of these belong to a CJ key.
const cleanKey = raw => String(raw ?? "").replace(/^\s*NEXUS_CJ_API_KEY\s*=/, "").replace(/[\s"'`\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "");
// Says what is wrong with the shape of a refused key without showing any of it.
function keyFault(key) {
    if (/[*•]/.test(key)) return "المفتاح المحفوظ فيه نجوم، أي نُسخ وهو مخفي. انسخه بأيقونة النسخ في CJ";
    if (/@mcp@/i.test(key)) return "المحفوظ رمز MCP وليس مفتاح API. اختر النوع API Key في CJ";
    if (!/^CJ\d+@api@./i.test(key)) return `المفتاح المحفوظ لا يشبه مفتاح CJ (طوله ${key.length} حرفًا). يجب أن يبدأ بـ CJ ثم أرقام ثم @api@`;
    return `شكل المفتاح صحيح (طوله ${key.length} حرفًا) لكن CJ لا يعرفه. أنشئ مفتاحًا جديدًا وتأكد أن حالته Activated`;
}
const round = value => Math.round(value * 100) / 100;

// How many variants a list entry says it has; 0 when it does not say.
function variantCount(item) {
    try {
        const list = typeof item.variantInventories === "string" ? JSON.parse(item.variantInventories) : item.variantInventories;
        const ids = Array.isArray(list) ? list.map(entry => entry?.vid ?? entry?.variantId).filter(Boolean) : [];
        return new Set(ids).size;
    } catch { return 0; }
}

// The store page sells one exact option, so a product with colours or styles is offered as one named option. Sizes are left out:
// a single size on sale would be the wrong one for most shoppers.
const MAX_GRAMS = 700; // freight grows with weight, and heavy goods were the dearest to ship
const SIZED = /(^|[^a-z])(xxs|xs|s|m|l|\d*x+l|one size|free size)([^a-z]|$)|(^|[^a-z0-9.])\d{2,3}([^a-z0-9.]|$)|size|[\u3400-\u9fff]/i;
const optionOf = variant => String(variant.variantKey ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
const shelf = (variant, origin) => (variant.inventories ?? []).filter(place => place.countryCode === origin).reduce((sum, place) => sum + (Number(place.totalInventory) || 0), 0);
function sellable(variants, origin) {
    if (!Array.isArray(variants) || !variants.length) return null;
    if (variants.length === 1) return variants[0];
    if (variants.some(variant => !optionOf(variant) || SIZED.test(optionOf(variant)))) return null;
    return [...variants].sort((a, b) => shelf(b, origin) - shelf(a, origin))[0];
}

function createCjSupplier({ env = process.env, fetchImpl = globalThis.fetch, clock = Date.now, gapMs = 1100, timeoutMs = 30_000 } = {}) {
    let token = null, next = 0;
    const key = cleanKey(env.NEXUS_CJ_API_KEY);

    // CJ limits the request rate per account, so calls run one at a time with a gap.
    async function call(path, { params, body, auth = true } = {}) {
        const headers = { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...(auth ? { "CJ-Access-Token": await accessToken() } : {}) };
        const wait = next - Date.now();
        next = Math.max(next, Date.now()) + gapMs;
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        let response, result;
        try {
            response = await fetchImpl(BASE + path + (params ? "?" + new URLSearchParams(params) : ""), { method: body ? "POST" : "GET", redirect: "error",
                signal: AbortSignal.timeout(timeoutMs), headers, body: body ? JSON.stringify(body) : undefined });
        } catch { throw new SupplierError("CJ: تعذّر الاتصال بالمورد"); }
        if (response.status === 401) { token = null; throw new SupplierError("CJ: مفتاح الربط غير صالح"); }
        if (response.status === 429) { await response.body?.cancel().catch(() => {}); throw new SupplierError("CJ: تجاوزنا حد الطلبات. نعيد المحاولة في الدورة القادمة"); }
        try { result = await readJson(response, 4 * 1024 * 1024); } catch { throw new SupplierError("CJ: رد غير مفهوم من المورد"); }
        if (Number(result.code) === 1600005) throw new SupplierError("CJ: " + keyFault(key) + " (1600005)");
        if (!response.ok || result.result !== true) throw new SupplierError("CJ: رفض المورد الطلب (" + (Number(result.code) || response.status) + ")");
        return result.data;
    }

    async function accessToken() {
        if (token && token.until > clock()) return token.value;
        const data = await call("/authentication/getAccessToken", { body: { apiKey: key }, auth: false });
        if (!data?.accessToken) throw new SupplierError("CJ: لم يصدر رمز وصول");
        token = { value: data.accessToken, until: clock() + 12 * 3_600_000 };
        return token.value;
    }

    // One price is shown everywhere, so it carries the dearest shipping among the owner's countries, and a product that cannot reach
    // every one of them in time is left out. The first country that fails ends the check and is counted for the owner.
    async function dearestShipping(vid, { countries = ["SA"], ...options }) {
        let dearest = null;
        for (const country of countries) {
            const freight = await shipping(vid, { ...options, country });
            if (!freight) { if (options.stats) { options.stats.away ??= {}; options.stats.away[country] = (options.stats.away[country] ?? 0) + 1; } return null; }
            if (!dearest || freight.cost > dearest.cost) dearest = freight;
        }
        return dearest;
    }

    // Cheapest shipping method whose slowest estimate still meets the owner's delivery limit.
    async function shipping(vid, { origin = "CN", country, maxShipDays, stats = {} }) {
        const options = await call("/logistic/freightCalculate", { body: { startCountryCode: origin, endCountryCode: country, products: [{ quantity: 1, vid }] } });
        const priced = (Array.isArray(options) ? options : []).map(option => ({ days: Math.max(...(String(option.logisticAging ?? "").match(/\d+/g) ?? [Infinity]).map(Number)),
            cost: Math.max(Number(option.totalPostageFee) || 0, Number(option.logisticPrice) || 0) }))
            .filter(option => option.cost > 0 && Number.isFinite(option.days));
        const best = priced.filter(option => option.days <= maxShipDays).sort((a, b) => a.cost - b.cost)[0] ?? null;
        // Counts products whose shipping would cost at most two thirds with a longer wait, and the wait and saving seen.
        const longer = best && priced.filter(option => option.days > maxShipDays && option.days <= 30 && option.cost <= best.cost * 2 / 3).sort((a, b) => a.cost - b.cost)[0];
        if (longer) {
            const seen = stats.cheaper ??= { count: 0, days: 0, now: 0, then: 0 };
            seen.count++; seen.days = Math.max(seen.days, longer.days); seen.now += best.cost * USD_TO_SAR; seen.then += longer.cost * USD_TO_SAR;
        }
        if (!best && priced.length) { stats.slow = (stats.slow ?? 0) + 1; stats.fastest = Math.min(stats.fastest ?? Infinity, ...priced.map(option => option.days)); }
        else if (!best) stats.noShipping = (stats.noShipping ?? 0) + 1;
        return best;
    }

    // The product answer usually carries stock per country; when it does not, the stock endpoint is asked.
    async function stockIn(origin, variant) {
        const places = Array.isArray(variant.inventories) && variant.inventories.length ? variant.inventories
            : await call("/product/stock/queryByVid", { params: { vid: variant.vid } });
        return (Array.isArray(places) ? places : []).filter(place => place.countryCode === origin)
            .reduce((sum, place) => sum + (Number(place.totalInventory ?? place.totalInventoryNum ?? place.storageNum) || 0), 0);
    }

    async function toRow(product, variant, options) {
        const cost = Number(variant.variantSellPrice), weight = Number(variant.variantWeight);
        const stats = options.stats ?? {}, skip = reason => { stats[reason] = (stats[reason] ?? 0) + 1; return null; };
        if (!(cost > 0) || !(weight > 0) || !variant.vid) return skip("incomplete");
        const origin = options.origin ?? "CN", stock = await stockIn(origin, variant);
        if (!stock || stock < (options.minStock ?? 0)) return skip("stock");
        const freight = await dearestShipping(variant.vid, options);
        return freight && { sku: variant.variantSku, name: product.variants.length > 1 && optionOf(variant) ? String(product.productNameEn).slice(0, 105) + " - option: " + optionOf(variant) : product.productNameEn, category: product.categoryName ?? "", supplier: NAME, cost: round(cost * USD_TO_SAR),
            shipping: round(freight.cost * USD_TO_SAR), stock, weight: weight / 1000, image: product.variants.length > 1 && variant.variantImage || product.bigImage, url: "", origin };
    }

    return {
        NAME,
        configured: () => Boolean(key),
        // Also quotes one light product, so the owner sees CJ's real shipping prices next to the limit in force.
        async check({ countries = ["SA"] } = {}) {
            const data = await call("/product/listV2", { params: { keyWord: "organizer", page: 1, size: 20, countryCode: "CN" } });
            const ok = "متصل، والبحث عن المنتجات يعمل";
            const item = (data?.content ?? []).flatMap(block => block.productList ?? []).find(entry => entry.id);
            const variant = item && (await call("/product/query", { params: { pid: item.id } }))?.variants?.find(entry => entry.vid && Number(entry.variantWeight) > 0);
            if (!variant) return { text: ok };
            const quotes = [];
            for (const country of countries.filter(code => code !== "US").slice(0, 2)) {
                const options = await call("/logistic/freightCalculate", { body: { startCountryCode: "CN", endCountryCode: country, products: [{ quantity: 1, vid: variant.vid }] } });
                const list = (Array.isArray(options) ? options : []).map(option => ({ name: String(option.logisticName ?? "").slice(0, 40), days: String(option.logisticAging ?? "?").slice(0, 12),
                    base: Number(option.logisticPrice) || 0, total: Number(option.totalPostageFee) || 0 })).sort((a, b) => Math.max(a.base, a.total) - Math.max(b.base, b.total)).slice(0, 4);
                quotes.push(country + ": " + (list.length ? list.map(q => `${q.name} ${q.days} يومًا ${q.base}$` + (q.total && q.total !== q.base ? ` (الإجمالي ${q.total}$)` : "")).join("، ") : "لا توجد طريقة شحن"));
            }
            return { text: ok + (quotes.length ? `. أسعار شحن منتج وزنه ${Number(variant.variantWeight)} غرامًا، ${quotes.join(" | ")}` : "") };
        },
        // Single-variant products come first, then one named option of products with colours or styles (see sellable).
        // stats, when given, counts why products were left out, so an empty search can be explained to the owner.
        async search(queries, { perQuery = 3, origin = "CN", countries = ["SA"], maxShipDays, minStock, known = new Set(), stats = {}, page = 1 }) {
            const rows = [], seen = new Set(), count = reason => { stats[reason] = (stats[reason] ?? 0) + 1; };
            for (const keyWord of queries) {
                const solid = (stats.dearShipping ?? 0) >= DEAR_LIMIT;
                const data = await call("/product/listV2", { params: { keyWord, page, size: 100, orderBy: 1, sort: "desc", countryCode: origin, startWarehouseInventory: minStock, startSellPrice: solid ? SOLID_USD : CHEAP_USD } });
                const found = (data?.content ?? []).flatMap(block => block.productList ?? []).filter(item => item.id && !seen.has(item.id));
                stats.found = (stats.found ?? 0) + found.length;
                // Products the list shows as single go first, then the ones it says nothing about, then those with several options.
                const single = [], unknown = [], several = [];
                for (const item of found) {
                    seen.add(item.id);
                    // A variant SKU starts with its product's SKU, so products we hold are recognised without opening them.
                    if (item.sku && [...known].some(sku => sku.startsWith(item.sku))) { count("known"); continue; }
                    const size = variantCount(item);
                    (size === 1 ? single : size ? several : unknown).push(item);
                }
                let kept = 0;
                for (const { id } of [...single, ...unknown, ...several].slice(0, 20)) {
                    if (kept >= perQuery || (!solid && (stats.dearShipping ?? 0) >= DEAR_LIMIT)) break;
                    count("opened");
                    const product = await call("/product/query", { params: { pid: id } });
                    const variant = sellable(product?.variants, origin);
                    if (!variant) { count("variants"); continue; }
                    if (known.has(variant.variantSku)) { count("known"); continue; }
                    if (Number(variant.variantWeight) > MAX_GRAMS) { count("heavy"); continue; }
                    const row = await toRow(product, variant, { origin, countries, maxShipDays, minStock, stats });
                    if (row && tooDear(row)) { count("dearShipping"); continue; }
                    if (row) { rows.push(row); kept++; }
                }
            }
            return rows;
        },
        // Current cost, stock and shipping of one listed SKU. null means it can no longer be sold on these terms.
        async refresh(sku, { origin = "CN", countries = ["SA"], maxShipDays }) {
            const product = await call("/product/query", { params: { variantSku: sku } });
            const variant = product?.variants?.find(item => item.variantSku === sku);
            return variant ? toRow(product, variant, { origin, countries, maxShipDays }) : null;
        }
    };
}

module.exports = { createCjSupplier, SupplierError, NAME };
