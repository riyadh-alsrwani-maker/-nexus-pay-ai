"use strict";

// Lists supplier products in the owner's own Salla and Shopify stores. Credentials come from environment variables only.
// Both paths look the product up first (Salla by SKU, Shopify by handle), so a retry updates instead of duplicating.

const { readJson } = require("./boundedJson");
const { AREAS } = require("./profitRules");

class PublishError extends Error {}
const SHOPIFY_VERSION = "2026-10";

const ORDER = `id name test createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus phone email risk { recommendation }
    currentTotalPriceSet { shopMoney { amount currencyCode } } shippingAddress { name address1 address2 city province zip countryCodeV2 phone }
    lineItems(first: 100) { nodes { id sku currentQuantity unfulfilledQuantity requiresShipping } }`;
const readOrder = node => ({ id: node.id, name: node.name, test: node.test, createdAt: node.createdAt, cancelled: Boolean(node.cancelledAt), financial: node.displayFinancialStatus, fulfillment: node.displayFulfillmentStatus,
    risk: node.risk?.recommendation ?? "NONE", total: Number(node.currentTotalPriceSet.shopMoney.amount), currency: node.currentTotalPriceSet.shopMoney.currencyCode, email: node.email ?? "",
    lines: node.lineItems.nodes.map(line => ({ id: line.id, sku: line.sku, quantity: Math.min(line.currentQuantity, line.unfulfilledQuantity), physical: line.requiresShipping })),
    address: node.shippingAddress && { name: node.shippingAddress.name, address1: node.shippingAddress.address1, address2: node.shippingAddress.address2 ?? "", city: node.shippingAddress.city, province: node.shippingAddress.province ?? "",
        zip: node.shippingAddress.zip ?? "", country: node.shippingAddress.countryCodeV2, phone: node.shippingAddress.phone || node.phone || "" } });
const photos = item => item.images?.length ? item.images : [item.image];
const US_PROFILE = "MIRACLE US";
function createPublisher({ env = process.env, fetchImpl = globalThis.fetch, clock = Date.now, timeoutMs = 30_000 } = {}) {
    let shopifyToken = null;
    // Spaces and line breaks come along easily when a value is pasted into Railway.
    const link = { get shop() { return (env.NEXUS_SHOPIFY_SHOP ?? "").trim(); }, get clientId() { return (env.NEXUS_SHOPIFY_CLIENT_ID ?? "").trim(); }, get clientSecret() { return (env.NEXUS_SHOPIFY_CLIENT_SECRET ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim(); } };

    // Says what kind of value was pasted, so the owner knows what to copy instead. Never includes any part of it.
    function secretFault() {
        const secret = link.clientSecret;
        if (secret === link.clientId) return "غير صحيح: لصقت المعرّف (Client ID) مكان السر";
        if (/[•●∙·*]{3}/.test(secret)) return "غير صحيح: نُسخت نقاط الإخفاء بدل السر. استخدم زر النسخ بجانبه";
        if (/^(?:shp(?!ss_)[a-z]{2}|atkn)_/i.test(secret)) return "غير صحيح: هذه القيمة رمز وصول، وليست Client secret";
        if (/^(?:shpss_)?[a-f0-9]{32}$/i.test(secret)) return "سليم الشكل لكنه غير صحيح: يخص تطبيقًا آخر أو أُلغي. انسخه من صفحة إعدادات MIRACLE Agents نفسها";
        return "غير صحيح: القيمة ناقصة أو فيها زيادة";
    }
    async function call(store, url, { method = "GET", headers = {}, body } = {}) {
        let response;
        try {
            response = await fetchImpl(url, { method, redirect: "error", signal: AbortSignal.timeout(timeoutMs),
                headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
                body: body ? JSON.stringify(body) : undefined });
        } catch { throw new PublishError(store + ": تعذّر الاتصال بالمتجر"); }
        if (!response.ok) {
            // Shopify answers a refused link with a short code; only the known ones are turned into advice, the rest stays unread.
            const said = store === "Shopify" && response.status === 400 && url.endsWith("/access_token") ? String((await response.text().catch(() => "")).slice(0, 4000)) : (await response.body?.cancel().catch(() => {}), "");
            // The client ID is public. Its last characters let the owner compare it with the app in Shopify.
            const used = "المعرّف في Railway ينتهي بـ " + link.clientId.slice(-5);
            if (/shop_not_permitted/i.test(said)) throw new PublishError("Shopify: التطبيق والمتجر ليسا في المؤسسة نفسها في Dev Dashboard. " + used);
            if (/application_cannot_be_found/i.test(said)) throw new PublishError("Shopify: لا يعرف Shopify تطبيقًا بهذا المعرّف. " + used);
            if (/app_not_installed|not installed/i.test(said)) throw new PublishError("Shopify: التطبيق صاحب هذا المعرّف غير مثبّت على المتجر. " + used);
            if (/invalid_client|client[_ ]secret/i.test(said)) throw new PublishError("Shopify: السر (NEXUS_SHOPIFY_CLIENT_SECRET) " + secretFault() + ". " + used);
            throw new PublishError(store + ": " + (response.status === 401 || response.status === 403 ? "رمز الربط غير صالح أو انتهت صلاحيته" :
                response.status === 422 ? "رفض المتجر بيانات المنتج" : "رد المتجر HTTP " + response.status));
        }
        try { return await readJson(response); } catch { throw new PublishError(store + ": رد غير مفهوم من المتجر"); }
    }

    const salla = {
        configured: () => Boolean(env.NEXUS_SALLA_ACCESS_TOKEN),
        headers: () => ({ Authorization: "Bearer " + env.NEXUS_SALLA_ACCESS_TOKEN }),
        async list(item, visible) {
            const base = "https://api.salla.dev/admin/v2/products";
            const found = await call("سلة", base + "?keyword=" + encodeURIComponent(item.sku), { headers: this.headers() });
            const existing = (found.data ?? []).find(product => product.sku === item.sku);
            const body = { name: item.title, price: item.price, cost_price: item.cost, quantity: item.stock, description: item.html, sku: item.sku,
                status: visible ? "sale" : "hidden", require_shipping: true, weight: item.weight, weight_type: "kg" };
            if (!existing) Object.assign(body, { product_type: "product", images: photos(item).map((url, i) => ({ original: url, thumbnail: url, alt: item.title, default: i === 0, sort: i + 1 })) });
            const result = await call("سلة", existing ? base + "/" + existing.id : base, { method: existing ? "PUT" : "POST", headers: this.headers(), body });
            const id = result.data?.id ?? existing?.id;
            if (!id) throw new PublishError("سلة: لم يؤكد المتجر إنشاء المنتج");
            return { id: String(id), url: result.data?.urls?.customer ?? result.data?.url ?? null };
        },
        async check() {
            await call("سلة", "https://api.salla.dev/admin/v2/products?per_page=1", { headers: this.headers() });
            return { text: "متصل، ويقرأ المنتجات" };
        },
        async hide(id) {
            await call("سلة", "https://api.salla.dev/admin/v2/products/" + encodeURIComponent(id), { method: "PUT", headers: this.headers(), body: { status: "hidden" } });
        }
    };

    const shopify = {
        configured: () => /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(link.shop) && Boolean(link.clientId && link.clientSecret),
        async token() {
            if (shopifyToken && shopifyToken.until > clock()) return shopifyToken.value;
            const result = await call("Shopify", "https://" + link.shop + "/admin/oauth/access_token", { method: "POST",
                body: { client_id: link.clientId, client_secret: link.clientSecret, grant_type: "client_credentials" } });
            if (!result.access_token) throw new PublishError("Shopify: لم يصدر رمز وصول");
            shopifyToken = { value: result.access_token, until: clock() + Math.max(60, (Number(result.expires_in) || 3600) - 300) * 1000 };
            return shopifyToken.value;
        },
        async graphql(query, variables) {
            const result = await call("Shopify", "https://" + link.shop + "/admin/api/" + SHOPIFY_VERSION + "/graphql.json",
                { method: "POST", headers: { "X-Shopify-Access-Token": await this.token() }, body: { query, variables } });
            if (result.errors || !result.data) throw new PublishError("Shopify: رفض المتجر الطلب (تحقق من الصلاحيات)");
            return result.data;
        },
        // The same three conditions list() depends on, tested before the first product.
        async check() {
            const { shop } = await this.graphql("query { shop { name currencyCode } }");
            if (shop?.currencyCode !== "SAR") throw new PublishError("Shopify: عملة المتجر ليست الريال، والأسعار محسوبة بالريال");
            await this.onlineStore();
            return { text: "متصل بمتجر " + String(shop.name).slice(0, 60) };
        },
        // Shopify translates the channel's name to the admin's language. The app handle never changes, but reading it may need more access, so it comes second.
        async onlineStore() {
            const { publications } = await this.graphql("query { publications(first: 20) { nodes { id name } } }");
            let online = publications?.nodes?.find(node => ["Online Store", "المتجر الإلكتروني"].includes(node.name));
            if (!online) {
                const byApp = (await this.graphql("query { publications(first: 20) { nodes { id catalog { ... on AppCatalog { apps(first: 5) { nodes { handle } } } } } } }")).publications;
                online = byApp?.nodes?.find(node => node.catalog?.apps?.nodes?.some(app => app.handle === "online_store"));
            }
            if (!online) throw new PublishError("Shopify: لم أجد قناة المتجر الإلكتروني");
            return online.id;
        },
        async usProfile() {
            let found;
            try { found = (await this.graphql("query { deliveryProfiles(first: 50) { nodes { id name default profileLocationGroups { locationGroupZones(first: 20) { nodes { zone { countries { code { countryCode restOfWorld } } } } } } } } }")).deliveryProfiles; }
            catch { throw new PublishError("Shopify: منتجات أمريكا تحتاج صلاحيتي read_shipping و write_shipping لتطبيق MIRACLE Agents"); }
            const profile = found?.nodes?.find(node => node.name === US_PROFILE && !node.default);
            const countries = (profile?.profileLocationGroups ?? []).flatMap(group => group.locationGroupZones.nodes).flatMap(node => node.zone.countries).map(country => country.code);
            if (!countries.length || countries.some(code => code.restOfWorld || code.countryCode !== "US")) throw new PublishError(`Shopify: ملف الشحن «${US_PROFILE}» غير موجود أو يشمل دولًا غير أمريكا`);
            return profile.id;
        },
        async list(item, visible) {
            const handle = "miracle-" + item.sku.toLowerCase().replace(/[^a-z0-9]+/g, "-");
            const { shop } = await this.graphql("query { shop { currencyCode } }");
            if (shop?.currencyCode !== "SAR") throw new PublishError("Shopify: عملة المتجر ليست الريال، والأسعار محسوبة بالريال");
            // US stock ships inside the US only. The product stays hidden until it sits in the US-only shipping profile, so nobody else can order it.
            const profile = item.origin === "US" ? await this.usProfile() : null;
            const { productSet } = await this.graphql(`mutation($identifier: ProductSetIdentifiers, $input: ProductSetInput!) {
                productSet(identifier: $identifier, input: $input, synchronous: true) { product { id onlineStoreUrl variants(first: 1) { nodes { id } } } userErrors { field message } } }`,
            { identifier: { handle }, input: { handle, title: item.title, descriptionHtml: item.html, vendor: "MIRACLE", status: visible && !profile ? "ACTIVE" : "DRAFT",
                files: photos(item).map(url => ({ originalSource: url, contentType: "IMAGE", alt: item.title })),
                productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
                variants: [{ optionValues: [{ optionName: "Title", name: "Default Title" }], price: String(item.price), sku: item.sku,
                    inventoryItem: { cost: String(item.cost), tracked: false, requiresShipping: true, measurement: { weight: { value: item.weight, unit: "KILOGRAMS" } } } }] } });
            if (productSet?.userErrors?.length || !productSet?.product?.id) throw new PublishError("Shopify: رفض المتجر بيانات المنتج" + (productSet?.userErrors?.length ? " (" + String(productSet.userErrors[0].message).slice(0, 120) + ")" : ""));
            const id = productSet.product.id;
            if (profile) {
                const { deliveryProfileUpdate } = await this.graphql(`mutation($id: ID!, $profile: DeliveryProfileInput!) {
                    deliveryProfileUpdate(id: $id, profile: $profile) { userErrors { message } } }`, { id: profile, profile: { variantsToAssociate: productSet.product.variants.nodes.map(node => node.id) } });
                if (!deliveryProfileUpdate || deliveryProfileUpdate.userErrors?.length) throw new PublishError("Shopify: بقي المنتج مخفيًا لأن ربطه بشحن أمريكا لم ينجح");
                if (visible) {
                    const { productUpdate } = await this.graphql("mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { userErrors { message } } }", { product: { id, status: "ACTIVE" } });
                    if (!productUpdate || productUpdate.userErrors?.length) throw new PublishError("Shopify: تعذّر إظهار المنتج");
                }
            }
            if (visible) {
                const publicationId = await this.onlineStore();
                const { publishablePublish } = await this.graphql(`mutation($id: ID!, $input: [PublicationInput!]!) {
                    publishablePublish(id: $id, input: $input) { userErrors { message } } }`, { id, input: [{ publicationId }] });
                if (publishablePublish?.userErrors?.length) throw new PublishError("Shopify: أُنشئ المنتج ولم يُنشر في القناة");
            }
            return { id, url: "https://" + link.shop + "/products/" + handle };
        },
        // Each area's Shopify market offers delivery only for products that carry its tag.
        async reach(id, open) {
            const closed = Object.keys(AREAS).filter(area => !open.includes(area));
            for (const [name, areas] of [["tagsRemove", closed], ["tagsAdd", open]]) if (areas.length) {
                const answer = (await this.graphql(`mutation($id: ID!, $tags: [String!]!) { ${name}(id: $id, tags: $tags) { userErrors { message } } }`, { id, tags: areas.map(area => "ships-" + area) }))[name];
                if (!answer || answer.userErrors?.length) throw new PublishError("Shopify: تعذّر تحديث دول التوصيل للمنتج");
            }
        },
        async hide(id) {
            const { productUpdate } = await this.graphql("mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { userErrors { message } } }",
                { product: { id, status: "DRAFT" } });
            if (productUpdate?.userErrors?.length) throw new PublishError("Shopify: تعذّر إخفاء المنتج");
        }
    };

    // Orders need more access than products do, so a refusal says which.
    async function orderData(query, variables) {
        try { return await shopify.graphql(query, variables); }
        catch (error) { throw /رفض المتجر الطلب/.test(error.message) ? new PublishError("Shopify: الشراء الآلي يحتاج صلاحيات إضافية لتطبيقك: قراءة الطلبات (read_orders)، وتسجيل الشحن (write_merchant_managed_fulfillment_orders)، وقراءة اسم العميل وعنوانه وجواله (Protected customer data)") : error; }
    }
    const stores = { salla, shopify };
    return {
        configured: id => Boolean(stores[id]?.configured()),
        check: id => stores[id].check(),
        list: (id, item, visible) => stores[id].list(item, visible),
        hide: (id, productId) => stores[id].hide(productId),
        reach: (id, productId, open) => stores[id].reach(productId, open),
        async paidOrders(since) {
            const q = `financial_status:paid AND (fulfillment_status:unfulfilled OR fulfillment_status:partial) AND status:open AND created_at:>='${since}'`, found = [];
            for (let after = null, more = true; more;) {
                const { orders } = await orderData(`query($q: String, $after: String) { orders(first: 25, after: $after, query: $q, sortKey: CREATED_AT) { nodes { ${ORDER} } pageInfo { hasNextPage endCursor } } }`, { q, after });
                found.push(...orders.nodes.map(readOrder)); after = orders.pageInfo.endCursor; more = orders.pageInfo.hasNextPage;
            }
            return found;
        },
        async getOrder(id) {
            const { order } = await orderData(`query($id: ID!) { order(id: $id) { ${ORDER} } }`, { id });
            return order ? readOrder(order) : null;
        },
        // Marks only these SKUs as shipped. Whatever is already marked has nothing remaining, so a repeat changes nothing.
        async fulfil(id, skus, tracking) {
            const { order } = await orderData("query($id: ID!) { order(id: $id) { fulfillmentOrders(first: 20) { nodes { id status lineItems(first: 100) { nodes { id sku remainingQuantity } } } } } }", { id });
            const parts = (order?.fulfillmentOrders.nodes ?? []).filter(part => ["OPEN", "IN_PROGRESS"].includes(part.status)).map(part => ({ fulfillmentOrderId: part.id,
                fulfillmentOrderLineItems: part.lineItems.nodes.filter(line => skus.includes(line.sku) && line.remainingQuantity > 0).map(line => ({ id: line.id, quantity: line.remainingQuantity })) })).filter(part => part.fulfillmentOrderLineItems.length);
            if (!parts.length) return;
            const { fulfillmentCreate } = await orderData("mutation($fulfillment: FulfillmentInput!) { fulfillmentCreate(fulfillment: $fulfillment) { fulfillment { id } userErrors { message } } }",
                { fulfillment: { notifyCustomer: true, trackingInfo: tracking, lineItemsByFulfillmentOrder: parts } });
            if (!fulfillmentCreate?.fulfillment || fulfillmentCreate.userErrors?.length) throw new PublishError("Shopify: تعذّر تسجيل رقم التتبع");
        }
    };
}

module.exports = { createPublisher, PublishError };
