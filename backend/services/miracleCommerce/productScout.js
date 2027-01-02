"use strict";
// ProductScout agents: find, score, draft, market and measure candidate
// products for Salla, Zid and Shopify. Dry-run only: no inventory purchase,
// no real publishing, no ad spend, no profit promises. Owner approval gates
// every external or financial step.
const { listCandidates } = require("./candidates");
const { PlatformAdapter } = require("./platforms");

const BLOCKED_TERMS = ["مقلد", "تقليد", "علاج", "يشفي", "ينحف", "ربح مضمون", "دخل مضمون", "counterfeit", "replica"];

class TrendScoutAgent {
  constructor() { this.name = "TrendScout"; }
  scan() { return listCandidates().map((p) => ({ sku: p.sku, category: p.category, evidence: p.evidence, demand: p.demand })); }
}
class DemandAnalystAgent {
  constructor() { this.name = "DemandAnalyst"; }
  // Weighted score /100. Competition and risk subtract.
  score(p) {
    const raw = p.demand * 8 + p.margin * 6 + p.shippingEase * 4 - p.competition * 4 - p.risk * 5;
    const score = Math.max(0, Math.min(100, Math.round(raw + 20)));
    return { sku: p.sku, score,
      verdict: p.approvals.length && p.risk >= 4 ? "hold_for_approvals"
        : score >= 65 ? "test_candidate" : score >= 50 ? "watch" : "skip",
      reasons: [`طلب ${p.demand}/5`, `هامش ${p.margin}/5`, `منافسة ${p.competition}/5`, `مخاطر ${p.risk}/5`] };
  }
  rank(products = listCandidates()) {
    return products.map((p) => ({ ...this.score(p), product: p })).sort((a, b) => b.score - a.score);
  }
}
class ListingWriterAgent {
  constructor() { this.name = "ListingWriter"; }
  draftPage(p) {
    const text = `${p.name} ${p.evidenceNote}`;
    if (BLOCKED_TERMS.some((t) => text.includes(t) && !text.includes("دون"))) {
      return { ok: false, reason: "blocked_claim_or_counterfeit" };
    }
    return { ok: true, status: "draft", sku: p.sku,
      title: p.name, priceSar: p.priceSar, currency: "SAR",
      description: `${p.name}. منتج مرشح للاختبار في متاجر السعودية والخليج. ${p.evidenceNote} السعر فرضية اختبار قابلة للتعديل بعد قياس الطلب والتكاليف الفعلية.`,
      bullets: ["وصف صادق دون وعود نتائج", "صور أصلية أو مرخصة فقط", "سياسة استبدال واسترجاع واضحة قبل النشر"],
      seoKeywords: [p.category, "السعودية", "الخليج", p.name.split(" ")[0]] };
  }
}
class PricingAgent {
  constructor() { this.name = "Pricing"; }
  suggest(p, { platformFeePct = 14, shippingSar = 25, adCostSar = 20 } = {}) {
    const fee = Math.round(p.priceSar * platformFeePct) / 100;
    const contribution = Math.round((p.priceSar - p.costHypothesisSar - fee - shippingSar - adCostSar) * 100) / 100;
    return { sku: p.sku, priceSar: p.priceSar, platformFeeSar: fee, shippingSar, adCostSar,
      contributionHypothesisSar: contribution, viableHypothesis: contribution > 0,
      note: "فرضية حسابية للاختبار فقط؛ التكاليف الفعلية تقاس من المورد والمنصة والشحن." };
  }
}
class MarketingPlannerAgent {
  constructor() { this.name = "MarketingPlanner"; }
  plan(p, { ownerApproved = false } = {}) {
    return { sku: p.sku, status: ownerApproved ? "ready_for_owner_review" : "draft_requires_owner_approval",
      channels: ["محتوى قصير أصلي", "صفحة منتج عربية", "إيميل للمشتركين فقط", "إعلانات بميزانية اختبار يوافق عليها المالك"],
      angles: ["مشكلة يومية وحل عملي", "مقارنة صادقة", "تجربة استخدام حقيقية بعد توفر المنتج"],
      forbidden: ["وعود ربح أو نتائج", "صور أو علامات مقلدة", "ادعاءات طبية", "نشر جماعي مزعج"] };
  }
}
class PerformanceAgent {
  constructor() { this.name = "Performance"; this.results = new Map(); }
  record(sku, { orders = 0, adSpendSar = 0, revenueSar = 0, refunds = 0 } = {}) {
    const r = { sku, orders, adSpendSar, revenueSar, refunds,
      roas: adSpendSar > 0 ? Math.round((revenueSar / adSpendSar) * 100) / 100 : null };
    this.results.set(sku, r); return r;
  }
  decide(sku, { minOrdersToScale = 20 } = {}) {
    const r = this.results.get(sku);
    if (!r) return { sku, decision: "collect_data" };
    if (r.orders >= minOrdersToScale && r.roas !== null && r.roas >= 2 && r.refunds / Math.max(1, r.orders) < 0.1)
      return { sku, decision: "propose_scale_owner_approval" };
    if (r.adSpendSar > 0 && r.orders === 0) return { sku, decision: "pause_and_review" };
    return { sku, decision: "keep_testing" };
  }
}

function createProductScout() {
  const trend = new TrendScoutAgent(), analyst = new DemandAnalystAgent(),
    writer = new ListingWriterAgent(), pricing = new PricingAgent(),
    marketing = new MarketingPlannerAgent(), performance = new PerformanceAgent();
  const adapters = { salla: new PlatformAdapter("salla"), zid: new PlatformAdapter("zid"), shopify: new PlatformAdapter("shopify") };
  return {
    agents: { trend, analyst, writer, pricing, marketing, performance },
    publishingEnabled: false, inventoryPurchaseEnabled: false,
    candidates: () => listCandidates(),
    ranked: () => analyst.rank(),
    testShortlist: (n = 5) => analyst.rank().filter((r) => r.verdict === "test_candidate").slice(0, n),
    draftListing: (sku) => {
      const p = listCandidates().find((x) => x.sku === sku);
      return p ? writer.draftPage(p) : { ok: false, reason: "unknown_sku" };
    },
    pricing: (sku, opts) => {
      const p = listCandidates().find((x) => x.sku === sku);
      return p ? pricing.suggest(p, opts) : { ok: false, reason: "unknown_sku" };
    },
    marketingPlan: (sku, opts) => {
      const p = listCandidates().find((x) => x.sku === sku);
      return p ? marketing.plan(p, opts) : { ok: false, reason: "unknown_sku" };
    },
    // Prepare a Draft payload for Zid/Salla first, then Shopify. Dry-run:
    // never calls a real store while stores are not connected to Muse.
    preparePlatformDraft(platform, sku, { ownerApproved = false } = {}) {
      const adapter = adapters[platform];
      if (!adapter) return { ok: false, reason: "unknown_platform" };
      const p = listCandidates().find((x) => x.sku === sku);
      if (!p) return { ok: false, reason: "unknown_sku" };
      const scored = analyst.score(p);
      if (scored.verdict === "hold_for_approvals")
        return { ok: false, reason: "hold_for_approvals", approvals: p.approvals };
      return adapter.publish({ ...p, description: writer.draftPage(p).description }, { ownerApproved });
    },
    platformStatus: () => Object.values(adapters).map((a) => a.status()),
    recordResult: (sku, data) => performance.record(sku, data),
    decide: (sku, opts) => performance.decide(sku, opts),
  };
}
module.exports = { createProductScout, TrendScoutAgent, DemandAnalystAgent, ListingWriterAgent, PricingAgent, MarketingPlannerAgent, PerformanceAgent };
