"use strict";
// Complete global marketing system: 12 languages, legal markets only,
// TikTok/Instagram/YouTube/X + search + opt-in email + disclosed partnerships.
// Draft/planning only: publishing and ads stay behind owner + platform gates.
// No spam, no fake accounts, no profit promises, no hidden commissions.
const { LANGUAGES, STRINGS, LanguageAgent } = require("./languages");

// Indicative SAR-based rates for draft pricing only; verify live FX + fees
// (VAT, payment, shipping, customs) before any real listing or ad.
const FX_FROM_SAR = { SAR:1, AED:0.98, KWD:0.082, QAR:0.97, EGP:12.9, GBP:0.21, USD:0.266, CAD:0.36, AUD:0.40, EUR:0.245, MXN:4.6, CNY:1.92, SGD:0.36, MYR:1.25, CHF:0.235, BRL:1.45, INR:22.3, JPY:41.5, KRW:365, TRY:9.2, IDR:4300 };

// Sanctioned / prohibited destinations are never marketed or sold to.
const EXCLUDED_MARKETS = ["KP","IR","SY","CU","SD","MM"];
const CHANNELS = [
  { id:"tiktok", type:"short_video", maxPerDay:3 },
  { id:"instagram", type:"reels_carousel", maxPerDay:3 },
  { id:"youtube", type:"shorts_long", maxPerDay:2 },
  { id:"x", type:"posts_thread", maxPerDay:3 },
  { id:"search", type:"seo_ads_draft", maxPerDay:null },
  { id:"email", type:"opt_in_only", maxPerDay:1 },
  { id:"partnerships", type:"affiliate_disclosed", maxPerDay:null },
];

const PRODUCTS = [
  { sku:"MIR-CONTENT-001", name:"Miracle Content & Story Templates", priceSar:149, kind:"digital", sensitive:false },
  { sku:"MIR-DASH-001", name:"Miracle Agents Dashboard", priceSar:299, kind:"digital", sensitive:false },
  { sku:"MIR-GUIDE-001", name:"AI Agent System Guide", priceSar:199, kind:"digital", sensitive:false },
  { sku:"MIR-STORY-001", name:"Original Short Series Pack", priceSar:249, kind:"digital", sensitive:false },
  { sku:"MIR-TRADE-EDU-001", name:"Automated Trading Risk Guide", priceSar:179, kind:"digital", sensitive:true },
  { sku:"NGAI-PRO", name:"NexusGridAI Pro (MT5)", priceSar:1875, priceUsd:500, kind:"software", sensitive:true },
  { sku:"DROP-GENERIC", name:"Dropshipping candidate (10-15% margin)", priceSar:119, kind:"dropshipping", sensitive:false },
];

const AGENTS = [
  { id:"trend", nameAr:"وكيل الترند", job:"يرصد ترندات ومنتجات من مصادر رسمية/مرخصة فقط، بلا سحب مخالف" },
  { id:"content", nameAr:"وكيل المحتوى", job:"سكربتات وفيديو قصير وطويل وصفحات، أصلية أو مرخصة" },
  { id:"translation", nameAr:"وكيل الترجمة", job:"توطين 12 لغة مع مراجعة ناطق أصلي قبل النشر الحساس" },
  { id:"publishing", nameAr:"وكيل النشر", job:"جدولة ضمن حدود المنصات بعد بوابة المالك، حساباتنا فقط" },
  { id:"ads", nameAr:"وكيل الإعلانات", job:"مسودات إعلانات وميزانية اختبار وضوابط إيقاف، لا صرف بلا موافقة" },
  { id:"analytics", nameAr:"وكيل التحليل", job:"قياس تحويل وCAC وهامش بعد التكاليف واسترداد، تقارير يومية" },
  { id:"support", nameAr:"وكيل الدعم", job:"ردود مسودة بلغات العملاء، تصعيد للحالات الحساسة" },
  { id:"accounting", nameAr:"وكيل المحاسبة", job:"تسوية مبيعات ورسوم وضرائب ونسبتنا 10-15% للدروبشيبينغ" },
  { id:"compliance", nameAr:"وكيل الامتثال", job:"حظر وعود الربح والسبام والحسابات الوهمية والمحتوى المحمي، إفصاح شراكات" },
];

function roundPrice(v, currency) {
  if (["JPY","KRW","IDR","EGP","INR","TRY"].includes(currency)) return Math.round(v);
  return Math.round(v * 100) / 100;
}

class GlobalMarketing {
  constructor() { this.lang = new LanguageAgent(); this.audit = []; }
  markets() {
    const out = [];
    for (const l of LANGUAGES) for (let i=0;i<l.markets.length;i++) {
      const m = l.markets[i];
      if (EXCLUDED_MARKETS.includes(m)) continue;
      out.push({ market:m, language:l.code, currency:l.currencies[i]||l.currencies[0], phase:l.phase });
    }
    return out;
  }
  priceIn(product, currency) {
    const rate = FX_FROM_SAR[currency];
    if (!rate) return null;
    return { amount: roundPrice(product.priceSar * rate, currency), currency,
      note:"indicative_draft_verify_live_fx_vat_fees" };
  }
  // Full per product x market plan (draft).
  plan({ sku, market } = {}) {
    const product = PRODUCTS.find(p=>p.sku===sku) || PRODUCTS[0];
    const mk = this.markets().find(m=>m.market===market) || this.markets()[0];
    const s = STRINGS[mk.language];
    const claim = this.lang.checkClaims(s.headline);
    if (!claim.ok) return { ok:false, reason:"forbidden_claim" };
    const price = this.priceIn(product, mk.currency);
    const plan = {
      ok:true, status:"draft_gated", sku:product.sku, product:product.name,
      market:mk.market, language:mk.language, phase:mk.phase,
      message:`${product.name} — ${s.headline}`, cta:s.cta,
      riskWarning: product.sensitive ? s.risk : null,
      price, page:{ slug:`/${mk.language}/${product.sku.toLowerCase()}`,
        seoTitle:`${product.name} | Miracle`, hreflang:mk.language, status:"draft" },
      content: CHANNELS.map(c=>({ channel:c.id, type:c.type, maxPerDay:c.maxPerDay,
        format: c.id==="email" ? "opt_in_newsletter" : c.id==="search" ? "seo_page_ad_draft"
          : c.id==="partnerships" ? "affiliate_with_disclosure" : "original_short_video",
        disclosure: c.id==="partnerships" ? "paid_partnership_disclosed" : "ad_label_when_paid",
        status:"draft_requires_native_review" })),
      video:{ seconds:"14-30", hook:s.headline, captions:mk.language,
        endCard:`${product.name}`, riskOnScreen: product.sensitive },
      adDraft:{ budgetTestSarPerDay:[35,100], currency:mk.currency,
        stopRules:["spend>100SAR_and_0_sales","ctr<0.5%_after_2000_impressions",
          "refund_rate>5%","margin_after_costs<10%_dropshipping","complaint_or_policy_flag"],
        scaleRule:"scale_only_if_roas_positive_after_all_costs_3_days" },
      measurement:{ kpis:["impressions","ctr","conversion_rate","cac","margin_after_costs","refund_rate","support_tickets"],
        attribution:"utm_per_channel_language_market" },
      gates:["owner_approval_before_publish_or_ad_spend","native_speaker_review",
        "platform_rules_and_rate_limits","delivery_file_and_license_ready_for_software",
        "supplier_sample_customs_shipping_returns_for_dropshipping",
        "vat_tax_privacy_consent_per_market"],
      publishingEnabled:false, adsEnabled:false,
    };
    this.audit.push({ at:new Date().toISOString(), sku, market:mk.market, status:plan.status });
    return plan;
  }
  // Daily calendar rotating languages/channels/products (Riyadh time).
  calendar(days=14) {
    const out=[]; const social=["tiktok","instagram","youtube","x"];
    for (let d=0; d<days; d++) {
      const l=LANGUAGES[d%LANGUAGES.length];
      out.push({ day:d+1, timezone:"Asia/Riyadh",
        slots:[
          { time:"09:00", agent:"trend", task:"رصد ترند ومنتجات (مصادر رسمية)" },
          { time:"11:00", agent:"content", channel:social[d%4], language:l.code,
            product:PRODUCTS[d%PRODUCTS.length].sku, status:"draft" },
          { time:"15:00", agent:"translation", language:LANGUAGES[(d+1)%12].code, status:"native_review" },
          { time:"18:00", agent:"publishing", task:"جدولة بعد بوابة المالك فقط", maxPerDayPerPlatform:3 },
          { time:"21:00", agent:"analytics", task:"تقرير تحويل وهامش واسترداد" },
          { time:"22:00", agent:"accounting", task:"تسوية رسوم وضرائب ونسب" },
        ]});
    }
    return out;
  }
  summary() {
    return { languages:LANGUAGES.length, markets:this.markets().length,
      channels:CHANNELS.map(c=>c.id), products:PRODUCTS.length, agents:AGENTS,
      excludedMarkets:EXCLUDED_MARKETS, publishingEnabled:false, adsEnabled:false,
      rules:["no_spam","own_accounts_only","no_fake_accounts","no_profit_promises",
        "opt_in_email_only","partnership_disclosure","margin_10_15_dropshipping"] };
  }
}
function createGlobalMarketing(){ const g=new GlobalMarketing();
  return { agent:g, publishingEnabled:false, adsEnabled:false,
    summary:()=>g.summary(), markets:()=>g.markets(), plan:(o)=>g.plan(o),
    calendar:(d)=>g.calendar(d) }; }
module.exports={ CHANNELS, PRODUCTS, AGENTS, EXCLUDED_MARKETS, FX_FROM_SAR, GlobalMarketing, createGlobalMarketing };
