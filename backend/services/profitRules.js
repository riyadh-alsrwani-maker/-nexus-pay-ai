"use strict";

// Deterministic rules for the reseller autopilot. Prices, margins and publishing gates are computed here, never by a model.

const DEFAULTS = Object.freeze({
    enabled: false, mode: "review", minMargin: 10, targetMargin: 15, maxMargin: 30, minProfit: 5, feePercent: 3, feeFixed: 1, vatPercent: 0,
    dailyLimit: 3, minStock: 5, maxProducts: 10, autoSource: false, maxShipDays: 12, everyHours: 4, stores: ["salla"], countries: ["SA"]
});
// "auto" is "publish" without the owner: what would wait for him is rejected, and only stores that pass their check are used.
const MODES = ["review", "draft", "publish", "auto"];
const goesLive = mode => mode === "publish" || mode === "auto";
const MIN_PHOTOS = 3, MIN_SCORE = 75, FASTEST = 0.05; // hours: 3 minutes
// By the owner's instruction of 2026-12-26 the agents of the auto mode choose the product and a reasonable margin themselves.
// Later that day he set the smallest profit of one sale there: 10 to 15 dollars, so 38 riyals or more, even when the margin is low.
const FREE = Object.freeze({ minMargin: 10, maxMargin: 45, minScore: 60, minProfit: 38 });
const freedom = s => s.mode !== "auto" ? s : { ...s, minMargin: Math.min(s.minMargin, FREE.minMargin), maxMargin: Math.max(s.maxMargin, FREE.maxMargin), minProfit: Math.max(s.minProfit, FREE.minProfit) };
const minScore = s => s.mode === "auto" ? FREE.minScore : MIN_SCORE;
// Colours a product may be named by. A product that comes in several colours is sold as one of these, in its own photo.
const COLOURS = Object.freeze({ black: "أسود", white: "أبيض", grey: "رمادي", gray: "رمادي", silver: "فضي", gold: "ذهبي", golden: "ذهبي", blue: "أزرق", "dark blue": "أزرق داكن", "light blue": "أزرق فاتح",
    navy: "كحلي", "navy blue": "كحلي", green: "أخضر", "dark green": "أخضر داكن", "light green": "أخضر فاتح", red: "أحمر", pink: "وردي", purple: "بنفسجي", yellow: "أصفر", orange: "برتقالي",
    brown: "بني", coffee: "بني", beige: "بيج", khaki: "كاكي", "dark grey": "رمادي داكن", "dark gray": "رمادي داكن", "light grey": "رمادي فاتح", "light gray": "رمادي فاتح", transparent: "شفاف" });
const colourOf = key => COLOURS[String(key ?? "").trim().toLowerCase()] ?? null;
// The colour written at the end of a catalogue name, as in "Desk lamp [Black]".
const namedColour = name => { const found = /\[([^\[\]]+)\]$/.exec(String(name ?? "")); return found && colourOf(found[1]) ? { en: found[1], ar: colourOf(found[1]) } : null; };
const STORES = ["salla", "shopify"];
// Countries the owner can open today. The EU and UK are left out on purpose: selling there first needs a responsible person or a
// tax registration, which MIRACLE does not have yet. The US is served only from the supplier's US warehouse.
const COUNTRIES = Object.freeze({ SA: "Saudi Arabia", AE: "United Arab Emirates", KW: "Kuwait", QA: "Qatar", BH: "Bahrain", OM: "Oman", JO: "Jordan",
    CA: "Canada", AU: "Australia", NZ: "New Zealand", SG: "Singapore", MY: "Malaysia", US: "United States" });
// Places outside Saudi Arabia that the store delivers to, one Shopify market each. A product opens for an area only when CJ reaches every
// country in it. The shopper pays AREA_FEE for delivery there, so a longer way may cost that much more than the shipping inside the price.
const AREAS = Object.freeze({ gulf: ["AE", "KW", "QA", "BH", "OM"], world: ["JO", "CA", "AU", "NZ", "SG", "MY"] }), AREA_FEE = 25;
// Two separate lanes: Chinese stock for every chosen country but the US, and US stock for US shoppers only.
const lanes = s => [{ origin: "CN", countries: s.countries.filter(code => code !== "US") }, { origin: "US", countries: s.countries.filter(code => code === "US") }].filter(lane => lane.countries.length);
const round = value => Math.round(value * 100) / 100;

// Share of the price the shopper pays (excluding VAT) left after product cost, shipping and payment fees. Ads are not included.
function margin(price, item, s) {
    const net = price / (1 + s.vatPercent / 100);
    const profit = net - item.cost - item.shipping - s.feeFixed - price * s.feePercent / 100;
    return { profit: round(profit), percent: round(profit / net * 100) };
}

// Picks a price inside the owner's margin range, preferring one that ends in 9. Returns null when none exists.
// The lowest price that keeps both the owner's smallest margin and smallest profit in riyals.
function floorPrice(item, s) {
    const net = 1 / (1 + s.vatPercent / 100), fee = s.feePercent / 100, spent = item.cost + item.shipping + s.feeFixed;
    const byMargin = net * (1 - s.minMargin / 100) - fee, byProfit = net - fee;
    if (!(byMargin > 0) || !(byProfit > 0) || !(item.cost > 0)) return null;
    return Math.ceil(Math.max(spent / byMargin, (spent + s.minProfit) / byProfit) - 1e-9);
}

// The highest price inside the largest margin.
function ceilingPrice(item, s) {
    const share = (1 - s.maxMargin / 100) / (1 + s.vatPercent / 100) - s.feePercent / 100;
    return share > 0 ? Math.floor((item.cost + item.shipping + s.feeFixed) / share) : null;
}

function priceFor(item, s) {
    const share = (1 - s.targetMargin / 100) / (1 + s.vatPercent / 100) - s.feePercent / 100, floor = floorPrice(item, s);
    if (!(share > 0) || floor === null) return null;
    const target = Math.max(floor, (item.cost + item.shipping + s.feeFixed) / share);
    // On a cheap product the smallest profit alone may pass the highest margin; a few riyals over it is allowed then.
    const fits = price => { const m = margin(price, item, s); return price >= floor && m.percent >= s.minMargin && (m.percent <= s.maxMargin || m.profit <= s.minProfit + 3); };
    const base = Math.floor(target / 10) * 10;
    const nines = [base - 1, base + 4, base + 9, base + 19].filter(price => price > 0 && fits(price)).sort((a, b) => Math.abs(a - target) - Math.abs(b - target));
    const price = nines[0] ?? [Math.ceil(target), floor].find(fits);
    return price === undefined ? null : { price, ...margin(price, item, s) };
}

// Never sold by the autopilot.
const BLOCKED = /سلاح|أسلحة|ذخير|خمر|كحولي|تبغ|سجائر|سيجارة|معسل|فيب|شيشة|دواء|أدوية|منشط|تخسيس|مكمل|جنسي|مخدر|تقليد|كوبي ون|هاي كوبي|\b(weapon|firearm|ammo|alcohol|tobacco|cigarette|vape|hookah|medicine|drug|steroid|supplement|weight loss|replica|first copy|adult toy)/i;
// Needs the owner's eyes (licences, safety or brand rights), whatever the mode.
const REVIEW = /عطر|عطور|بخور|كريم|سيروم|بشرة|مكياج|تجميل|شامبو|طفل|أطفال|رضيع|غذا|طعام|شاحن|بطارية|كهربا|سماعة|بلوتوث|لاسلكي|\b(perfume|fragrance|cream|serum|skin|cosmetic|makeup|shampoo|baby|kids|toy|food|charger|battery|electric|bluetooth|wireless|headset|earbuds?|earphones?|headphones?|nike|adidas|gucci|chanel|dior|apple|samsung|louis vuitton|rolex)/i;
const CLAIMS = /يعالج|علاج|يشفي|مضمون 100|مضمونة 100|الأفضل في العالم|رقم 1|معتمد من|بدون أي آثار|النتيجة مضمونة|آخر قطعة|ينتهي العرض|\b(cures?|treats|clinically|guaranteed|best in the world|fda|sfda|only \d+ left)\b/i;

// Notes a writer leaves for an editor. A page goes live without one, so the sentence that holds a note is dropped.
const UNFINISHED = /[\[\]{}]|ت?ُ?ضاف (?:بعد|لاحق)|قبل النشر|بعد (?:التحقق|التأكد|تأكيدها)|سن(?:عرض|وضح|ضيف|حدد)|\b(?:tbd|todo|placeholder|to be (?:added|confirmed))\b/i;
const finished = text => String(text ?? "").split(/(?<=[.!?؟])\s+/).filter(sentence => !UNFINISHED.test(sentence)).join(" ");
// Electronic devices may need a certificate of conformity, and goods under another company's name need its permission.
const DEVICE = /إلكترون|رقمي|ماسح|أعطال|مصباح|إضاءة|كاميرا|مكبر صوت|ساعة ذكية|\b(electronics?|digital|obd\w*|scanners?|diagnostic|code reader|led|lamps?|lanterns?|bulbs?|lighting|usb|rechargeable|camera(?! (?:lens|bag|strap|case))|speakers?|power bank|projector|smart ?watch|drone|gps|remote control|humidifier|massager|heater|blender|gimbals?|keyboards?(?! (?:stand|tray|cover|wrist|cleaner|cleaning)))\b/i;
const BRAND = /\b(ancel|magsafe|autel|xiaomi|huawei|sony|jbl|anker|baseus|philips|bosch|lego|disney|marvel|pokemon|hello kitty|puma|prada|hermes|zara|casio|swarovski|starbucks|stanley|bmw|mercedes|toyota)\b/i;
const itemText = item => [item.name, item.category].join(" ");
const blocked = item => BLOCKED.test(itemText(item));
const needsReview = item => [REVIEW, DEVICE, BRAND].some(rule => rule.test(itemText(item)));
const riskyClaim = text => CLAIMS.exec(String(text))?.[0] ?? null;

function cleanSettings(input, current = DEFAULTS) {
    const s = { ...current };
    const number = (key, min, max, whole) => {
        if (input[key] === undefined) return;
        const value = Number(input[key]);
        if (input[key] === "" || !Number.isFinite(value) || value < min || value > max || (whole && !Number.isInteger(value))) throw new RangeError(key);
        s[key] = value;
    };
    number("minMargin", 5, 80); number("targetMargin", 5, 80); number("maxMargin", 5, 80);
    number("minProfit", 0, 100); number("feePercent", 0, 20); number("feeFixed", 0, 50); number("vatPercent", 0, 25);
    number("dailyLimit", 1, 10, true); number("minStock", 1, 1000, true);
    number("maxProducts", 1, 200, true); number("maxShipDays", 3, 30, true);
    if (Number(input.everyHours) === FASTEST) s.everyHours = FASTEST; else number("everyHours", 1, 24, true);
    if (input.autoSource !== undefined) { if (typeof input.autoSource !== "boolean") throw new RangeError("autoSource"); s.autoSource = input.autoSource; }
    if (input.enabled !== undefined) { if (typeof input.enabled !== "boolean") throw new RangeError("enabled"); s.enabled = input.enabled; }
    if (input.mode !== undefined) { if (!MODES.includes(input.mode)) throw new RangeError("mode"); s.mode = input.mode; }
    if (input.stores !== undefined) {
        if (!Array.isArray(input.stores) || !input.stores.length || input.stores.some(id => !STORES.includes(id))) throw new RangeError("stores");
        s.stores = [...new Set(input.stores)];
    }
    if (input.countries !== undefined) {
        if (!Array.isArray(input.countries) || !input.countries.length || input.countries.some(code => !Object.hasOwn(COUNTRIES, code))) throw new RangeError("countries");
        s.countries = [...new Set(input.countries)];
    }
    if (!(s.minMargin <= s.targetMargin && s.targetMargin <= s.maxMargin)) throw new RangeError("margins");
    return s;
}

function cleanProduct(row) {
    const text = (value, max) => String(value ?? "").trim().slice(0, max);
    const number = value => value === "" || value == null ? NaN : Number(value);
    const https = value => { try { const url = new URL(String(value)); return url.protocol === "https:" && !url.username ? url.href.slice(0, 1000) : null; } catch { return null; } };
    const item = { sku: text(row?.sku, 60), name: text(row?.name, 160), category: text(row?.category, 80), supplier: text(row?.supplier, 80),
        cost: number(row?.cost), shipping: number(row?.shipping), stock: number(row?.stock), weight: number(row?.weight),
        image: https(row?.image), url: https(row?.url), origin: row?.origin === "US" ? "US" : "CN" };
    // null means the source sent no gallery, which is not the same as a gallery that is too small.
    item.images = Array.isArray(row?.images) ? [...new Set(row.images.map(https).filter(Boolean))].slice(0, 8) : null;
    if (!/^[\w.-]{1,60}$/.test(item.sku)) return { error: "sku" };
    if (item.name.length < 3) return { error: "name" };
    if (!(item.cost > 0 && item.cost < 100_000)) return { error: "cost" };
    if (!(item.shipping >= 0 && item.shipping < 10_000)) return { error: "shipping" };
    if (!Number.isInteger(item.stock) || item.stock < 0) return { error: "stock" };
    if (!(item.weight > 0 && item.weight < 100)) return { error: "weight" };
    return { item };
}

module.exports = { AREAS, AREA_FEE, finished, FASTEST, colourOf, namedColour, freedom, minScore, ceilingPrice, DEFAULTS, MODES, goesLive, MIN_PHOTOS, MIN_SCORE, STORES, COUNTRIES, lanes, margin, floorPrice, priceFor, blocked, needsReview, riskyClaim, cleanSettings, cleanProduct };
