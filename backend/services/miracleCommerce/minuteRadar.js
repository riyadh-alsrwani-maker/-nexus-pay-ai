"use strict";
// Minute Radar: agents scan product opportunities every minute using only
// allowed official API / licensed sources. No scraping against terms, no
// spam, rate limits + cache + dedupe. Dry-run drafts only; owner approves
// any purchase, publishing or ads.
const BLOCKED = ["مقلد","تقليد","علاج","يشفي","ينحف","ربح مضمون","دخل مضمون","counterfeit","replica","weapon","سلاح"];
const ALLOWED_SOURCE_TYPES = ["official_api","licensed_feed","platform_insights","owner_supplied"];

class RateLimiter {
  constructor({ maxPerMinute = 30 } = {}) { this.max = maxPerMinute; this.hits = []; }
  allow(now = Date.now()) {
    this.hits = this.hits.filter((t) => now - t < 60000);
    if (this.hits.length >= this.max) return false;
    this.hits.push(now); return true;
  }
}
class TrendRadarAgent { constructor(){this.name="TrendRadar";}
  scan(signals=[]) { return signals.filter(s=>ALLOWED_SOURCE_TYPES.includes(s.sourceType))
    .map(s=>({keyword:s.keyword, category:s.category, trendScore:s.trendScore||0, sourceType:s.sourceType})); } }
class ProductRadarAgent { constructor(){this.name="ProductRadar";}
  scan(items=[]) { return items.filter(i=>ALLOWED_SOURCE_TYPES.includes(i.sourceType)); } }
class SupplierRadarAgent { constructor(){this.name="SupplierRadar";}
  scan(offers=[]) { return offers.filter(o=>o.verified===true && ALLOWED_SOURCE_TYPES.includes(o.sourceType)); } }
class PriceRadarAgent { constructor(){this.name="PriceRadar";}
  compare(item, offers=[]) {
    const valid = offers.filter(o=>o.sku===item.sku && o.costSar>0);
    if (!valid.length) return { sku:item.sku, bestCostSar:null };
    const best = valid.reduce((a,b)=>a.costSar<=b.costSar?a:b);
    return { sku:item.sku, bestCostSar:best.costSar, supplier:best.supplier, offers:valid.length };
  } }
class CompetitorRadarAgent { constructor(){this.name="CompetitorRadar";}
  scan(notes=[]) { return notes.filter(n=>ALLOWED_SOURCE_TYPES.includes(n.sourceType))
    .map(n=>({sku:n.sku, competitorPriceSar:n.competitorPriceSar, note:n.note})); } }
class ContentRadarAgent { constructor(){this.name="ContentRadar";}
  angles(item) { return [`مشكلة يومية يحلها ${item.name}`, `تجربة استخدام حقيقية`, `مقارنة صادقة دون مبالغة`]; } }

class OpportunityEvaluator {
  evaluate(item, { bestCostSar = null } = {}) {
    const text = `${item.name||""} ${item.category||""}`.toLowerCase();
    const blocked = BLOCKED.some((t)=>text.includes(t));
    const price = item.priceSar || 0;
    const cost = bestCostSar ?? item.costSar ?? null;
    const marginPct = price>0 && cost!==null ? Math.round(((price-cost)/price)*1000)/10 : null;
    const demand = item.demand||0, shipping = item.shippingEase||0, risk = item.risk||0;
    let score = Math.round(demand*10 + shipping*5 + (marginPct===null?0:Math.min(30,marginPct)) - risk*8);
    score = Math.max(0, Math.min(100, score));
    const compliant = !blocked && !(item.approvals && item.approvals.length && risk>=4);
    const verdict = !compliant ? "blocked_compliance"
      : score>=75 && marginPct!==null && marginPct>=25 ? "strong_opportunity_owner_review"
      : score>=55 ? "watch" : "skip";
    return { sku:item.sku, score, marginPct, compliant, verdict,
      reasons:[`طلب ${demand}/5`,`هامش ${marginPct===null?"غير معروف":marginPct+"%"}`,
        `شحن ${shipping}/5`,`مخاطر ${risk}/5`] };
  }
}

function createMinuteRadar({ intervalMs = 60000, maxPerMinute = 30, alertThreshold = 75 } = {}) {
  const agents = { trend:new TrendRadarAgent(), product:new ProductRadarAgent(),
    supplier:new SupplierRadarAgent(), price:new PriceRadarAgent(),
    competitor:new CompetitorRadarAgent(), content:new ContentRadarAgent() };
  const evaluator = new OpportunityEvaluator();
  const limiter = new RateLimiter({ maxPerMinute });
  const cache = new Map(); const seen = new Set(); const opportunities = []; const alerts = [];
  let timer = null, cycles = 0;
  function draftFor(item, ev) {
    return { status:"draft_requires_owner_approval", sku:item.sku, title:item.name,
      priceSar:item.priceSar||null, currency:"SAR",
      description:`${item.name}. مسودة صفحة أعدها وكيل الرصد بعد تقييم فوري. وصف صادق دون وعود نتائج، وصور أصلية أو مرخصة فقط، وسياسة إرجاع واضحة قبل النشر.`,
      marketingAngles: agents.content.angles(item),
      channels:["TikTok","Instagram","YouTube","X"],
      forbidden:["وعود ربح","تقييمات مزيفة","عد تنازلي مزيف","نشر أو إعلان دون موافقة مالك"],
      evaluation: ev };
  }
  function cycle({ signals=[], items=[], offers=[], competitorNotes=[], now = Date.now() } = {}) {
    cycles++;
    if (!limiter.allow(now)) return { ok:false, reason:"rate_limited", cycle:cycles };
    const trends = agents.trend.scan(signals);
    const products = agents.product.scan(items);
    const verifiedOffers = agents.supplier.scan(offers);
    const competitors = agents.competitor.scan(competitorNotes);
    const fresh = [];
    for (const item of products) {
      const key = `${item.sku}:${item.priceSar||0}:${item.demand||0}`;
      if (seen.has(key)) continue; seen.add(key);
      const priceInfo = agents.price.compare(item, verifiedOffers);
      const ev = evaluator.evaluate(item, priceInfo);
      const entry = { at:new Date(now).toISOString(), item, priceInfo, evaluation:ev,
        draft: ev.verdict==="strong_opportunity_owner_review" ? draftFor(item, ev) : null,
        competitorNotes: competitors.filter(c=>c.sku===item.sku) };
      cache.set(item.sku, entry); opportunities.push(entry); fresh.push(entry);
      if (ev.score >= alertThreshold && ev.verdict==="strong_opportunity_owner_review")
        alerts.push({ at:entry.at, sku:item.sku, score:ev.score,
          message:`فرصة قوية ${item.name} بدرجة ${ev.score} — مسودة جاهزة لمراجعة المالك قبل أي شراء أو نشر أو إعلان.` });
    }
    return { ok:true, cycle:cycles, intervalMs, trends:trends.length,
      scanned:products.length, fresh:fresh.length, alerts:alerts.length,
      strong:fresh.filter(f=>f.evaluation.verdict==="strong_opportunity_owner_review").length };
  }
  return {
    mode:"dry_run", intervalMs, agents, evaluator,
    publishingEnabled:false, purchasingEnabled:false, adsEnabled:false,
    cycle,
    start(feedFn) { if (timer) return { ok:true, alreadyRunning:true };
      timer = setInterval(()=>{ try { cycle(feedFn ? feedFn() : {}); } catch(e) {} }, intervalMs);
      if (timer.unref) timer.unref();
      return { ok:true, intervalMs }; },
    stop() { if (timer) clearInterval(timer); timer=null; return { ok:true }; },
    board() { return { cycles, intervalMs, opportunities:opportunities.length,
      alerts, top:[...opportunities].sort((a,b)=>b.evaluation.score-a.evaluation.score).slice(0,10)
        .map(o=>({sku:o.item.sku,name:o.item.name,score:o.evaluation.score,
          marginPct:o.evaluation.marginPct,verdict:o.evaluation.verdict,at:o.at})) }; },
    report() { const b=this.board();
      return { ...b, strong:opportunities.filter(o=>o.evaluation.verdict==="strong_opportunity_owner_review").length,
        blocked:opportunities.filter(o=>o.evaluation.verdict==="blocked_compliance").length,
        note:"رصد كل دقيقة من مصادر رسمية/مرخصة فقط؛ لا شراء أو نشر أو إعلان تلقائياً." }; },
  };
}
module.exports = { createMinuteRadar, OpportunityEvaluator, RateLimiter, ALLOWED_SOURCE_TYPES };
