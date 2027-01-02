"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createSalesAgent } = require("../services/miracleCommerce/salesCycle");

const bot = { sku: "NEXUSGRIDAI-PRO", name: "NexusGridAI Pro", type: "bot",
  priceSar: 1875, seats: 1, licenseMonths: 12 };
const paidOrder = { id: "ORD-100", sku: "NEXUSGRIDAI-PRO", paid: true,
  paymentConfirmed: true, verified: true, customerRef: "buyer-1" };

test("no delivery before confirmed payment", () => {
  const s = createSalesAgent();
  const r = s.delivery.deliver({ id: "O1", sku: bot.sku, paid: false, verified: true }, bot);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, "delivery_blocked_payment_not_confirmed");
  const cycle = s.runCycle({ product: bot, order: { ...paidOrder, paid: false },
    ownerApprovedFirstPublish: true });
  assert.strictEqual(cycle.status, "awaiting_payment_confirmation");
  assert.strictEqual(cycle.fulfillment, null);
});

test("digital bot sale: license, activation seats, install guide, accounting", () => {
  const s = createSalesAgent();
  const r = s.runCycle({ product: bot, order: paidOrder, ownerApprovedFirstPublish: true });
  assert.strictEqual(r.status, "sale_cycle_complete_dry_run");
  assert.ok(r.fulfillment.licenseKeyOnce.startsWith("MIR-"));
  assert.ok(r.fulfillment.installGuideAr.length >= 4);
  assert.strictEqual(r.accountingSplit.balanced, true);
  assert.ok(r.accountingSplit.ourShare > 0);
  const key = r.fulfillment.licenseKeyOnce;
  assert.strictEqual(s.delivery.activate("ORD-100", "wrong", "pc-1").ok, false);
  assert.strictEqual(s.delivery.activate("ORD-100", key, "pc-1").ok, true);
  assert.strictEqual(s.delivery.activate("ORD-100", key, "pc-2").reason, "seat_limit_reached");
  // duplicate delivery is idempotent, no second license
  const again = s.delivery.deliver(paidOrder, bot);
  assert.strictEqual(again.duplicate, true);
  assert.strictEqual(s.report().licenses, 1);
});

test("license revoke blocks activation", () => {
  const s = createSalesAgent();
  const r = s.runCycle({ product: bot, order: paidOrder, ownerApprovedFirstPublish: true });
  s.delivery.revoke("ORD-100");
  assert.strictEqual(s.delivery.activate("ORD-100", r.fulfillment.licenseKeyOnce, "pc-1").ok, false);
});

test("physical sale routes to verified supplier, payment stays owner gate", () => {
  const s = createSalesAgent();
  const supplier = { id: "SUP-1", name: "مورد", country: "SA", identityVerified: true,
    qualitySamplePassed: true, rightsConfirmed: true, exportDocsReady: true,
    returnsPolicyAgreed: true, shippingSlaAgreed: true };
  const r = s.runCycle({ product: { sku: "SCOUT-HOME-002", type: "physical" },
    supplier, offer: { supplierId: "SUP-1", unitCost: 42, shippingCost: 20, customsCost: 5 },
    order: { id: "ORD-200", sku: "SCOUT-HOME-002", paid: true, paymentConfirmed: true, verified: true },
    ownerApprovedFirstPublish: true, ownerContractApproved: true });
  assert.strictEqual(r.status, "sale_cycle_complete_dry_run");
  assert.strictEqual(r.fulfillment.supplierPayment, "owner_gate");
  assert.ok(r.escalations.includes("supplier_payment_owner_gate"));
  assert.ok(r.steps.some((x) => x.name === "tracking" && x.status === "done"));
});

test("support agent answers install/license and escalates returns", () => {
  const s = createSalesAgent();
  assert.strictEqual(s.support.handle({ topic: "تثبيت MT5" }).kind, "installation");
  assert.strictEqual(s.support.handle({ topic: "تفعيل الترخيص" }).kind, "license");
  assert.strictEqual(s.support.handle({ topic: "إرجاع واسترداد" }).escalateToOwner, true);
});

test("margin floor holds a sale that leaves too little for us", () => {
  const s = createSalesAgent();
  const r = s.runCycle({ product: { sku: "CHEAP", type: "digital_download", priceSar: 50 },
    offer: { unitCost: 40, shippingCost: 10 }, order: paidOrder,
    ownerApprovedFirstPublish: true });
  assert.strictEqual(r.status, "held_margin");
});
