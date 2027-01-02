"use strict";
// Miracle SalesAgent: 100% automated sales cycle manager.
// Discover -> price (our margin) -> draft listing -> publish gate ->
// order -> payment verification -> supplier routing OR digital delivery
// (bot/product + license + activation) -> tracking -> support -> returns
// -> accounting/report. Owner escalation only for supplier contracts,
// supplier payments, first publish, and sensitive products.
// Hard rule: NO delivery (file, license, download) before payment is
// confirmed and the order is verified. Dry-run in this package: no real
// charge, shipment, email or download happens here.
const crypto = require("crypto");
const { createAutoCommerce } = require("./autoCommerce");

const hash = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

class DigitalDeliveryAgent {
  constructor() { this.name = "DigitalDelivery"; this.licenses = new Map(); this.deliveries = new Map(); }
  // Issue a license record. The raw key is returned once to the buyer
  // channel in production; only its hash is stored here.
  issueLicense({ orderId, sku, customerRef, seats = 1, months = 12 } = {}) {
    if (this.licenses.has(orderId)) return { ok: true, duplicate: true, license: this.licenses.get(orderId) };
    const rawKey = `MIR-${crypto.randomBytes(12).toString("hex").toUpperCase()}`;
    const license = { orderId, sku, customerRef: customerRef || "anonymous",
      keyHash: hash(rawKey), seats, activations: [], status: "issued",
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + months * 30 * 864e5).toISOString() };
    this.licenses.set(orderId, license);
    return { ok: true, license, rawKeyOnce: rawKey };
  }
  activate(orderId, rawKey, deviceRef) {
    const lic = this.licenses.get(orderId);
    if (!lic) return { ok: false, reason: "license_not_found" };
    if (lic.status !== "issued" && lic.status !== "active") return { ok: false, reason: `license_${lic.status}` };
    if (hash(rawKey) !== lic.keyHash) return { ok: false, reason: "invalid_license_key" };
    if (new Date(lic.expiresAt) < new Date()) { lic.status = "expired"; return { ok: false, reason: "license_expired" }; }
    if (!lic.activations.includes(deviceRef)) {
      if (lic.activations.length >= lic.seats) return { ok: false, reason: "seat_limit_reached" };
      lic.activations.push(deviceRef);
    }
    lic.status = "active";
    return { ok: true, status: "active", seatsUsed: lic.activations.length, seats: lic.seats,
      expiresAt: lic.expiresAt };
  }
  revoke(orderId, reason = "refund_or_abuse") {
    const lic = this.licenses.get(orderId);
    if (!lic) return { ok: false, reason: "license_not_found" };
    lic.status = "revoked"; lic.revokeReason = reason;
    return { ok: true, status: "revoked" };
  }
  // Deliver bot/product to the buyer. Blocked until paid + verified.
  deliver(order = {}, product = {}) {
    if (this.deliveries.has(order.id))
      return { ok: true, duplicate: true, ...this.deliveries.get(order.id) };
    if (order.paid !== true || order.paymentConfirmed !== true)
      return { ok: false, reason: "delivery_blocked_payment_not_confirmed" };
    if (order.verified !== true)
      return { ok: false, reason: "delivery_blocked_order_not_verified" };
    const issued = this.issueLicense({ orderId: order.id, sku: order.sku,
      customerRef: order.customerRef, seats: product.seats || 1,
      months: product.licenseMonths || 12 });
    const payload = { ok: true, dryRun: true, sent: false, orderId: order.id,
      sku: order.sku, channel: order.channel || "store_account_and_email",
      download: { type: product.type || "digital_download",
        // Production: short-lived signed URL from the store/platform.
        link: null, note: "رابط تحميل موقع قصير العمر يصدر من المتجر بعد الدفع" },
      licenseKeyOnce: issued.rawKeyOnce || null,
      license: { seats: issued.license.seats, expiresAt: issued.license.expiresAt,
        status: issued.license.status },
      installGuideAr: [
        "حمّل الحزمة من حسابك في المتجر بعد تأكيد الدفع",
        "انسخ ملف البوت/المنتج إلى مجلد Experts في MT5 إن كان بوتاً",
        "أعد تشغيل MT5 وحدّث Navigator ثم اسحب الخبير إلى الشارت",
        "فعّل Allow Algo Trading وأدخل مفتاح الترخيص عند الطلب",
        "ابدأ بحساب تجريبي وإعدادات مصغرة؛ التداول مخاطرة ولا وعد ربح",
      ],
      followUp: ["تأكيد التثبيت خلال 24 ساعة", "فحص التفعيل بعد 3 أيام",
        "تذكير تجديد قبل انتهاء الترخيص"],
      status: "ready_to_deliver" };
    this.deliveries.set(order.id, payload);
    return payload;
  }
}

class SupportAgent {
  constructor() { this.name = "Support"; this.tickets = []; }
  handle({ orderId, topic = "", message = "" } = {}) {
    const text = `${topic} ${message}`.toLowerCase();
    const kind = /تثبيت|install|mt5|navigator/.test(text) ? "installation"
      : /ترخيص|تفعيل|license|activate/.test(text) ? "license"
      : /شحن|تتبع|tracking|delivery/.test(text) ? "shipping"
      : /إرجاع|استرداد|refund|return/.test(text) ? "returns" : "general";
    const ticket = { id: `SUP-${this.tickets.length + 1}`, orderId: orderId || null,
      kind, status: kind === "returns" ? "policy_review" : "auto_answered",
      replyAr: {
        installation: "خطوات التثبيت: انسخ الملف إلى MQL5/Experts، أعد تشغيل MT5، حدّث Navigator، اسحب الخبير للشارت وفعّل Allow Algo Trading. جرّب تجريبياً أولاً.",
        license: "تأكد من إدخال مفتاح الترخيص كما وصلك بعد الدفع، وأن عدد الأجهزة لم يتجاوز مقاعد الترخيص، وأن الترخيص لم ينتهِ.",
        shipping: "حالة الشحن تظهر في حسابك بالمتجر؛ إن تأخر عن موعد التسليم المعلن نفتح متابعة مع المورد ونعلمك.",
        returns: "طلب الإرجاع يراجع وفق سياسة المتجر والقانون وحالة المنتج؛ الاسترداد بعد الفحص.",
        general: "استلمنا رسالتك وسنرد بتفاصيل طلبك؛ القرارات المالية الحساسة تراجع من المالك.",
      }[kind],
      escalateToOwner: kind === "returns" };
    this.tickets.push(ticket);
    return ticket;
  }
}

class SalesAgent {
  constructor(opts = {}) {
    this.name = "SalesAgent";
    this.auto = createAutoCommerce(opts);
    this.delivery = new DigitalDeliveryAgent();
    this.support = new SupportAgent();
    this.orders = new Map();
  }
  // Full automated cycle for one order. `product.type` digital/bot goes to
  // DigitalDelivery; physical goes to supplier routing. Payment must be
  // confirmed by the platform webhook in production — never assumed here.
  runCycle({ product = {}, supplier = null, offer = null, platform = "shopify",
    fees = {}, order = {}, ownerApprovedFirstPublish = false,
    ownerContractApproved = false } = {}) {
    const steps = []; const escalations = [];
    const step = (name, status, detail) => steps.push({ name, status, detail });
    // 1-3 discover/price/list (physical candidates via pipeline; digital
    // products price directly from their catalog price + margin check)
    let marginBreakdown = null;
    if (product.sku && String(product.sku).startsWith("SCOUT-")) {
      const p = this.auto.pipeline({ sku: product.sku, supplier, offer, platform,
        fees, ownerApprovedFirstPublish });
      step("discover_price_list", p.ok ? "done" : "blocked", p.suggestedPrice || p.reason);
      escalations.push(...(p.escalations || []));
      marginBreakdown = p.margin;
      if (!p.ok || !p.listingDraft) return this.finish(order, steps, escalations, "held_before_sale");
    } else {
      const priced = this.auto.agents.margin.breakdown({ price: product.priceSar || product.price,
        productCost: offer ? offer.unitCost : 0, shippingCost: offer ? offer.shippingCost || 0 : 0,
        customsCost: offer ? offer.customsCost || 0 : 0,
        platformFeePct: fees.platformFeePct ?? 8, paymentFeePct: fees.paymentFeePct ?? 2.9,
        paymentFixed: fees.paymentFixed ?? 1, adCost: fees.adCost ?? 15,
        returnRatePct: fees.returnRatePct ?? 5, returnCost: fees.returnCost ?? 30,
        vatPct: fees.vatPct ?? 15 });
      marginBreakdown = priced;
      // Own digital/bot products: the 10-15% rule governs supplier/dropship
      // share; here only the 10% floor applies (margin may exceed 15%).
      const floorOk = priced.ok && priced.ourMarginPct >= 10;
      step("price_margin", floorOk ? "done" : "blocked", priced.ourMarginPct);
      if (!floorOk) { escalations.push("margin_below_10_floor"); return this.finish(order, steps, escalations, "held_margin"); }
      if (!ownerApprovedFirstPublish) escalations.push("first_publish_owner_approval");
      step("list_draft", "done", platform);
    }
    // 4 order + payment gate
    if (!order.id) { step("order", "waiting", "no_order_yet"); return this.finish(order, steps, escalations, "listed_awaiting_order", marginBreakdown); }
    step("order_received", "done", order.id);
    if (order.paid !== true || order.paymentConfirmed !== true || order.verified !== true) {
      step("payment_verification", "blocked", "no_delivery_before_confirmed_payment");
      return this.finish(order, steps, escalations, "awaiting_payment_confirmation", marginBreakdown);
    }
    step("payment_verification", "done", "paid_and_verified");
    // 5 fulfillment
    const isDigital = ["digital_download", "bot", "software", "subscription"].includes(product.type)
      || !supplier;
    let fulfillment;
    if (isDigital) {
      fulfillment = this.delivery.deliver(order, product);
      step("digital_delivery_license", fulfillment.ok ? "done" : "blocked", fulfillment.status || fulfillment.reason);
    } else {
      const sup = this.auto.agents.suppliers.register(supplier).supplier;
      fulfillment = this.auto.routePaidOrder(order, sup, { ownerContractApproved });
      step("supplier_routing", fulfillment.ok ? "done" : "blocked", fulfillment.status || fulfillment.reason);
      if (!fulfillment.ok) escalations.push(fulfillment.reason);
      else escalations.push("supplier_payment_owner_gate");
    }
    if (!fulfillment.ok) return this.finish(order, steps, escalations, "fulfillment_held", marginBreakdown, fulfillment);
    // 6 tracking/support/returns/accounting
    if (!isDigital) step("tracking", "done", this.auto.agents.tracking.update(order.id,
      { status: "label_created" }).status);
    step("support_followup", "done", "install_and_activation_followup_scheduled");
    step("returns_window", "done", "policy_window_open");
    const split = marginBreakdown && marginBreakdown.ok
      ? this.auto.splitOrder(order.id, marginBreakdown) : null;
    step("accounting_split", split && split.balanced ? "done" : "review",
      split ? `our_share_${split.ourShare}` : "no_breakdown");
    return this.finish(order, steps, escalations, "sale_cycle_complete_dry_run",
      marginBreakdown, fulfillment, split);
  }
  finish(order, steps, escalations, status, margin = null, fulfillment = null, split = null) {
    const record = { ok: !status.startsWith("held"), dryRun: true, status,
      orderId: order.id || null, steps, escalations: [...new Set(escalations)],
      margin, fulfillment, accountingSplit: split,
      automation: "sales_100pct_owner_gates_contract_supplier_payment_first_publish" };
    if (order.id) this.orders.set(order.id, record);
    return record;
  }
  report() { return { orders: this.orders.size,
    accounting: this.auto.agents.accounting.report(),
    supportTickets: this.support.tickets.length,
    licenses: this.delivery.licenses.size }; }
}

function createSalesAgent(opts) { return new SalesAgent(opts); }
module.exports = { createSalesAgent, SalesAgent, DigitalDeliveryAgent, SupportAgent };
