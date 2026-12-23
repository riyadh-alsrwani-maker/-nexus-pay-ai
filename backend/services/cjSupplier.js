"use strict";

// Read-only CJ Dropshipping feed for the autopilot: finds in-stock products that reach the shopper's country in time and returns
// catalogue rows in SAR. It never creates or pays an order. The API key comes from the environment only.

const { readJson } = require("./boundedJson");

class SupplierError extends Error {}
const BASE = "https://developers.cjdropshipping.com/api2.0/v1";
const NAME = "CJ Dropshipping";
const USD_TO_SAR = 3.75; // official peg
const round = value => Math.round(value * 100) / 100;

function createCjSupplier({ env = process.env, fetchImpl = globalThis.fetch, clock = Date.now, gapMs = 1100, timeoutMs = 30_000 } = {}) {
    let token = null, next = 0;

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
        if (!response.ok || result.result !== true) throw new SupplierError("CJ: رفض المورد الطلب (" + (Number(result.code) || response.status) + ")");
        return result.data;
    }

    async function accessToken() {
        if (token && token.until > clock()) return token.value;
        const data = await call("/authentication/getAccessToken", { body: { apiKey: env.NEXUS_CJ_API_KEY }, auth: false });
        if (!data?.accessToken) throw new SupplierError("CJ: لم يصدر رمز وصول");
        token = { value: data.accessToken, until: clock() + 12 * 3_600_000 };
        return token.value;
    }

    // Cheapest shipping method whose slowest estimate still meets the owner's delivery limit.
    async function shipping(vid, { country, maxShipDays }) {
        const options = await call("/logistic/freightCalculate", { body: { startCountryCode: "CN", endCountryCode: country, products: [{ quantity: 1, vid }] } });
        return (Array.isArray(options) ? options : []).map(option => ({ days: Math.max(...(String(option.logisticAging ?? "").match(/\d+/g) ?? [Infinity]).map(Number)),
            cost: Math.max(Number(option.totalPostageFee) || 0, Number(option.logisticPrice) || 0) }))
            .filter(option => option.cost > 0 && option.days <= maxShipDays).sort((a, b) => a.cost - b.cost)[0] ?? null;
    }

    async function toRow(product, variant, options) {
        const cost = Number(variant.variantSellPrice), weight = Number(variant.variantWeight);
        const stock = (variant.inventories ?? []).filter(place => place.countryCode === "CN").reduce((sum, place) => sum + (Number(place.totalInventory) || 0), 0);
        if (!(cost > 0) || !(weight > 0) || !stock || !variant.vid) return null;
        const freight = await shipping(variant.vid, options);
        return freight && { sku: variant.variantSku, name: product.productNameEn, category: product.categoryName ?? "", supplier: NAME, cost: round(cost * USD_TO_SAR),
            shipping: round(freight.cost * USD_TO_SAR), stock, weight: weight / 1000, image: product.bigImage, url: "" };
    }

    return {
        NAME,
        configured: () => Boolean(env.NEXUS_CJ_API_KEY),
        async check() {
            await call("/product/listV2", { params: { keyWord: "organizer", page: 1, size: 1 } });
            return { text: "متصل، والبحث عن المنتجات يعمل" };
        },
        // Only single-variant products: the store pages have no size or colour choice, so a multi-variant item would ship the wrong one.
        async search(queries, { perQuery = 3, country = "SA", maxShipDays, minStock, known = new Set() }) {
            const rows = [], seen = new Set();
            for (const keyWord of queries) {
                const data = await call("/product/listV2", { params: { keyWord, page: 1, size: 20, orderBy: 1, sort: "desc", countryCode: "CN", startWarehouseInventory: minStock } });
                const found = (data?.content ?? []).flatMap(block => block.productList ?? []).filter(item => item.id && !seen.has(item.id));
                let kept = 0;
                for (const { id } of found.slice(0, 8)) {
                    if (kept >= perQuery) break;
                    seen.add(id);
                    const product = await call("/product/query", { params: { pid: id } });
                    if (product?.variants?.length !== 1 || known.has(product.variants[0].variantSku)) continue;
                    const row = await toRow(product, product.variants[0], { country, maxShipDays });
                    if (row && row.stock >= minStock) { rows.push(row); kept++; }
                }
            }
            return rows;
        },
        // Current cost, stock and shipping of one listed SKU. null means it can no longer be sold on these terms.
        async refresh(sku, { country = "SA", maxShipDays }) {
            const product = await call("/product/query", { params: { variantSku: sku } });
            const variant = product?.variants?.find(item => item.variantSku === sku);
            return variant ? toRow(product, variant, { country, maxShipDays }) : null;
        }
    };
}

module.exports = { createCjSupplier, SupplierError, NAME };
