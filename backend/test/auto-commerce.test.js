"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createAutoCommerce, MarginAgent, complianceCheck } =
  require("../services/miracleCommerce/autoCommerce");

const verifiedSupplier = { id: "SUP-1", name: "مورد موثوق", country: "SA",
  identityVerified: true, qualitySamplePassed: true, rightsConfirmed: true,
  exportDocsReady: true, returnsPolicyAgreed: true, shippingSlaAgreed: true,
  rating: 4.6, onTimePct: 95, defectPct: 1, leadDays: 5 };

test("margin: price solves target share after all costs and VAT", () => {
  const m = new MarginAgent({ minMarginPct: 15, targetMarginPct: 25 });
  const r = m.priceForTargetMargin({ productCost: 42, shippingCost: 20, customsCost: 5,
    platformFeePct: 8, paymentFeePct: 2.9, paymentFixed: 1, adCost: 15,
    returnRatePct: 5, returnCost: 30, vatPct: 15 });
  assert.strictEqual(r.ok, true);
  assert.ok(Math.abs(r.breakdown.ourMarginPct - 25) < 0.2);
  assert.strictEqual(r.breakdown.viable, true);
  assert.ok(r.breakdown.supplierShare === 62);
});

test("margin: below minimum is not viable; impossible fees rejected", () => {
  const m = new MarginAgent({});
  const low = m.breakdown({ price: 80, productCost: 42, shippingCost: 20, adCost: 15 });
  assert.strictEqual(low.viable, false);
  const bad = m.priceForTargetMargin({ productCost: 10, platformFeePct: 60, targetMarginPct: 40 });
  assert.strictEqual(bad.ok, false);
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
  const small = a.agents.pricing.reprice(240, costs, { maxChangePct: 50 });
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
