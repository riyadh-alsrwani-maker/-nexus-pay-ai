"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createAutoCommerce, MarginAgent, complianceCheck } =
  require("../services/miracleCommerce/autoCommerce");

const verifiedSupplier = { id: "SUP-1", name: "مورد موثوق", country: "SA",
  identityVerified: true, qualitySamplePassed: true, rightsConfirmed: true,
  exportDocsReady: true, returnsPolicyAgreed: true, shippingSlaAgreed: true,
  rating: 4.6, onTimePct: 95, defectPct: 1, leadDays: 5 };

test("margin: price solves chosen 10-15 share after all costs and VAT", () => {
  const m = new MarginAgent();
  const r = m.priceForTargetMargin({ productCost: 42, shippingCost: 20, customsCost: 5,
    platformFeePct: 8, paymentFeePct: 2.9, paymentFixed: 1, adCost: 15,
    returnRatePct: 5, returnCost: 30, vatPct: 15 });
  assert.strictEqual(r.ok, true);
  assert.ok(Math.abs(r.breakdown.ourMarginPct - 12.5) < 0.2);
  assert.strictEqual(r.breakdown.viable, true);
  assert.ok(r.breakdown.supplierShare === 62);
});

test("margin: outside owner 10-15 range is not auto-approvable", () => {
  const m = new MarginAgent({});
  const low = m.breakdown({ price: 80, productCost: 42, shippingCost: 20, adCost: 15 });
  assert.strictEqual(low.viable, false);
  const high = m.priceForTargetMargin({ productCost: 42, targetMarginPct: 25 });
  assert.strictEqual(high.ok, false);
  assert.strictEqual(high.escalateToOwner, true);
  assert.strictEqual(high.reason, "margin_outside_owner_range_10_15");
  const bad = m.priceForTargetMargin({ productCost: 10, platformFeePct: 80, targetMarginPct: 12.5 });
  assert.strictEqual(bad.ok, false);
});

const fullCosts = { productCost: 42, shippingCost: 20, customsCost: 5,
  platformFeePct: 8, paymentFeePct: 2.9, paymentFixed: 1, adCost: 15,
  returnRatePct: 5, returnCost: 30, vatPct: 15 };
const kitchen = { name: "منظمات مطبخ", category: "home_kitchen", competition: 3, demand: 4 };

test("margin agent auto-approves chosen share inside 10-15 when competitive", () => {
  const m = new MarginAgent();
  const d = m.decide({ product: kitchen,
    supplier: { id: "S", verified: true, rightsConfirmed: true },
    costs: fullCosts, marketPrice: 119 });
  assert.strictEqual(d.autoApproved, true);
  assert.ok(d.chosenMarginPct >= 10 && d.chosenMarginPct <= 15);
  assert.ok(d.suggestedPrice <= 119 * 1.10 + 0.01);
  assert.strictEqual(m.decisionReport().autoApproved, 1);
});

test("margin agent escalates unknown costs, unverified supplier, sensitive, contract", () => {
  const m = new MarginAgent();
  const unknown = m.decide({ product: kitchen,
    supplier: { id: "S", verified: true, rightsConfirmed: true },
    costs: { productCost: 42 }, marketPrice: 119 });
  assert.strictEqual(unknown.autoApproved, false);
  assert.ok(unknown.escalations.some((e) => e.startsWith("unknown_costs")));
  const unverified = m.decide({ product: kitchen, supplier: { id: "S" },
    costs: fullCosts, marketPrice: 119 });
  assert.strictEqual(unverified.escalateToOwner, true);
  const sensitive = m.decide({ product: { name: "عطر", category: "fragrance_gifts" },
    supplier: { id: "S", verified: true, rightsConfirmed: true },
    costs: fullCosts, marketPrice: 300 });
  assert.strictEqual(sensitive.autoApproved, false);
  const contract = m.decide({ product: kitchen,
    supplier: { id: "S", verified: true, rightsConfirmed: true },
    costs: fullCosts, marketPrice: 119, requiresSupplierPayment: true });
  assert.strictEqual(contract.autoApproved, false);
  assert.ok(contract.escalations.includes("supplier_payment_owner_gate"));
});

test("margin agent escalates when price uncompetitive even at 10%", () => {
  const m = new MarginAgent();
  const d = m.decide({ product: kitchen,
    supplier: { id: "S", verified: true, rightsConfirmed: true },
    costs: fullCosts, marketPrice: 100 });
  assert.strictEqual(d.autoApproved, false);
  assert.ok(d.escalations.includes("price_not_competitive_even_at_10pct"));
  assert.strictEqual(d.chosenMarginPct, 10);
});

test("supplier discovery: verification checklist, never assumed", () => {
  const a = createAutoCommerce();
  const lead = a.agents.suppliers.register({ id: "S2", name: "جديد", country: "CN" });
  assert.strictEqual(lead.supplier.verified, false);
  const ok = a.agents.suppliers.register(verifiedSupplier);
  assert.strictEqual(ok.supplier.verified, true);
});

test("compliance: counterfeit and sensitive products escalate", () => {
  assert.strictEqual(complianceCheck({ name: "حقيبة مقلد" }).ok, false);
  assert.strictEqual(complianceCheck({ name: "عطر", category: "fragrance_gifts",
    approvals: ["SFDA"] }).escalateToOwner, true);
  assert.strictEqual(complianceCheck({ name: "منظم مطبخ", category: "home_kitchen" },
    { id: "x", verified: true, rightsConfirmed: true }).ok, true);
});

test("negotiation: drafts only, never sent or contracted", () => {
  const a = createAutoCommerce();
  const rfq = a.agents.negotiation.draftRfq({ sku: "X", name: "منظم" }, verifiedSupplier, {});
  assert.strictEqual(rfq.sent, false);
  assert.strictEqual(rfq.escalateToOwner, true);
});

test("pipeline: automatic draft with owner gates surfaced", () => {
  const a = createAutoCommerce();
  const r = a.pipeline({ sku: "SCOUT-HOME-002", supplier: verifiedSupplier,
    offer: { supplierId: "SUP-1", unitCost: 42, shippingCost: 20, customsCost: 5 },
    platform: "shopify" });
  assert.strictEqual(r.ok, true);
  assert.ok(r.suggestedPrice > 0);
  assert.strictEqual(r.margin.viable, true);
  assert.strictEqual(r.listingDraft.ok, true);
  assert.strictEqual(r.listingDraft.publishReal, false);
  assert.ok(r.escalations.includes("first_publish_owner_approval"));
  assert.ok(r.escalations.includes("supplier_contract_and_payment_owner_gate"));
  assert.strictEqual(a.realBuyingEnabled, false);
});

test("pipeline: sensitive product held by compliance", () => {
  const a = createAutoCommerce();
  const r = a.pipeline({ sku: "SCOUT-GIFT-001", supplier: verifiedSupplier,
    offer: { supplierId: "SUP-1", unitCost: 95, shippingCost: 25 } });
  assert.strictEqual(r.compliance.ok, false);
  assert.strictEqual(r.listingDraft, null);
});

test("order routing: paid+verified+contract gates, idempotent, dry-run", () => {
  const a = createAutoCommerce();
  const sup = a.agents.suppliers.register(verifiedSupplier).supplier;
  assert.strictEqual(a.routePaidOrder({ id: "O1", sku: "X", paid: false, verified: true },
    sup, { ownerContractApproved: true }).ok, false);
  assert.strictEqual(a.routePaidOrder({ id: "O1", sku: "X", paid: true, verified: true },
    sup, {}).reason, "supplier_contract_owner_approval_required");
  const routed = a.routePaidOrder({ id: "O1", sku: "X", paid: true, verified: true },
    sup, { ownerContractApproved: true });
  assert.strictEqual(routed.ok, true); assert.strictEqual(routed.sent, false);
  assert.strictEqual(routed.supplierPayment, "owner_gate");
  const again = a.routePaidOrder({ id: "O1", sku: "X", paid: true, verified: true },
    sup, { ownerContractApproved: true });
  assert.strictEqual(again.duplicate, true);
});

test("pricing: bounded repricing, big jumps escalate", () => {
  const a = createAutoCommerce();
  const costs = { productCost: 42, shippingCost: 20, customsCost: 5, adCost: 15 };
  const small = a.agents.pricing.reprice(140, costs, { maxChangePct: 50 });
  assert.strictEqual(small.ok, true);
  const big = a.agents.pricing.reprice(100, costs, { maxChangePct: 10 });
  assert.strictEqual(big.ok, false); assert.strictEqual(big.escalateToOwner, true);
});

test("accounting split balances gross into shares, fees and tax", () => {
  const a = createAutoCommerce();
  const priced = a.agents.margin.priceForTargetMargin({ productCost: 42,
    shippingCost: 20, customsCost: 5, platformFeePct: 8, paymentFeePct: 2.9,
    paymentFixed: 1, adCost: 15, returnRatePct: 5, returnCost: 30 });
  const entry = a.splitOrder("O9", priced.breakdown);
  assert.strictEqual(entry.balanced, true);
  assert.strictEqual(entry.supplierPaymentStatus, "pending_owner_approval");
  assert.ok(a.agents.accounting.report().ourShare > 0);
});

test("tracking delay alert and returns eligibility", () => {
  const a = createAutoCommerce();
  const t = a.agents.tracking.update("O1", { status: "in_transit", daysInTransit: 20, slaDays: 14 });
  assert.ok(t.alert);
  assert.strictEqual(a.agents.returns.evaluate({ id: "O1" }, { daysSinceDelivery: 3 }).eligible, true);
  assert.strictEqual(a.agents.returns.evaluate({ id: "O1" }, { daysSinceDelivery: 30 }).eligible, false);
});
