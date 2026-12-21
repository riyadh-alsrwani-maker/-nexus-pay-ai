"use strict";

// Store analyzer: reads a public store or product page and extracts its *structure* (sections, offer, proof,
// payments, platform), never its copy or images, then builds an original launch blueprint for a Gulf or African market.

const { safeFetch, FetchError } = require("./safeFetch");

// Pegged Gulf currencies (per 1 USD). Floating currencies need a rate from the owner.
const MARKETS = Object.freeze({
    SA: { name: "السعودية", currency: "SAR", usdRate: 3.75, vat: 0.15, language: "ar", payments: ["mada", "apple_pay", "cards", "tabby", "tamara", "stc_pay", "cod"] },
    AE: { name: "الإمارات", currency: "AED", usdRate: 3.6725, vat: 0.05, language: "ar/en", payments: ["cards", "apple_pay", "tabby", "tamara", "cod"] },
    KW: { name: "الكويت", currency: "KWD", usdRate: null, vat: 0, language: "ar", payments: ["knet", "cards", "apple_pay", "tabby", "cod"] },
    QA: { name: "قطر", currency: "QAR", usdRate: 3.64, vat: 0, language: "ar/en", payments: ["cards", "apple_pay", "tabby", "cod"] },
    BH: { name: "البحرين", currency: "BHD", usdRate: 0.376, vat: 0.10, language: "ar", payments: ["benefit_pay", "cards", "apple_pay", "tabby", "cod"] },
    OM: { name: "عُمان", currency: "OMR", usdRate: 0.3845, vat: 0.05, language: "ar", payments: ["cards", "apple_pay", "cod"] },
    EG: { name: "مصر", currency: "EGP", usdRate: null, vat: 0.14, language: "ar", payments: ["cod", "cards", "fawry", "vodafone_cash", "valu"] },
    MA: { name: "المغرب", currency: "MAD", usdRate: null, vat: 0.20, language: "ar/fr", payments: ["cod", "cards"] },
    NG: { name: "نيجيريا", currency: "NGN", usdRate: null, vat: 0.075, language: "en", payments: ["cards", "bank_transfer", "ussd", "cod"] },
    KE: { name: "كينيا", currency: "KES", usdRate: null, vat: 0.16, language: "en/sw", payments: ["mpesa", "cards", "cod"] },
    ZA: { name: "جنوب إفريقيا", currency: "ZAR", usdRate: null, vat: 0.15, language: "en", payments: ["cards", "eft", "cod"] }
});

const PAYMENT_LABELS = Object.freeze({
    mada: "مدى", apple_pay: "Apple Pay", cards: "بطاقات Visa/Mastercard", tabby: "تابي (قسّطها)", tamara: "تمارا",
    stc_pay: "STC Pay", cod: "الدفع عند الاستلام", knet: "KNET", benefit_pay: "BenefitPay", fawry: "فوري",
    vodafone_cash: "فودافون كاش", valu: "ValU", bank_transfer: "تحويل بنكي", ussd: "USSD", mpesa: "M-Pesa", eft: "EFT",
    paypal: "PayPal", klarna: "Klarna", afterpay: "Afterpay", google_pay: "Google Pay", shop_pay: "Shop Pay"
});

const PLATFORMS = [
    ["shopify", /cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i],
    ["salla", /salla\.(sa|network)|cdn\.salla/i],
    ["zid", /zid\.store|zidcdn|zid\.sa/i],
    ["youcan", /youcan\.shop|cdn\.youcan/i],
    ["woocommerce", /woocommerce|wp-content\/plugins\/woocommerce/i],
    ["expandcart", /expandcart/i],
    ["wix", /wixstatic|wix\.com/i],
    ["magento", /Magento|mage\/cookies/i],
    ["bigcommerce", /bigcommerce/i]
];

const SIGNALS = [
    ["countdown", /countdown|count-down|timer|ends (tonight|midnight|soon)|ينتهي|العرض ينتهي|عداد/i],
    ["free_shipping", /free (shipping|delivery)|شحن مجاني|توصيل مجاني/i],
    ["gift_or_bundle", /free gift|gift with|bundle|buy \d+ get|هدية|باقة|اشتر\s*\d/i],
    ["reviews_widget", /judge\.me|loox|okendo|yotpo|stamped\.io|reviews\.io|trustpilot|ratings?|تقييم/i],
    ["ugc_video", /<video|tiktok\.com\/embed|youtube\.com\/embed|ugc/i],
    ["guarantee", /money[- ]back|guarantee|warranty|ضمان|استرجاع|استبدال/i],
    ["low_stock", /only \d+ left|low (stock|inventory)|selling fast|الكمية محدودة|قارب على النفاد/i],
    ["faq", /faq|frequently asked|الأسئلة الشائعة/i],
    ["whatsapp", /wa\.me\/|api\.whatsapp\.com/i],
    ["sticky_cart", /sticky[-_ ]?(add|atc|cart)/i],
    ["size_guide", /size (guide|chart)|دليل المقاسات/i]
];
const PAYMENT_PATTERNS = [
    ["tabby", /tabby/i], ["tamara", /tamara/i], ["mada", /\bmada\b|مدى/i], ["apple_pay", /apple[\s-]?pay/i],
    ["google_pay", /google[\s-]?pay/i], ["stc_pay", /stc[\s-]?pay/i], ["cod", /cash on delivery|الدفع عند الاستلام|\bCOD\b/],
    ["paypal", /paypal/i], ["klarna", /klarna/i], ["afterpay", /afterpay/i], ["shop_pay", /shop[\s-]?pay/i],
    ["mpesa", /m-?pesa/i], ["knet", /\bknet\b/i], ["fawry", /fawry|فوري/i]
];
const TRACKERS = [["meta_pixel", /fbq\(|connect\.facebook\.net/], ["tiktok_pixel", /ttq\.|analytics\.tiktok\.com/],
    ["snap_pixel", /snaptr\(|sc-static\.net/], ["google_tag", /gtag\(|googletagmanager\.com/]];

const decode = text => String(text ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const stripTags = html => decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
const meta = (html, key) => {
    const re = new RegExp(`<meta[^>]+(?:name|property)=["']${key}["'][^>]*>`, "i");
    const tag = html.match(re)?.[0];
    return tag ? decode(tag.match(/content=["']([^"']*)["']/i)?.[1]) : null;
};
const clip = (text, n) => (text && text.length > n ? text.slice(0, n - 1) + "…" : text) || null;

function jsonLdProducts(html) {
    const out = [];
    for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
        let data;
        try { data = JSON.parse(m[1].trim()); } catch { continue; }
        const stack = [data];
        while (stack.length) {
            const node = stack.pop();
            if (Array.isArray(node)) { stack.push(...node); continue; }
            if (!node || typeof node !== "object") continue;
            if (node["@graph"]) stack.push(node["@graph"]);
            const type = [].concat(node["@type"] ?? []);
            if (type.includes("Product")) out.push(node);
        }
    }
    return out;
}

function priceFromOffers(offers) {
    const list = [].concat(offers ?? []).flatMap(o => (o && o.offers ? [].concat(o.offers) : [o]));
    const offer = list.find(o => o && (o.price ?? o.lowPrice) !== undefined);
    if (!offer) return null;
    const price = Number(offer.price ?? offer.lowPrice);
    return Number.isFinite(price) ? { price, currency: offer.priceCurrency ?? null } : null;
}

function headings(html) {
    const list = [];
    for (const m of html.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)) {
        const text = stripTags(m[2]);
        if (text && text.length > 1 && text.length < 140) list.push({ level: Number(m[1]), text: clip(text, 90) });
        if (list.length >= 30) break;
    }
    return list;
}

// Pure analysis of fetched HTML (and optional Shopify product JSON).
function analyzeHtml(html, pageUrl, shopifyProduct = null) {
    const page = String(html ?? "");
    const url = new URL(pageUrl);
    const platform = PLATFORMS.find(([, re]) => re.test(page))?.[0] ?? "unknown";
    const products = jsonLdProducts(page);
    const ld = products[0] ?? null;
    let product = null;
    if (shopifyProduct) {
        const variants = Array.isArray(shopifyProduct.variants) ? shopifyProduct.variants : [];
        const v = variants[0] ?? {};
        const cents = n => (Number.isFinite(Number(n)) ? Number(n) / 100 : null);
        product = { name: clip(decode(shopifyProduct.title), 120), price: cents(shopifyProduct.price ?? v.price),
            compareAt: cents(shopifyProduct.compare_at_price ?? v.compare_at_price) || null,
            currency: null, variants: variants.length, options: (shopifyProduct.options ?? []).map(o => (typeof o === "string" ? o : o?.name)).filter(Boolean).slice(0, 5),
            images: Array.isArray(shopifyProduct.images) ? shopifyProduct.images.length : null };
    } else if (ld) {
        const offer = priceFromOffers(ld.offers);
        product = { name: clip(decode(ld.name), 120), price: offer?.price ?? null, compareAt: null, currency: offer?.currency ?? null,
            variants: null, options: [], images: [].concat(ld.image ?? []).length || null };
    }
    if (product && !product.currency) {
        product.currency = products.map(p => priceFromOffers(p.offers)?.currency).find(Boolean) ?? meta(page, "og:price:currency")
            ?? page.match(/Shopify\.currency\s*=\s*\{\s*"active"\s*:\s*"([A-Z]{3})"/)?.[1] ?? null;
    }
    if (product && product.price !== null && product.compareAt && product.compareAt > product.price) {
        product.discountPercent = Math.round((1 - product.price / product.compareAt) * 100);
    }
    const rating = ld?.aggregateRating ? { value: Number(ld.aggregateRating.ratingValue) || null,
        count: Number(ld.aggregateRating.reviewCount ?? ld.aggregateRating.ratingCount) || null } : null;
    const text = stripTags(page);
    const signals = Object.fromEntries(SIGNALS.map(([id, re]) => [id, re.test(page)]));
    const payments = PAYMENT_PATTERNS.filter(([, re]) => re.test(page)).map(([id]) => id);
    const trackers = TRACKERS.filter(([, re]) => re.test(page)).map(([id]) => id);
    const lang = page.match(/<html[^>]*\blang=["']([^"']+)["']/i)?.[1] ?? null;
    const rtl = /<html[^>]*\bdir=["']rtl["']/i.test(page);
    const imageCount = (page.match(/<img\b/gi) ?? []).length;

    // Honesty checks: elements that may be genuine or may mislead shoppers; the owner must verify before reusing them.
    const verify = [];
    if (signals.countdown) verify.push("countdown");
    if (signals.low_stock) verify.push("low_stock");
    if (product?.discountPercent) verify.push("reference_price");
    if (rating?.count || signals.reviews_widget) verify.push("reviews");

    return {
        url: url.href, domain: url.hostname, platform,
        page: { title: clip(decode(page.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]), 140), description: clip(meta(page, "description") ?? meta(page, "og:description"), 240),
            siteName: clip(meta(page, "og:site_name"), 80), lang, rtl, images: imageCount, words: text ? text.split(" ").length : 0,
            isProductPage: Boolean(product) || /\/products?\//i.test(url.pathname) },
        product, rating, sections: headings(page), signals, payments, trackers, verify
    };
}

function roundLocal(value, currency) {
    if (!Number.isFinite(value)) return null;
    if (["KWD", "BHD", "OMR"].includes(currency)) return Math.round(value * 10) / 10;
    if (value < 20) return Math.max(1, Math.round(value));
    const step = value < 200 ? 5 : value < 1000 ? 10 : 50;
    return Math.ceil(value / step) * step - 1; // e.g. 149, 199, 249
}

// Converts a USD-equivalent price for a pegged market; floating currencies need the owner's rate.
function localPrice(usd, marketCode, ownerRate) {
    const market = MARKETS[marketCode];
    const rate = market.usdRate ?? (Number(ownerRate) > 0 ? Number(ownerRate) : null);
    if (!Number.isFinite(usd) || !rate) return { currency: market.currency, price: null, needsRate: !market.usdRate };
    return { currency: market.currency, price: roundLocal(usd * rate, market.currency), rate, needsRate: false };
}

const SECTION_PLAN = [
    ["hero", "صورة رئيسية + عنوان يذكر الفائدة", () => true],
    ["offer", "السعر بعملة البلد + الخصم الحقيقي وتاريخ انتهائه", a => Boolean(a.product)],
    ["gift_bundle", "هدية أو باقة (بدل الخصم الكبير)", a => a.signals.gift_or_bundle],
    ["payments", "شارات الدفع: الدفع عند الاستلام والتقسيط ومدى", () => true],
    ["delivery", "موعد التوصيل المتوقع حسب المدينة", () => true],
    ["benefits", "ثلاث فوائد قصيرة مع أيقونات", () => true],
    ["ugc", "فيديوهات عملاء حقيقيين (بإذنهم)", a => a.signals.ugc_video],
    ["reviews", "تقييمات مشترين موثّقين فقط", a => a.signals.reviews_widget || Boolean(a.rating)],
    ["guarantee", "سياسة استرجاع واضحة", a => a.signals.guarantee],
    ["faq", "أسئلة شائعة: التوصيل، الدفع، الاسترجاع", () => true],
    ["whatsapp", "زر واتساب للاستفسار", () => true]
];

const HONEST = Object.freeze({
    countdown: "العدّاد مسموح فقط إذا كان للعرض موعد انتهاء حقيقي لا يُعاد ضبطه.",
    low_stock: "لا تكتب \"الكمية محدودة\" إلا إذا كان المخزون فعلًا قليلًا.",
    reference_price: "السعر المشطوب يجب أن يكون سعرًا بعت به فعلًا قبل الخصم.",
    reviews: "اعرض تقييمات مشترين حقيقيين فقط؛ لا تنسخ تقييمات متجر آخر ولا تختلقها."
});

function blueprint(analysis, marketCode = "SA", { ownerRate } = {}) {
    if (!MARKETS[marketCode]) throw new RangeError("Unknown market");
    const market = MARKETS[marketCode];
    const p = analysis.product;
    let pricing = null;
    if (p?.price != null) {
        const usd = p.currency === "USD" ? p.price : null;
        pricing = { reference: { price: p.price, compareAt: p.compareAt, currency: p.currency, discountPercent: p.discountPercent ?? null },
            local: usd !== null ? localPrice(usd, marketCode, ownerRate) : { currency: market.currency, price: null, needsRate: true,
                note: "عملة المتجر المرجعي ليست الدولار؛ حدّد سعرك بناءً على تكلفتك وليس بالتحويل." },
            vat: market.vat };
    }
    return {
        market: { code: marketCode, ...market, paymentLabels: market.payments.map(id => PAYMENT_LABELS[id] ?? id) },
        sections: SECTION_PLAN.filter(([, , applies]) => applies(analysis)).map(([id, label]) => ({ id, label })),
        pricing,
        missingPayments: market.payments.filter(id => !analysis.payments.includes(id)).map(id => PAYMENT_LABELS[id] ?? id),
        rtlNeeded: market.language.startsWith("ar") && !analysis.page.rtl,
        honesty: analysis.verify.map(id => ({ id, rule: HONEST[id] })),
        rules: ["لا تنسخ نصوص أو صور أو اسم المتجر المرجعي؛ ابنِ نسخة أصلية لمنتجك.",
            "اذكر السعر شاملًا الضريبة إن كانت مطبّقة في " + market.name + ".",
            "تحقق من قوانين حماية المستهلك في " + market.name + " قبل الإطلاق."]
    };
}

function shopifyJsonUrl(url) {
    const u = new URL(url);
    const m = u.pathname.match(/^(.*\/products\/[^/?#]+)/);
    return m ? u.origin + m[1] + ".js" : null;
}

async function analyzeStore(rawUrl, { fetcher = safeFetch } = {}) {
    const page = await fetcher(rawUrl);
    if (!/html/i.test(page.contentType) && !/<html/i.test(page.body.slice(0, 2000))) throw new FetchError("The link is not a web page");
    let shopifyProduct = null;
    const finalUrl = page.url.href ?? String(page.url);
    const jsonUrl = PLATFORMS[0][1].test(page.body) ? shopifyJsonUrl(finalUrl) : null;
    if (jsonUrl) {
        try {
            const res = await fetcher(jsonUrl, { maxBytes: 1_000_000 });
            shopifyProduct = JSON.parse(res.body);
        } catch { /* product JSON is optional */ }
    }
    return analyzeHtml(page.body, finalUrl, shopifyProduct);
}

module.exports = { analyzeStore, analyzeHtml, blueprint, localPrice, roundLocal, MARKETS, PAYMENT_LABELS };
