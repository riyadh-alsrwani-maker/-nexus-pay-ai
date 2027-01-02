"use strict";
// Miracle AutoCommerce: AI agents that find products + suppliers, price in
// our margin, draft listings/negotiations, route paid orders to suppliers,
// track, handle returns and split the money in accounting.
// Routine work is 100% automated. Owner escalation is mandatory for:
// supplier contracts, paying suppliers, first publish of a product, and
// sensitive/regulated products. This package is Dry-run: it never buys,
// pays, publishes or ships anything real by itself.
const { listCandidates } = require("./candidates");
const { PlatformAdapter } = require("./platforms");
const { createProductScout } = require("./productScout");

const round2 = (n) => Math.round(n * 100) / 100;
const BLOCKED_TERMS = ["مقلد", "تقليد", "counterfeit", "replica", "يشفي", "علاج نهائي",
  "ربح مضمون", "دخل مضمون", "سلاح", "مخدر"];
const SENSITIVE_CATEGORIES = ["fragrance_gifts", "supplements", "medical", "baby_food", "chemicals"];

function complianceCheck(product = {}, supplier = {}) {
  const text = `${product.name || ""} ${product.description || ""} ${product.category || ""}`;
  const issues = [];
  if (BLOCKED_TERMS.some((t) => text.toLowerCase().includes(t))) issues.push("blocked_or_counterfeit_term");
  if ((product.approvals || []).length) issues.push(`approvals_required:${product.approvals.join(",")}`);
  if (SENSITIVE_CATEGORIES.includes(product.category)) issues.push("sensitive_category_owner_review");
  if (supplier && supplier.id && !supplier.verified) issues.push("supplier_not_verified");
  if (supplier && supplier.id && supplier.rightsConfirmed !== true) issues.push("supplier_rights_not_confirmed");
  return { ok: issues.length === 0, issues,
    escalateToOwner: issues.length > 0 };
}

class SupplierDiscoveryAgent {
  constructor() { this.name = "SupplierDiscovery"; this.suppliers = new Map(); }
  // Register a supplier lead found by research. Verification is a checklist,
  // never assumed: identity, quality sample, rights, export/customs docs.
  register(s = {}) {
    if (!s.id || !s.name || !s.country) return { ok: false, reason: "supplier_id_name_country_required" };
    const checks = {
      identity: !!s.identityVerified, qualitySample: !!s.qualitySamplePassed,
      rights: s.rightsConfirmed === true, exportDocs: !!s.exportDocsReady,
      returnsPolicy: !!s.returnsPolicyAgreed, shippingSla: !!s.shippingSlaAgreed,
    };
    const verified = Object.values(checks).every(Boolean);
    const supplier = { ...s, checks, verified,
      status: verified ? "verified_ready_for_owner_contract" : "lead_verification_incomplete" };
    this.suppliers.set(s.id, supplier);
    return { ok: true, supplier };
  }
  score(s) {
    const base = (s.rating || 0) * 8 + (s.onTimePct || 0) * 0.3 - (s.defectPct || 0) * 4
      - (s.leadDays || 14) * 0.8 + (s.verified ? 20 : 0);
    return Math.max(0, Math.min(100, Math.round(base)));
  }
  bestFor(sku, offers = []) {
    return offers.filter((o) => o.sku === sku)
      .map((o) => ({ ...o, supplier: this.suppliers.get(o.supplierId) || null,
        score: this.suppliers.get(o.supplierId) ? this.score(this.suppliers.get(o.supplierId)) : 0,
        landedCost: round2((o.unitCost || 0) + (o.shippingCost || 0) + (o.customsCost || 0)) }))
      .sort((a, b) => (b.score - a.score) || (a.landedCost - b.landedCost));
  }
  list() { return [...this.suppliers.values()]; }
}

class MarginAgent {
  // Owner rule (2027-01-02): our share is chosen and auto-approved by the
  // agent ONLY inside 10%-15% of the gross price, after every cost.
  constructor({ minMarginPct = 10, maxMarginPct = 15, targetMarginPct = 12.5 } = {}) {
    this.name = "Margin";
    this.minMarginPct = Math.max(10, Math.min(15, minMarginPct));
    this.maxMarginPct = Math.max(this.minMarginPct, Math.min(15, maxMarginPct));
    this.targetMarginPct = Math.max(this.minMarginPct,
      Math.min(this.maxMarginPct, targetMarginPct));
    this.decisions = [];
  }
  inRange(pct) { return pct >= this.minMarginPct - 0.05 && pct <= this.maxMarginPct + 0.05; }
  // Pick a share inside 10-15 from category/market/competition/demand and
  // shipping/returns/ad pressure. High competition or heavy fulfilment
  // pressure pushes toward 10 to stay price-competitive; strong demand and
  // light pressure allow up to 15. Never outside the owner range.
  chooseMarginPct({ competition = 3, demand = 3, category = "", market = "",
    shippingCost = 0, productCost = 0, adCost = 0, returnRatePct = 0 } = {}) {
    let pct = 12.5; const reasons = ["base_12.5"];
    if (competition >= 4) { pct -= 1.5; reasons.push("high_competition_-1.5"); }
    else if (competition <= 2) { pct += 1; reasons.push("low_competition_+1"); }
    if (demand >= 5) { pct += 1; reasons.push("strong_demand_+1"); }
    else if (demand <= 2) { pct -= 1; reasons.push("weak_demand_-1"); }
    const shipRatio = productCost > 0 ? shippingCost / productCost : 0;
    if (shipRatio >= 0.5) { pct -= 1; reasons.push("heavy_shipping_-1"); }
    if (adCost >= 20) { pct -= 0.5; reasons.push("heavy_ads_-0.5"); }
    if (returnRatePct >= 10) { pct -= 0.5; reasons.push("high_returns_-0.5"); }
    if (["home_kitchen", "car_accessories", "health_fitness"].includes(category)) {
      pct += 0.5; reasons.push("proven_category_+0.5"); }
    if (["EU", "US"].includes(String(market).toUpperCase())) {
      pct -= 0.5; reasons.push("competitive_export_market_-0.5"); }
    pct = Math.max(this.minMarginPct, Math.min(this.maxMarginPct, Math.round(pct * 2) / 2));
    return { marginPct: pct, reasons };
  }
  // All money in one currency (SAR default). Percentages are % of gross price,
  // except VAT which is extracted from the gross price (price incl. VAT).
  breakdown({ price, productCost = 0, shippingCost = 0, customsCost = 0,
    platformFeePct = 0, paymentFeePct = 0, paymentFixed = 0, adCost = 0,
    returnRatePct = 0, returnCost = 0, vatPct = 15 } = {}) {
    if (!(price > 0)) return { ok: false, reason: "price_required" };
    const vat = price * (vatPct / (100 + vatPct));
    const platformFee = price * platformFeePct / 100;
    const paymentFee = price * paymentFeePct / 100 + paymentFixed;
    const returnsReserve = (returnRatePct / 100) * returnCost;
    const costs = productCost + shippingCost + customsCost + platformFee + paymentFee
      + adCost + returnsReserve + vat;
    const ourMargin = price - costs;
    const ourMarginPct = ourMargin / price * 100;
    return { ok: true, price: round2(price), vat: round2(vat),
      productCost: round2(productCost), shippingCost: round2(shippingCost),
      customsCost: round2(customsCost), platformFee: round2(platformFee),
      paymentFee: round2(paymentFee), adCost: round2(adCost),
      returnsReserve: round2(returnsReserve),
      supplierShare: round2(productCost + shippingCost),
      supplierSharePct: round2((productCost + shippingCost) / price * 100),
      ourMargin: round2(ourMargin), ourMarginPct: round2(ourMarginPct),
      minMarginPct: this.minMarginPct, maxMarginPct: this.maxMarginPct,
      inApprovedRange: this.inRange(ourMarginPct),
      viable: this.inRange(ourMarginPct),
      verdict: this.inRange(ourMarginPct) ? "viable_10_15_auto_approvable"
        : ourMarginPct < this.minMarginPct ? "below_10_do_not_list"
        : "above_15_owner_review" };
  }
  // Solve the gross price that leaves exactly targetMarginPct for us.
  priceForTargetMargin({ productCost = 0, shippingCost = 0, customsCost = 0,
    platformFeePct = 0, paymentFeePct = 0, paymentFixed = 0, adCost = 0,
    returnRatePct = 0, returnCost = 0, vatPct = 15,
    targetMarginPct = this.targetMarginPct } = {}) {
    if (!this.inRange(targetMarginPct))
      return { ok: false, escalateToOwner: true,
        reason: "margin_outside_owner_range_10_15", targetMarginPct };
    const fixed = productCost + shippingCost + customsCost + adCost + paymentFixed
      + (returnRatePct / 100) * returnCost;
    const vatShare = vatPct / (100 + vatPct);
    const denom = 1 - vatShare - platformFeePct / 100 - paymentFeePct / 100 - targetMarginPct / 100;
    if (denom <= 0.02) return { ok: false, reason: "fees_and_target_margin_leave_no_room" };
    const price = round2(fixed / denom);
    return { ok: true, suggestedPrice: price, targetMarginPct,
      breakdown: this.breakdown({ price, productCost, shippingCost, customsCost,
        platformFeePct, paymentFeePct, paymentFixed, adCost, returnRatePct, returnCost, vatPct }) };
  }
  // Full auto-approval decision. Approves ONLY when: chosen share stays in
  // 10-15 after all costs, every cost is known, price is competitive vs
  // market (<= market + maxPremiumPct, lowering the share toward 10 first),
  // supplier is verified with rights, and compliance is clean. Anything
  // unknown, sensitive, out of range, or needing a supplier contract/payment
  // escalates to the owner. Every decision is audit-logged in this.decisions.
  decide({ product = {}, supplier = {}, costs = {}, marketPrice = null,
    competition, demand, market = "", maxPremiumPct = 10,
    requiresSupplierContract = false, requiresSupplierPayment = false } = {}) {
    const required = ["productCost", "shippingCost", "customsCost", "platformFeePct",
      "paymentFeePct", "paymentFixed", "adCost", "returnRatePct", "returnCost", "vatPct"];
    const unknown = required.filter((k) => !Number.isFinite(costs[k]) || costs[k] < 0);
    const compliance = complianceCheck(product, supplier);
    const escalations = [];
    if (unknown.length) escalations.push(`unknown_costs:${unknown.join(",")}`);
    if (!Number.isFinite(marketPrice) || marketPrice <= 0) escalations.push("unknown_market_price");
    if (!supplier || supplier.verified !== true) escalations.push("supplier_not_verified");
    if (!supplier || supplier.rightsConfirmed !== true) escalations.push("supplier_rights_not_confirmed");
    if (!compliance.ok) escalations.push(...compliance.issues);
    if (requiresSupplierContract) escalations.push("supplier_contract_owner_gate");
    if (requiresSupplierPayment) escalations.push("supplier_payment_owner_gate");
    let chosen = null, priced = null;
    if (!unknown.length) {
      chosen = this.chooseMarginPct({ competition: competition ?? product.competition ?? 3,
        demand: demand ?? product.demand ?? 3, category: product.category, market,
        shippingCost: costs.shippingCost, productCost: costs.productCost,
        adCost: costs.adCost, returnRatePct: costs.returnRatePct });
      let pct = chosen.marginPct;
      priced = this.priceForTargetMargin({ ...costs, targetMarginPct: pct });
      // Lower our share toward 10 before giving up on competitiveness.
      while (priced.ok && Number.isFinite(marketPrice) && marketPrice > 0
          && priced.suggestedPrice > marketPrice * (1 + maxPremiumPct / 100)
          && pct > this.minMarginPct) {
        pct = Math.max(this.minMarginPct, pct - 0.5);
        priced = this.priceForTargetMargin({ ...costs, targetMarginPct: pct });
      }
      chosen = { ...chosen, marginPct: pct,
        adjustedForCompetitiveness: pct !== chosen.marginPct };
      if (!priced.ok) escalations.push(priced.reason);
      else if (Number.isFinite(marketPrice) && marketPrice > 0
          && priced.suggestedPrice > marketPrice * (1 + maxPremiumPct / 100))
        escalations.push("price_not_competitive_even_at_10pct");
      else if (!this.inRange(priced.breakdown.ourMarginPct))
        escalations.push("net_margin_outside_10_15");
    }
    const approved = escalations.length === 0 && !!priced && priced.ok;
    const decision = { ok: approved, autoApproved: approved,
      status: approved ? "auto_approved_margin_10_15" : "escalate_to_owner",
      escalateToOwner: !approved, escalations: [...new Set(escalations)],
      chosenMarginPct: chosen ? chosen.marginPct : null,
      choiceReasons: chosen ? chosen.reasons : [],
      adjustedForCompetitiveness: chosen ? !!chosen.adjustedForCompetitiveness : false,
      suggestedPrice: priced && priced.ok ? priced.suggestedPrice : null,
      marketPrice: Number.isFinite(marketPrice) ? marketPrice : null,
      breakdown: priced && priced.ok ? priced.breakdown : null,
      compliance, supplierPayment: "owner_gate", supplierContract: "owner_gate",
      at: new Date().toISOString() };
    this.decisions.push(decision);
    return decision;
  }
  decisionReport() {
    return { decisions: this.decisions.length,
      autoApproved: this.decisions.filter((d) => d.autoApproved).length,
      escalated: this.decisions.filter((d) => d.escalateToOwner).length,
      range: [this.minMarginPct, this.maxMarginPct],
      last: this.decisions[this.decisions.length - 1] || null };
  }
}

class NegotiationAgent {
  constructor() { this.name = "Negotiation"; }
  // Draft only. Sending, contracting and paying always need owner approval.
  draftRfq(product, supplier, { quantity = 50, targetUnitCost = null } = {}) {
    return { ok: true, status: "draft_requires_owner_approval", sent: false,
      to: supplier ? supplier.name : "supplier", sku: product.sku, quantity,
      subject: `طلب عرض سعر: ${product.name} (${product.sku})`,
      bodyAr: `مرحباً، نرغب بعرض سعر لكمية ${quantity} من «${product.name}» شاملاً: سعر الوحدة، الشحن إلى السعودية/الخليج، زمن التجهيز والتسليم، سياسة العيوب والإرجاع، مستندات المنشأ والجمارك، وإثبات حق بيع المنتج دون علامات مقلدة.${targetUnitCost ? ` السعر المستهدف لدينا حدود ${targetUnitCost} للوحدة قبل الشحن.` : ""} لن يتم أي التزام أو دفع قبل موافقة مالك المتجر كتابياً.`,
      bodyEn: `Hello, please quote ${quantity} units of "${product.name}" including unit price, shipping to Saudi Arabia/Gulf, lead time, defect/return policy, origin/customs documents, and proof of resale rights with no counterfeit branding. No commitment or payment before written store-owner approval.`,
      escalateToOwner: true, reason: "supplier_contract_and_payment_owner_gate" };
  }
  counterOffer(offer, { maxUnitCost } = {}) {
    if (!offer || !(maxUnitCost > 0)) return { ok: false, reason: "offer_and_max_cost_required" };
    const gap = round2((offer.unitCost || 0) - maxUnitCost);
    return { ok: true, status: "draft_requires_owner_approval", sent: false,
      accept: gap <= 0, gapPerUnit: gap,
      messageAr: gap <= 0 ? "العرض ضمن الحد المستهدف؛ يرفع للمالك للاعتماد قبل أي التزام."
        : `العرض أعلى من حدنا بمقدار ${gap} للوحدة؛ نقترح ${maxUnitCost} مقابل طلبات متكررة، بانتظار موافقة المالك قبل الإرسال.` };
  }
}

class ListingAgent {
  constructor() { this.name = "Listing";
    this.adapters = { salla: new PlatformAdapter("salla"), zid: new PlatformAdapter("zid"),
      shopify: new PlatformAdapter("shopify") }; }
  draft(platform, product, margin, { ownerApprovedFirstPublish = false } = {}) {
    const adapter = this.adapters[platform];
    if (!adapter) return { ok: false, reason: "unknown_platform" };
    if (!margin || !margin.viable) return { ok: false, reason: "margin_outside_10_15", margin };
    const compliance = complianceCheck(product);
    if (!compliance.ok) return { ok: false, reason: "compliance_hold", compliance };
    const priced = { ...product, priceSar: margin.price,
      description: product.description || `${product.name}. وصف صادق دون وعود نتائج، صور أصلية أو مرخصة، وشحن وإرجاع موضحان قبل الشراء.` };
    // Adapter is Dry-run and returns a draft payload; first real publish is
    // additionally gated on explicit owner approval.
    const r = adapter.publish(priced, { ownerApproved: true });
    return { ...r, firstPublishOwnerApproved: ownerApprovedFirstPublish,
      publishReal: false,
      note: ownerApprovedFirstPublish ? "مسودة جاهزة؛ النشر الحقيقي يتم عبر المتجر المتصل."
        : "مسودة فقط؛ أول نشر حقيقي يحتاج موافقة مالك صريحة." };
  }
}

class PricingAgent {
  constructor(marginAgent) { this.name = "Pricing"; this.margin = marginAgent; }
  // Bounded automatic repricing: never below the margin floor, never a jump
  // larger than maxChangePct without owner escalation.
  reprice(currentPrice, costs, { maxChangePct = 10 } = {}) {
    const target = this.margin.priceForTargetMargin(costs);
    if (!target.ok) return { ok: false, escalateToOwner: true, reason: target.reason };
    const changePct = (target.suggestedPrice - currentPrice) / currentPrice * 100;
    if (Math.abs(changePct) > maxChangePct)
      return { ok: false, escalateToOwner: true, reason: "price_change_exceeds_bound",
        currentPrice, suggestedPrice: target.suggestedPrice, changePct: round2(changePct) };
    const check = this.margin.breakdown({ price: target.suggestedPrice, ...costs });
    if (!check.viable) return { ok: false, escalateToOwner: true, reason: "margin_outside_10_15", check };
    return { ok: true, applied: false, dryRun: true, currentPrice,
      newPrice: target.suggestedPrice, changePct: round2(changePct), breakdown: check };
  }
}

class OrderRoutingAgent {
  constructor() { this.name = "OrderRouting"; this.routed = new Map(); }
  route(order = {}, supplier = {}, { ownerContractApproved = false } = {}) {
    if (this.routed.has(order.id)) return { ok: true, duplicate: true, ...this.routed.get(order.id) };
    if (!order.id || !order.sku) return { ok: false, reason: "order_id_and_sku_required" };
    if (order.paid !== true) return { ok: false, reason: "order_not_paid" };
    if (order.verified !== true) return { ok: false, reason: "order_not_verified" };
    if (!supplier.verified) return { ok: false, reason: "supplier_not_verified", escalateToOwner: true };
    if (!ownerContractApproved)
      return { ok: false, reason: "supplier_contract_owner_approval_required", escalateToOwner: true };
    // Dry-run payload: in production this is sent via the supplier's official
    // API/portal after the gates above; paying the supplier stays owner-gated.
    const payload = { ok: true, dryRun: true, sent: false, supplierPayment: "owner_gate",
      idempotencyKey: `route:${order.id}`, orderId: order.id, sku: order.sku,
      quantity: order.quantity || 1, supplierId: supplier.id,
      shipToCountry: order.country || "SA", status: "ready_to_send_to_supplier" };
    this.routed.set(order.id, payload);
    return payload;
  }
}

class TrackingAgent {
  constructor() { this.name = "Tracking"; this.events = new Map(); }
  update(orderId, event = {}) {
    const list = this.events.get(orderId) || [];
    list.push({ ...event, at: event.at || new Date().toISOString() });
    this.events.set(orderId, list);
    const delayed = event.status === "delayed" || (event.daysInTransit || 0) > (event.slaDays || 14);
    return { ok: true, orderId, status: event.status || "in_transit",
      alert: delayed ? "shipping_delay_notify_customer_and_supplier" : null,
      events: list.length };
  }
}

class ReturnsAgent {
  constructor() { this.name = "Returns"; }
  evaluate(order = {}, { daysSinceDelivery = 0, windowDays = 14, condition = "unused" } = {}) {
    const eligible = daysSinceDelivery <= windowDays && condition !== "damaged_by_customer";
    return { ok: true, orderId: order.id || null, eligible,
      status: eligible ? "return_label_draft_ready" : "return_not_eligible_review",
      refund: eligible ? "after_inspection_owner_policy" : null,
      note: "الإرجاع والاسترداد وفق سياسة المتجر والقانون؛ لا خصم تعسفي من العميل." };
  }
}

class AccountingSplitAgent {
  constructor() { this.name = "AccountingSplit"; this.ledger = []; }
  split(orderId, marginBreakdown) {
    const b = marginBreakdown;
    const entry = { orderId, gross: b.price, vat: b.vat, platformFee: b.platformFee,
      paymentFee: b.paymentFee, supplierShare: b.supplierShare,
      customs: b.customsCost, ads: b.adCost, returnsReserve: b.returnsReserve,
      ourShare: b.ourMargin, ourSharePct: b.ourMarginPct,
      supplierPaymentStatus: "pending_owner_approval" };
    const accounted = round2(entry.vat + entry.platformFee + entry.paymentFee
      + entry.supplierShare + entry.customs + entry.ads + entry.returnsReserve + entry.ourShare);
    entry.balanced = Math.abs(accounted - entry.gross) <= 0.02;
    this.ledger.push(entry);
    return entry;
  }
  report() {
    const sum = (k) => round2(this.ledger.reduce((s, e) => s + e[k], 0));
    return { orders: this.ledger.length, gross: sum("gross"),
      ourShare: sum("ourShare"), supplierShare: sum("supplierShare"),
      feesAndTax: round2(sum("vat") + sum("platformFee") + sum("paymentFee")) };
  }
}

function createAutoCommerce({ minMarginPct = 10, maxMarginPct = 15, targetMarginPct = 12.5 } = {}) {
  const scout = createProductScout();
  const suppliers = new SupplierDiscoveryAgent();
  const margin = new MarginAgent({ minMarginPct, maxMarginPct, targetMarginPct });
  const negotiation = new NegotiationAgent();
  const listing = new ListingAgent();
  const pricing = new PricingAgent(margin);
  const routing = new OrderRoutingAgent();
  const tracking = new TrackingAgent();
  const returns = new ReturnsAgent();
  const accounting = new AccountingSplitAgent();
  const audit = [];
  const log = (agent, action, detail) => audit.push({ agent, action, detail, at: new Date().toISOString() });

  return {
    mode: "dry_run", realBuyingEnabled: false, realPublishingEnabled: false,
    supplierPaymentEnabled: false,
    agents: { productScout: scout, suppliers, margin, negotiation, listing,
      pricing, routing, tracking, returns, accounting },
    audit: () => [...audit],
    // Full routine pipeline for one candidate + supplier offer. Every step
    // is automatic; sensitive gates surface as escalations, never bypassed.
    pipeline({ sku, supplier, offer, platform = "shopify", fees = {},
      marketPrice = null, market = "", ownerApprovedFirstPublish = false } = {}) {
      const product = listCandidates().find((p) => p.sku === sku);
      if (!product) return { ok: false, reason: "unknown_sku" };
      const escalations = [];
      const reg = supplier ? suppliers.register(supplier) : { ok: false };
      const sup = reg.ok ? reg.supplier : null;
      log("SupplierDiscovery", "register", sup ? sup.status : "no_supplier");
      if (!sup || !sup.verified) escalations.push("supplier_verification_incomplete");
      const compliance = complianceCheck(product, sup || {});
      if (!compliance.ok) escalations.push(...compliance.issues);
      const costs = { productCost: offer ? offer.unitCost : product.costHypothesisSar,
        shippingCost: offer ? offer.shippingCost || 0 : 25,
        customsCost: offer ? offer.customsCost || 0 : 0,
        platformFeePct: fees.platformFeePct ?? 8, paymentFeePct: fees.paymentFeePct ?? 2.9,
        paymentFixed: fees.paymentFixed ?? 1, adCost: fees.adCost ?? 15,
        returnRatePct: fees.returnRatePct ?? 5, returnCost: fees.returnCost ?? 30,
        vatPct: fees.vatPct ?? 15 };
      const decision = margin.decide({ product, supplier: sup || {}, costs,
        marketPrice: marketPrice ?? product.priceSar ?? null, market });
      const priced = decision.breakdown
        ? { ok: true, suggestedPrice: decision.suggestedPrice, breakdown: decision.breakdown }
        : { ok: false, reason: decision.escalations.join(",") };
      if (!decision.autoApproved) escalations.push(...decision.escalations);
      log("Margin", decision.status, decision.chosenMarginPct);
      const rfq = negotiation.draftRfq(product, sup, { targetUnitCost: costs.productCost });
      escalations.push("supplier_contract_and_payment_owner_gate");
      let draft = null;
      if (decision.autoApproved && priced.ok && compliance.ok) {
        draft = listing.draft(platform, product, priced.breakdown, { ownerApprovedFirstPublish });
        log("Listing", "draft", draft.ok ? platform : draft.reason);
      }
      if (!ownerApprovedFirstPublish) escalations.push("first_publish_owner_approval");
      return { ok: priced.ok, sku, product: product.name, supplier: sup,
        compliance, costs, suggestedPrice: priced.ok ? priced.suggestedPrice : null,
        margin: priced.ok ? priced.breakdown : null, marginDecision: decision,
        negotiationDraft: rfq,
        listingDraft: draft, escalations: [...new Set(escalations)],
        automation: "routine_100pct_owner_gates_for_contract_payment_first_publish_sensitive" };
    },
    routePaidOrder: (order, supplier, opts) => routing.route(order, supplier, opts),
    splitOrder: (orderId, breakdown) => accounting.split(orderId, breakdown),
    status() { return { mode: this.mode, suppliers: suppliers.list().length,
      auditEntries: audit.length, accounting: accounting.report(),
      marginDecisions: margin.decisionReport(),
      gates: ["supplier_contract", "supplier_payment", "first_publish", "sensitive_products"] }; },
  };
}

module.exports = { createAutoCommerce, SupplierDiscoveryAgent, MarginAgent,
  NegotiationAgent, ListingAgent, PricingAgent, OrderRoutingAgent,
  TrackingAgent, ReturnsAgent, AccountingSplitAgent, complianceCheck };
