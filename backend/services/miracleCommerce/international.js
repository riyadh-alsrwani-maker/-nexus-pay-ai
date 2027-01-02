"use strict";
// International expansion: global store selling worldwide where legal.
// Dry-run planning only: no real publishing, ads, payments or shipments.
// Owner approval + connected platforms + per-market compliance gate every
// real step. No income promises; prices/rates are labelled hypotheses.
const { listCandidates } = require("./candidates");

const MARKETS = [
  { id: "SA", region: "gulf", name: "السعودية", currency: "SAR", languages: ["ar", "en"], platforms: ["salla", "zid", "shopify"],
    tax: "VAT 15% + ZATCA e-invoicing", customs: "SABER/Fasah where applicable", returns: "clear Arabic policy",
    privacy: "PDPL", marketingConsent: "opt-in", phase: 1 },
  { id: "AE", region: "gulf", name: "الإمارات", currency: "AED", languages: ["ar", "en"], platforms: ["salla", "zid", "shopify"],
    tax: "VAT 5%", customs: "UAE customs", returns: "clear policy", privacy: "UAE PDPL", marketingConsent: "opt-in", phase: 1 },
  { id: "KW", region: "gulf", name: "الكويت", currency: "KWD", languages: ["ar", "en"], platforms: ["salla", "zid", "shopify"],
    tax: "no VAT currently; verify", customs: "Kuwait customs", returns: "clear policy", privacy: "local rules", marketingConsent: "opt-in", phase: 1 },
  { id: "QA", region: "gulf", name: "قطر", currency: "QAR", languages: ["ar", "en"], platforms: ["salla", "zid", "shopify"],
    tax: "verify", customs: "Qatar customs", returns: "clear policy", privacy: "Qatar PDPPL", marketingConsent: "opt-in", phase: 1 },
  { id: "GB", region: "europe", name: "بريطانيا", currency: "GBP", languages: ["en"], platforms: ["shopify"],
    tax: "UK VAT 20%; register/verify threshold & IOSS-like UK scheme", customs: "UKCA where applicable, EORI",
    returns: "14-day distance-selling rights", privacy: "UK GDPR + PECR", marketingConsent: "opt-in", phase: 2 },
  { id: "DE", region: "europe", name: "ألمانيا", currency: "EUR", languages: ["de", "en"], platforms: ["shopify"],
    tax: "EU VAT via OSS/IOSS; German packaging LUCID", customs: "CE/GPSR responsible person",
    returns: "14-day Widerruf", privacy: "GDPR + TTDSG cookies", marketingConsent: "double opt-in", phase: 2 },
  { id: "FR", region: "europe", name: "فرنسا", currency: "EUR", languages: ["fr", "en"], platforms: ["shopify"],
    tax: "EU VAT via OSS/IOSS; EPR/Triman", customs: "CE/GPSR responsible person",
    returns: "14-day withdrawal", privacy: "GDPR + CNIL cookies", marketingConsent: "opt-in", phase: 2 },
  { id: "NL", region: "europe", name: "هولندا", currency: "EUR", languages: ["nl", "en"], platforms: ["shopify"],
    tax: "EU VAT via OSS/IOSS", customs: "CE/GPSR responsible person",
    returns: "14-day withdrawal", privacy: "GDPR", marketingConsent: "opt-in", phase: 2 },
  { id: "ES", region: "europe", name: "إسبانيا", currency: "EUR", languages: ["es", "en"], platforms: ["shopify"],
    tax: "EU VAT via OSS/IOSS", customs: "CE/GPSR responsible person",
    returns: "14-day withdrawal", privacy: "GDPR + LSSI", marketingConsent: "opt-in", phase: 2 },
  { id: "IT", region: "europe", name: "إيطاليا", currency: "EUR", languages: ["it", "en"], platforms: ["shopify"],
    tax: "EU VAT via OSS/IOSS", customs: "CE/GPSR responsible person",
    returns: "14-day withdrawal", privacy: "GDPR", marketingConsent: "opt-in", phase: 2 },
  { id: "US", region: "north_america", name: "أمريكا", currency: "USD", languages: ["en", "es"], platforms: ["shopify"],
    tax: "sales tax nexus per state; verify", customs: "FDA/FCC/CPSC where applicable, tariffs",
    returns: "clear policy", privacy: "state laws e.g. CCPA/CPRA", marketingConsent: "CAN-SPAM opt-out + consent best practice", phase: 3 },
  { id: "CA", region: "north_america", name: "كندا", currency: "CAD", languages: ["en", "fr"], platforms: ["shopify"],
    tax: "GST/HST/PST; verify", customs: "Health Canada where applicable",
    returns: "clear policy", privacy: "PIPEDA + CASL", marketingConsent: "express consent", phase: 3 },
  { id: "AU", region: "oceania", name: "أستراليا", currency: "AUD", languages: ["en"], platforms: ["shopify"],
    tax: "GST 10% on low-value imports; verify", customs: "ABF rules",
    returns: "consumer guarantees", privacy: "Privacy Act", marketingConsent: "Spam Act consent", phase: 3 },
  { id: "JP", region: "asia", name: "اليابان", currency: "JPY", languages: ["ja", "en"], platforms: ["shopify"],
    tax: "consumption tax; verify", customs: "PSE where applicable",
    returns: "clear policy", privacy: "APPI", marketingConsent: "opt-in", phase: 3 },
];

// Sanctioned / unsupported destinations: never sell or ship there.
const BLOCKED_DESTINATIONS = ["KP", "IR", "SY", "CU", "RU", "BY"];
const BLOCKED_PRODUCT_TERMS = ["counterfeit", "replica", "مقلد", "تقليد", "weapon", "سلاح", "controlled medicine", "دواء خاضع"];

// Hypothesis FX from SAR for planning only; live rates come from platform.
const FX_HYPOTHESIS_FROM_SAR = { SAR: 1, AED: 0.98, KWD: 0.082, QAR: 0.97, GBP: 0.21, EUR: 0.24, USD: 0.27, CAD: 0.36, AUD: 0.41, JPY: 40 };

const SUPPLIER_SOURCES = [
  { id: "local_gulf", name: "موردون محليون/خليجيون مرخصون", regions: ["gulf"], leadDaysHypothesis: "2-7",
    checks: ["سجل تجاري", "فاتورة ضريبية", "عينة جودة", "حقوق علامة"] },
  { id: "eu_wholesale", name: "موزعون أوروبيون معتمدون", regions: ["europe"], leadDaysHypothesis: "3-10",
    checks: ["CE/GPSR docs", "EPR", "عينة جودة", "حقوق علامة"] },
  { id: "global_manufacturers", name: "مصنعون عالميون موثوقون بعقود", regions: ["asia", "north_america", "oceania"], leadDaysHypothesis: "10-35",
    checks: ["تدقيق مصنع", "شهادات سلامة", "فحص قبل الشحن", "جمارك وتصنيف HS"] },
  { id: "digital_original", name: "منتجات رقمية أصلية من إنتاجنا", regions: ["global"], leadDaysHypothesis: "0",
    checks: ["حقوق كاملة", "لا محتوى محمي", "ترخيص استخدام واضح"] },
];

class MarketComplianceAgent {
  constructor() { this.name = "MarketCompliance"; }
  check(marketId, product = {}) {
    if (BLOCKED_DESTINATIONS.includes(marketId)) return { ok: false, reason: "blocked_destination" };
    const market = MARKETS.find((m) => m.id === marketId);
    if (!market) return { ok: false, reason: "unknown_market_review_required" };
    const text = `${product.name || ""} ${product.category || ""}`.toLowerCase();
    if (BLOCKED_PRODUCT_TERMS.some((t) => text.includes(t))) return { ok: false, reason: "blocked_product" };
    const approvals = product.approvals || [];
    return { ok: approvals.length === 0, market: market.id, phase: market.phase,
      reason: approvals.length ? "approvals_required" : "compliance_plan_ready",
      requirements: [market.tax, market.customs, market.returns, market.privacy, `تسويق: ${market.marketingConsent}`],
      approvals };
  }
}

class LocalizationAgent {
  constructor() { this.name = "Localization"; }
  localize(product, marketId) {
    const market = MARKETS.find((m) => m.id === marketId);
    if (!market) return { ok: false, reason: "unknown_market" };
    const rate = FX_HYPOTHESIS_FROM_SAR[market.currency];
    const localPrice = Math.round(product.priceSar * rate * 100) / 100;
    return { ok: true, status: "draft_requires_native_review", sku: product.sku, market: market.id,
      language: market.languages[0], languages: market.languages, currency: market.currency,
      priceLocalHypothesis: localPrice, priceSar: product.priceSar,
      titleDraft: product.name,
      notes: ["ترجمة بشرية/مراجعة ناطق أصلي قبل النشر", "تكييف ثقافي للصور والأمثلة والمقاسات",
        "أسعار شاملة/غير شاملة الضريبة حسب قانون السوق", "لا وعود نتائج أو ربح بأي لغة"] };
  }
}

class GlobalProductScoutAgent {
  constructor() { this.name = "GlobalProductScout"; this.compliance = new MarketComplianceAgent(); }
  scoreForMarket(product, marketId) {
    const market = MARKETS.find((m) => m.id === marketId);
    if (!market) return { ok: false, reason: "unknown_market" };
    const check = this.compliance.check(marketId, product);
    // Digital products travel best; physical ease drops with phase/distance.
    const travel = product.type === "digital_download" ? 5 : Math.max(1, product.shippingEase - (market.phase - 1));
    const raw = product.demand * 8 + product.margin * 6 + travel * 4 - product.competition * 4 - product.risk * 5;
    const score = Math.max(0, Math.min(100, Math.round(raw + 20)));
    return { ok: true, sku: product.sku, market: market.id, region: market.region, score,
      verdict: !check.ok ? "hold_compliance" : score >= 65 ? "test_candidate" : score >= 50 ? "watch" : "skip",
      compliance: check };
  }
  rankMarket(marketId, products = listCandidates()) {
    return products.map((p) => this.scoreForMarket(p, marketId)).sort((a, b) => b.score - a.score);
  }
}

class InternationalMarketingAgent {
  constructor() { this.name = "InternationalMarketing"; }
  plan(marketId, { ownerApproved = false } = {}) {
    const market = MARKETS.find((m) => m.id === marketId);
    if (!market) return { ok: false, reason: "unknown_market" };
    const channels = market.region === "gulf"
      ? ["محتوى عربي قصير", "سلة/زد", "إيميل مشتركين", "إعلانات اختبار بموافقة مالك"]
      : ["Shopify localized storefront", "محتوى بلغة السوق", "SEO محلي", "إيميل بموافقة صريحة", "إعلانات اختبار بموافقة مالك"];
    return { ok: true, market: market.id, status: ownerApproved ? "ready_for_owner_review" : "draft_requires_owner_approval",
      channels, languages: market.languages, currency: market.currency,
      consent: market.marketingConsent, privacy: market.privacy,
      forbidden: ["سبام", "شراء قوائم إيميل", "وعود دخل", "صور/علامات مقلدة", "استهداف دول محظورة"] };
  }
}

function createInternationalExpansion() {
  const compliance = new MarketComplianceAgent(), localization = new LocalizationAgent(),
    scout = new GlobalProductScoutAgent(), marketing = new InternationalMarketingAgent();
  return {
    agents: { compliance, localization, scout, marketing },
    publishingEnabled: false, adsEnabled: false, shippingEnabled: false,
    markets: () => MARKETS.map((m) => ({ ...m })),
    blockedDestinations: () => [...BLOCKED_DESTINATIONS],
    suppliers: () => SUPPLIER_SOURCES.map((s) => ({ ...s })),
    check: (marketId, product) => compliance.check(marketId, product),
    localize: (sku, marketId) => {
      const p = listCandidates().find((x) => x.sku === sku);
      return p ? localization.localize(p, marketId) : { ok: false, reason: "unknown_sku" };
    },
    rankMarket: (marketId) => scout.rankMarket(marketId),
    marketingPlan: (marketId, opts) => marketing.plan(marketId, opts),
    platformPlan: () => ({
      gulf: ["salla", "zid", "shopify"], europe: ["shopify"], north_america: ["shopify"],
      oceania: ["shopify"], asia: ["shopify"], mode: "dry_run_until_connected",
      payments: "عبر بوابات المنصات الرسمية فقط بعد ربط الحسابات والتحقق من الهوية والضرائب" }),
    roadmap: () => [
      { phase: 1, markets: MARKETS.filter(m=>m.phase===1).map(m=>m.id), goal: "إثبات منتج وتشغيل خليجي" },
      { phase: 2, markets: MARKETS.filter(m=>m.phase===2).map(m=>m.id), goal: "أوروبا عبر Shopify مع VAT/GDPR/إرجاع" },
      { phase: 3, markets: MARKETS.filter(m=>m.phase===3).map(m=>m.id), goal: "أمريكا الشمالية وآسيا وأوقيانوسيا بعد نجاح أوروبا" } ],
  };
}
module.exports = { createInternationalExpansion, MARKETS, BLOCKED_DESTINATIONS, SUPPLIER_SOURCES,
  MarketComplianceAgent, LocalizationAgent, GlobalProductScoutAgent, InternationalMarketingAgent };
