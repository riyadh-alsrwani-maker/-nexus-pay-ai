"use strict";
// Specialized operations agents: accounting, customs, shipping, suppliers.
// 100% automation for routine work; owner escalation for real money,
// contracts, deletion and sensitive compliance. Dry-run: no real
// payments, purchases or shipments are executed here.
const round2 = (n) => Math.round(n * 100) / 100;

class AuditLog {
  constructor() { this.events = []; }
  log(agent, action, detail = {}) {
    const e = { agent, action, detail, at: new Date().toISOString() };
    this.events.push(e); return e;
  }
}

// ---------- Accounting agents ----------
const VAT_RATES = { SA: 0.15, AE: 0.05, GB: 0.20, DE: 0.19, FR: 0.20, NL: 0.21, ES: 0.21, IT: 0.22, US: 0 };
class AccountingAgents {
  constructor(audit) {
    this.audit = audit; this.journal = []; this.invoices = []; this.seq = 0;
    this.agents = ["ledger-agent", "invoice-agent", "vat-agent", "reconciliation-agent", "reporting-agent"];
  }
  postEntry({ debit, credit, amount, currency = "SAR", memo = "" }) {
    if (!(amount > 0) || !debit || !credit || debit === credit)
      return { ok: false, reason: "invalid_journal_entry" };
    const e = { id: `JE-${++this.seq}`, debit, credit, amount: round2(amount), currency, memo, at: new Date().toISOString() };
    this.journal.push(e); this.audit.log("ledger-agent", "post_entry", { id: e.id });
    return { ok: true, entry: e };
  }
  createInvoice({ customer, items, country = "SA", currency = "SAR" }) {
    if (!customer || !Array.isArray(items) || !items.length) return { ok: false, reason: "invalid_invoice" };
    const subtotal = round2(items.reduce((s, i) => s + i.qty * i.unitPrice, 0));
    const vatRate = VAT_RATES[country] ?? null;
    if (vatRate === null) return { ok: false, reason: "unknown_vat_country", escalateToOwner: true };
    const vat = round2(subtotal * vatRate);
    const inv = { id: `INV-${++this.seq}`, customer, items, country, currency,
      subtotal, vatRate, vat, total: round2(subtotal + vat), status: "draft" };
    this.invoices.push(inv); this.audit.log("invoice-agent", "create_invoice", { id: inv.id, total: inv.total });
    return { ok: true, invoice: inv };
  }
  reconcile(platformPayouts, bankCredits) {
    // Match platform payouts to bank credits by amount+reference.
    const unmatched = [];
    const bank = [...bankCredits];
    for (const p of platformPayouts) {
      const i = bank.findIndex((b) => b.reference === p.reference && Math.abs(b.amount - p.amount) < 0.01);
      if (i >= 0) bank.splice(i, 1); else unmatched.push(p);
    }
    const result = { matched: platformPayouts.length - unmatched.length, unmatched, unmatchedBank: bank };
    this.audit.log("reconciliation-agent", "reconcile", { matched: result.matched, unmatched: unmatched.length });
    return result;
  }
  profitLoss() {
    const income = this.journal.filter((e) => e.credit === "revenue").reduce((s, e) => s + e.amount, 0);
    const expenses = this.journal.filter((e) => e.debit === "expenses").reduce((s, e) => s + e.amount, 0);
    return { income: round2(income), expenses: round2(expenses), net: round2(income - expenses),
      cashFlow: round2(income - expenses), paymentsEnabled: false };
  }
  pay(amount, ownerApproved) {
    if (!ownerApproved) return { ok: false, reason: "owner_approval_required", escalateToOwner: true };
    return { ok: false, reason: "dry_run_no_real_payments", amount };
  }
  status() { return { agents: this.agents, entries: this.journal.length, invoices: this.invoices.length, ...this.profitLoss() }; }
}

// ---------- Customs agents ----------
const RESTRICTED = ["weapon", "narcotic", "counterfeit", "سلاح", "مخدر", "مقلد"];
const HS_HINTS = [
  { kw: ["organizer", "منظم", "kitchen", "مطبخ"], hs: "3924.90", note: "أدوات منزلية بلاستيكية - مقترح يحتاج مراجعة مخلص" },
  { kw: ["tumbler", "كوب", "cup"], hs: "7323.93", note: "أدوات مطبخ معدنية - مقترح يحتاج مراجعة" },
  { kw: ["resistance band", "أحزمة مقاومة"], hs: "9506.91", note: "معدات لياقة - مقترح يحتاج مراجعة" },
  { kw: ["phone holder", "حامل جوال"], hs: "3926.90", note: "مصنوعات بلاستيكية - مقترح يحتاج مراجعة" },
  { kw: ["perfume", "عطر", "بخور"], hs: "3303.00", note: "عطور - يتطلب موافقات SFDA/سلامة" },
  { kw: ["light", "إضاءة", "sensor"], hs: "9405.42", note: "إضاءة - فحص SABER/سلامة كهربائية" },
];
class CustomsAgents {
  constructor(audit) {
    this.audit = audit; this.alerts = [];
    this.agents = ["hs-classifier-agent", "duty-estimator-agent", "documents-agent", "restricted-goods-agent", "policy-watch-agent"];
  }
  classify(productName) {
    const name = String(productName || "").toLowerCase();
    if (RESTRICTED.some((r) => name.includes(r)))
      return { ok: false, restricted: true, reason: "restricted_or_prohibited", escalateToOwner: true };
    const hit = HS_HINTS.find((h) => h.kw.some((k) => name.includes(k.toLowerCase())));
    const result = hit
      ? { ok: true, hsCode: hit.hs, note: hit.note, confidence: "proposal_needs_broker_review" }
      : { ok: true, hsCode: null, note: "لا تصنيف مقترح - يراجع مخلص جمركي", confidence: "unknown", escalateToOwner: true };
    this.audit.log("hs-classifier-agent", "classify", { productName, hsCode: result.hsCode });
    return result;
  }
  estimateLandedCost({ goodsValue, freight = 0, insurance = 0, dutyRate = 0.05, vatRate = 0.15, currency = "SAR" }) {
    if (!(goodsValue > 0)) return { ok: false, reason: "invalid_goods_value" };
    const cif = round2(goodsValue + freight + insurance);
    const duty = round2(cif * dutyRate);
    const vat = round2((cif + duty) * vatRate);
    const total = round2(cif + duty + vat);
    this.audit.log("duty-estimator-agent", "estimate", { total, currency });
    return { ok: true, currency, cif, duty, vat, total, estimateOnly: true,
      note: "تقدير فقط؛ الرسوم الفعلية حسب تصنيف HS ودولة الوصول واتفاقيات التجارة" };
  }
  documentsFor(destination, productType = "general") {
    const base = ["commercial_invoice", "packing_list", "certificate_of_origin", "bill_of_lading_or_awb"];
    if (["perfume", "cosmetics", "عطر"].includes(productType)) base.push("sfda_or_safety_approval", "msds_if_applicable");
    if (productType === "electronics") base.push("saber_or_ce_certificate", "test_report");
    return { destination, documents: base, status: "checklist_draft" };
  }
  policyWatch(country, change) {
    const a = { country, change, at: new Date().toISOString(), alert: "customs_policy_change" };
    this.alerts.push(a); this.audit.log("policy-watch-agent", "alert", a); return a;
  }
  status() { return { agents: this.agents, alerts: this.alerts.length, mode: "estimate_and_checklist_only" }; }
}

// ---------- Shipping agents ----------
class ShippingAgents {
  constructor(audit) {
    this.audit = audit; this.shipments = []; this.seq = 0;
    this.agents = ["carrier-selector-agent", "label-agent", "tracking-agent", "returns-agent", "delay-alert-agent"];
  }
  quote({ weightKg, destination, options }) {
    if (!(weightKg > 0) || !Array.isArray(options) || !options.length)
      return { ok: false, reason: "invalid_quote_request" };
    const scored = options.map((o) => ({ ...o, destination,
      total: round2(o.base + o.perKg * weightKg),
      score: round2((o.base + o.perKg * weightKg) + o.days * 4 - (o.reliability || 0.9) * 20) }))
      .sort((a, b) => a.score - b.score);
    this.audit.log("carrier-selector-agent", "quote", { best: scored[0].carrier });
    return { ok: true, best: scored[0], options: scored, dryRun: true };
  }
  createShipmentDraft({ orderId, carrier, destination }) {
    const s = { id: `SHP-${++this.seq}`, orderId, carrier, destination,
      status: "draft_label", tracking: null, documents: ["label_draft", "customs_declaration_draft"] };
    this.shipments.push(s); this.audit.log("label-agent", "draft_shipment", { id: s.id });
    return { ok: true, shipment: s, note: "مسودة فقط؛ الشراء والطباعة الحقيقية بعد ربط الناقل وموافقة المالك" };
  }
  track(shipmentId, events = []) {
    const s = this.shipments.find((x) => x.id === shipmentId);
    if (!s) return { ok: false, reason: "unknown_shipment" };
    const delayed = events.some((e) => e.type === "delay");
    return { ok: true, shipmentId, status: s.status, events,
      alert: delayed ? "delay_detected_notify_customer" : null };
  }
  returnPlan({ orderId, country, reason }) {
    return { ok: true, orderId, country, reason, status: "return_draft",
      steps: ["verify_return_window", "issue_return_label_draft", "inspect_on_arrival", "refund_after_inspection_owner_gate"] };
  }
  status() { return { agents: this.agents, shipments: this.shipments.length, mode: "dry_run" }; }
}

// ---------- Supplier agents ----------
class SupplierAgents {
  constructor(audit) {
    this.audit = audit; this.suppliers = []; this.rfqs = []; this.seq = 0;
    this.agents = ["supplier-discovery-agent", "verification-agent", "rfq-agent", "performance-agent", "reorder-agent"];
  }
  addSupplier(s) {
    const supplier = { id: `SUP-${++this.seq}`, verified: false, score: 0, orders: 0, onTime: 0, defects: 0, ...s };
    this.suppliers.push(supplier); return supplier;
  }
  verify(supplierId, checks = {}) {
    const s = this.suppliers.find((x) => x.id === supplierId);
    if (!s) return { ok: false, reason: "unknown_supplier" };
    const required = ["identity", "quality", "rights", "exportCompliance"];
    const missing = required.filter((k) => !checks[k]);
    s.verified = missing.length === 0;
    s.score = Math.round(((required.length - missing.length) / required.length) * 100);
    this.audit.log("verification-agent", "verify", { supplierId, verified: s.verified });
    return { ok: s.verified, supplierId, missing, score: s.score,
      escalateToOwner: !s.verified };
  }
  compareQuotes(quotes) {
    if (!Array.isArray(quotes) || !quotes.length) return { ok: false, reason: "no_quotes" };
    const ranked = quotes.map((q) => ({ ...q,
      landedUnit: round2(q.unitPrice + (q.freightPerUnit || 0) + (q.dutyPerUnit || 0)),
      score: round2(q.unitPrice + (q.freightPerUnit || 0) + (q.leadDays || 0) * 0.5 - (q.qualityScore || 0) * 2) }))
      .sort((a, b) => a.score - b.score);
    this.audit.log("rfq-agent", "compare_quotes", { best: ranked[0].supplierId });
    return { ok: true, best: ranked[0], ranked };
  }
  performance(supplierId) {
    const s = this.suppliers.find((x) => x.id === supplierId);
    if (!s) return { ok: false, reason: "unknown_supplier" };
    return { supplierId, orders: s.orders,
      onTimeRate: s.orders ? round2(s.onTime / s.orders) : null, defects: s.defects };
  }
  reorderProposal({ sku, stock, reorderPoint, maxAutoQty = 0, ownerApproved = false }) {
    if (stock > reorderPoint) return { ok: true, action: "none", sku, stock };
    if (!ownerApproved)
      return { ok: false, action: "propose_reorder", sku, stock, reorderPoint,
        reason: "owner_approval_required_for_purchase", escalateToOwner: true };
    return { ok: false, action: "dry_run_no_real_purchase", sku, maxAutoQty };
  }
  status() { return { agents: this.agents, suppliers: this.suppliers.length,
    verified: this.suppliers.filter((s) => s.verified).length, mode: "dry_run" }; }
}

function createMiracleOperations() {
  const audit = new AuditLog();
  const accounting = new AccountingAgents(audit);
  const customs = new CustomsAgents(audit);
  const shipping = new ShippingAgents(audit);
  const suppliers = new SupplierAgents(audit);
  return {
    mode: "dry_run", paymentsEnabled: false, purchasingEnabled: false, shippingEnabled: false,
    audit, accounting, customs, shipping, suppliers,
    automationPolicy: {
      automated100: ["قيود وفواتير وتقارير", "تصنيف HS مقترح وتقدير رسوم", "مقارنة ناقلين وموردين", "تتبع وتنبيهات", "مسودات مستندات وملصقات"],
      ownerEscalation: ["دفع أو شراء حقيقي", "عقود", "حذف", "امتثال حساس أو منتج مقيد", "شحن حقيقي"],
    },
    status() {
      return { mode: this.mode, accounting: accounting.status(), customs: customs.status(),
        shipping: shipping.status(), suppliers: suppliers.status(), auditEvents: audit.events.length,
        automationPolicy: this.automationPolicy };
    },
  };
}
module.exports = { createMiracleOperations, AccountingAgents, CustomsAgents, ShippingAgents, SupplierAgents, AuditLog, VAT_RATES };
