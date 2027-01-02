"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createMiracleOperations } = require("../services/miracleOperations");

test("accounting agents: journal, VAT invoice SA/EU, reconciliation, P&L, payment gate", () => {
  const ops = createMiracleOperations();
  assert.strictEqual(ops.accounting.postEntry({ debit: "cash", credit: "revenue", amount: 1000 }).ok, true);
  assert.strictEqual(ops.accounting.postEntry({ debit: "expenses", credit: "cash", amount: 400 }).ok, true);
  assert.strictEqual(ops.accounting.postEntry({ debit: "cash", credit: "cash", amount: 5 }).ok, false);
  const inv = ops.accounting.createInvoice({ customer: "عميل", country: "SA", items: [{ qty: 2, unitPrice: 100 }] });
  assert.strictEqual(inv.invoice.vat, 30); assert.strictEqual(inv.invoice.total, 230);
  const eu = ops.accounting.createInvoice({ customer: "Kunde", country: "DE", items: [{ qty: 1, unitPrice: 100 }] });
  assert.strictEqual(eu.invoice.vatRate, 0.19);
  const rec = ops.accounting.reconcile(
    [{ reference: "P1", amount: 500 }, { reference: "P2", amount: 200 }],
    [{ reference: "P1", amount: 500 }]);
  assert.strictEqual(rec.matched, 1); assert.strictEqual(rec.unmatched.length, 1);
  assert.strictEqual(ops.accounting.profitLoss().net, 600);
  assert.strictEqual(ops.accounting.pay(100, false).escalateToOwner, true);
  assert.strictEqual(ops.accounting.pay(100, true).reason, "dry_run_no_real_payments");
});

test("customs agents: HS proposal, restricted block, landed cost, documents", () => {
  const ops = createMiracleOperations();
  const c = ops.customs.classify("منظم مطبخ بلاستيكي");
  assert.ok(c.hsCode); assert.strictEqual(c.confidence, "proposal_needs_broker_review");
  assert.strictEqual(ops.customs.classify("counterfeit watch").restricted, true);
  const cost = ops.customs.estimateLandedCost({ goodsValue: 1000, freight: 200, dutyRate: 0.05, vatRate: 0.15 });
  assert.strictEqual(cost.cif, 1200); assert.strictEqual(cost.duty, 60);
  assert.strictEqual(cost.vat, 189); assert.strictEqual(cost.total, 1449);
  assert.ok(ops.customs.documentsFor("SA", "perfume").documents.includes("sfda_or_safety_approval"));
});

test("shipping agents: carrier quote, draft shipment, delay alert, returns", () => {
  const ops = createMiracleOperations();
  const q = ops.shipping.quote({ weightKg: 2, destination: "DE", options: [
    { carrier: "A", base: 50, perKg: 10, days: 7, reliability: 0.9 },
    { carrier: "B", base: 90, perKg: 20, days: 3, reliability: 0.98 }] });
  assert.strictEqual(q.ok, true); assert.ok(q.best.carrier);
  const s = ops.shipping.createShipmentDraft({ orderId: "O1", carrier: q.best.carrier, destination: "DE" });
  assert.strictEqual(s.shipment.status, "draft_label");
  const t = ops.shipping.track(s.shipment.id, [{ type: "delay" }]);
  assert.strictEqual(t.alert, "delay_detected_notify_customer");
  assert.strictEqual(ops.shipping.returnPlan({ orderId: "O1", country: "DE", reason: "damaged" }).status, "return_draft");
});

test("supplier agents: verification, quote comparison, reorder gate, audit", () => {
  const ops = createMiracleOperations();
  const sup = ops.suppliers.addSupplier({ name: "Global Supplier", country: "NL" });
  assert.strictEqual(ops.suppliers.verify(sup.id, { identity: true }).ok, false);
  assert.strictEqual(ops.suppliers.verify(sup.id,
    { identity: true, quality: true, rights: true, exportCompliance: true }).ok, true);
  const cmp = ops.suppliers.compareQuotes([
    { supplierId: sup.id, unitPrice: 40, freightPerUnit: 5, leadDays: 10, qualityScore: 0.9 },
    { supplierId: "SUP-X", unitPrice: 55, freightPerUnit: 2, leadDays: 4, qualityScore: 0.8 }]);
  assert.strictEqual(cmp.ok, true); assert.ok(cmp.best.landedUnit > 0);
  const re = ops.suppliers.reorderProposal({ sku: "SKU1", stock: 5, reorderPoint: 20 });
  assert.strictEqual(re.escalateToOwner, true);
  assert.strictEqual(ops.suppliers.reorderProposal({ sku: "SKU1", stock: 50, reorderPoint: 20 }).action, "none");
  const st = ops.status();
  assert.strictEqual(st.mode, "dry_run"); assert.ok(st.auditEvents > 0);
  assert.ok(st.automationPolicy.automated100.length >= 4);
});
