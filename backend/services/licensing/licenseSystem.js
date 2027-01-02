"use strict";
// NexusGridAI Pro licensing: one unique code per customer/order, bound to
// ONE MT5 account + ONE device. Only the hash is stored. The raw code is
// shown once after payment. Reuse on another account/device is rejected.
// Secrets (pepper / signing key) come from the environment, never code.
const crypto = require("node:crypto");

const hashCode = (code, pepper = "") =>
  crypto.createHash("sha256").update(`${pepper}:${String(code).trim().toUpperCase()}`).digest("hex");
const fingerprintHash = (v) => crypto.createHash("sha256").update(String(v || "")).digest("hex");

// Plans approved by owner 2027-01-02: paid trial $20 / 24h from first
// activation with an in-panel countdown; subscription $500 / 3 months.
const PLANS = {
  trial: { plan: "trial", sku: "nexusgridai-pro-trial-1d", priceUsd: 20, durationHours: 24, activationWindowDays: 30 },
  full: { plan: "full", sku: "nexusgridai-pro-3m", priceUsd: 500, months: 3 },
};
const TRIAL_CREDIT_USD = 20; // optional upgrade credit, documented per order

function generateCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no ambiguous chars
  const bytes = crypto.randomBytes(20);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
  return `NGAI-${chars.slice(0, 5)}-${chars.slice(5, 10)}-${chars.slice(10, 15)}-${chars.slice(15, 20)}`;
}

class LicenseSystem {
  constructor({ pepper = process.env.LICENSE_PEPPER || "", signingKey = process.env.LICENSE_SIGNING_KEY || "",
    maxResetsPerYear = 2, offlineGraceHours = 72, now = () => new Date() } = {}) {
    this.pepper = pepper; this.signingKey = signingKey;
    this.maxResetsPerYear = maxResetsPerYear; this.offlineGraceHours = offlineGraceHours;
    this.now = now; this.licenses = new Map(); this.byOrder = new Map(); this.audit = [];
    this.trialBindings = new Set(); // "acct:<id>" / "dev:<hash>" that already used a trial
  }
  log(event, data = {}) { this.audit.push({ at: this.now().toISOString(), event, ...data }); }
  // Sales agent: issue ONLY after confirmed payment. Idempotent per order.
  issue({ orderId, customerRef, plan = "full", sku, paymentConfirmed, paymentAmountUsd,
    ownerApprovedSecondTrial = false, closeOpenOnExpiry = false, upgradedFrom = null, trialCreditUsd = 0 } = {}) {
    if (!orderId || !customerRef) return { ok: false, reason: "order_and_customer_required" };
    const def = PLANS[plan]; if (!def) return { ok: false, reason: "unknown_plan" };
    if (paymentConfirmed !== true) return { ok: false, reason: "payment_not_confirmed_no_issue" };
    const dueUsd = Math.max(0, def.priceUsd - (trialCreditUsd || 0));
    if (paymentAmountUsd != null && Number(paymentAmountUsd) < dueUsd)
      return { ok: false, reason: "payment_amount_below_plan_price", dueUsd };
    if (this.byOrder.has(orderId)) return { ok: true, duplicate: true, license: this.publicView(this.byOrder.get(orderId)) };
    const code = generateCode();
    const lic = { id: crypto.randomUUID(), orderId, customerRef, plan, sku: sku || def.sku,
      priceUsd: def.priceUsd, paidUsd: paymentAmountUsd != null ? Number(paymentAmountUsd) : dueUsd,
      trialCreditUsd: trialCreditUsd || 0, upgradedFrom,
      codeHash: hashCode(code, this.pepper),
      status: "issued", mt5Account: null, deviceHash: null, seats: 1, resets: [],
      ownerApprovedSecondTrial: ownerApprovedSecondTrial === true,
      closeOpenOnExpiry: closeOpenOnExpiry === true,
      issuedAt: this.now().toISOString(), activatedAt: null,
      // Trial clock starts at FIRST activation, not at purchase.
      expiresAt: plan === "trial" ? null
        : new Date(this.now().getTime() + def.months * 30.44 * 864e5).toISOString(),
      activationDeadline: plan === "trial"
        ? new Date(this.now().getTime() + def.activationWindowDays * 864e5).toISOString() : null };
    this.licenses.set(lic.codeHash, lic); this.byOrder.set(orderId, lic);
    this.log("issued", { orderId, sku: lic.sku, plan, priceUsd: def.priceUsd, trialCreditUsd: lic.trialCreditUsd });
    return { ok: true, codeOnce: code, license: this.publicView(lic) };
  }
  // Countdown for the EA panel: remaining time, display text, expiry policy.
  countdown(lic) {
    if (!lic.expiresAt) return { started: false, remainingSeconds: null, display: "--:--:--",
      allowNewTrades: lic.status !== "revoked", closeOpenPositions: false };
    const remainingSeconds = Math.max(0, Math.floor((new Date(lic.expiresAt) - this.now()) / 1000));
    const pad = (n) => String(n).padStart(2, "0");
    const display = `${pad(Math.floor(remainingSeconds / 3600))}:${pad(Math.floor(remainingSeconds % 3600 / 60))}:${pad(remainingSeconds % 60)}`;
    const expired = remainingSeconds <= 0;
    return { started: true, expiresAt: lic.expiresAt, remainingSeconds, display, expired,
      // Expiry stops NEW trades; open positions are NOT auto-closed unless
      // the owner explicitly enabled closeOpenOnExpiry for this license.
      allowNewTrades: !expired && lic.status !== "revoked",
      closeOpenPositions: expired && lic.closeOpenOnExpiry === true };
  }
  // Upgrade trial -> subscription $500/3mo, optional documented $20 credit.
  upgradeFromTrial({ trialOrderId, orderId, customerRef, paymentConfirmed, paymentAmountUsd, applyTrialCredit = true } = {}) {
    const trial = this.byOrder.get(trialOrderId);
    if (!trial || trial.plan !== "trial") return { ok: false, reason: "trial_not_found" };
    const credit = applyTrialCredit ? TRIAL_CREDIT_USD : 0;
    const r = this.issue({ orderId, customerRef: customerRef || trial.customerRef, plan: "full",
      paymentConfirmed, paymentAmountUsd, upgradedFrom: trialOrderId, trialCreditUsd: credit });
    if (r.ok && !r.duplicate) { trial.upgradedTo = orderId; this.log("trial_upgraded", { trialOrderId, orderId, credit }); }
    return { ...r, dueUsd: PLANS.full.priceUsd - credit, trialCreditUsd: credit };
  }
  publicView(lic) { const { codeHash, deviceHash, ...rest } = lic; return { ...rest, bound: !!lic.mt5Account }; }
  find(code) { return this.licenses.get(hashCode(code || "", this.pepper)) || null; }
  // First activation binds account+device. Any other account/device: rejected.
  activate({ code, mt5Account, deviceFingerprint } = {}) {
    const lic = this.find(code);
    if (!lic) return { ok: false, reason: "invalid_code" };
    if (!mt5Account || !deviceFingerprint) return { ok: false, reason: "account_and_device_required" };
    const check = this.checkStatus(lic); if (!check.ok) return check;
    const dev = fingerprintHash(deviceFingerprint);
    if (!lic.mt5Account) {
      if (lic.plan === "trial" && !lic.ownerApprovedSecondTrial &&
          (this.trialBindings.has(`acct:${mt5Account}`) || this.trialBindings.has(`dev:${dev}`))) {
        this.log("second_trial_rejected", { orderId: lic.orderId });
        return { ok: false, reason: "trial_already_used_for_this_account_or_device_owner_approval_required" };
      }
      lic.mt5Account = String(mt5Account); lic.deviceHash = dev; lic.status = "active";
      lic.activatedAt = this.now().toISOString();
      if (lic.plan === "trial") {
        lic.expiresAt = new Date(this.now().getTime() + PLANS.trial.durationHours * 3600e3).toISOString();
        this.trialBindings.add(`acct:${lic.mt5Account}`); this.trialBindings.add(`dev:${dev}`);
      }
      this.log("activated_bound", { orderId: lic.orderId, mt5Account: lic.mt5Account, plan: lic.plan || "full" });
      return { ok: true, bound: true, plan: lic.plan || "full", countdown: this.countdown(lic),
        license: this.publicView(lic), token: this.signToken(lic) };
    }
    if (lic.mt5Account !== String(mt5Account)) { this.log("reuse_rejected_account", { orderId: lic.orderId }); return { ok: false, reason: "code_bound_to_another_mt5_account" }; }
    if (lic.deviceHash !== dev) { this.log("reuse_rejected_device", { orderId: lic.orderId }); return { ok: false, reason: "code_bound_to_another_device" }; }
    return { ok: true, bound: true, plan: lic.plan || "full", countdown: this.countdown(lic),
      license: this.publicView(lic), token: this.signToken(lic) };
  }
  checkStatus(lic) {
    if (lic.status === "revoked") return { ok: false, reason: "license_revoked", countdown: this.countdown(lic) };
    if (!lic.activatedAt && lic.activationDeadline && new Date(lic.activationDeadline) < this.now()) {
      lic.status = "expired"; return { ok: false, reason: "trial_activation_window_expired", countdown: this.countdown(lic) };
    }
    if (lic.expiresAt && new Date(lic.expiresAt) < this.now()) {
      lic.status = "expired";
      return { ok: false, reason: lic.plan === "trial" ? "trial_expired" : "license_expired",
        countdown: this.countdown(lic) };
    }
    return { ok: true };
  }
  // EA heartbeat validation over HTTPS.
  validate({ code, mt5Account, deviceFingerprint } = {}) {
    const lic = this.find(code);
    if (!lic) return { ok: false, reason: "invalid_code" };
    const check = this.checkStatus(lic); if (!check.ok) return check;
    if (!lic.mt5Account) return { ok: false, reason: "not_activated" };
    if (lic.mt5Account !== String(mt5Account)) return { ok: false, reason: "code_bound_to_another_mt5_account" };
    if (lic.deviceHash !== fingerprintHash(deviceFingerprint)) return { ok: false, reason: "code_bound_to_another_device" };
    lic.lastSeenAt = this.now().toISOString();
    return { ok: true, plan: lic.plan || "full", expiresAt: lic.expiresAt, countdown: this.countdown(lic),
      token: this.signToken(lic), offlineGraceHours: this.offlineGraceHours };
  }
  // Signed offline token: EA may run offline until token expiry (grace),
  // then must re-validate online. Server time is authoritative.
  signToken(lic) {
    if (!this.signingKey) return null;
    const payload = { sub: lic.id, acct: lic.mt5Account, exp: Math.floor(this.now().getTime() / 1000) + this.offlineGraceHours * 3600,
      licExp: lic.expiresAt };
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = crypto.createHmac("sha256", this.signingKey).update(body).digest("base64url");
    return `${body}.${sig}`;
  }
  verifyToken(token) {
    if (!this.signingKey || !token || !token.includes(".")) return { ok: false, reason: "token_invalid" };
    const [body, sig] = token.split(".");
    const expected = crypto.createHmac("sha256", this.signingKey).update(body).digest("base64url");
    if (sig.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return { ok: false, reason: "token_signature_invalid" };
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (payload.exp < Math.floor(this.now().getTime() / 1000)) return { ok: false, reason: "offline_grace_expired_revalidate_online" };
    return { ok: true, payload };
  }
  revoke({ orderId, reason = "refund_or_fraud" } = {}) {
    const lic = this.byOrder.get(orderId);
    if (!lic) return { ok: false, reason: "license_not_found" };
    lic.status = "revoked"; lic.revokedReason = reason;
    this.log("revoked", { orderId, reason });
    return { ok: true, license: this.publicView(lic) };
  }
  renew({ orderId, months = 3, paymentConfirmed } = {}) {
    const lic = this.byOrder.get(orderId);
    if (!lic) return { ok: false, reason: "license_not_found" };
    if (paymentConfirmed !== true) return { ok: false, reason: "payment_not_confirmed_no_renew" };
    if (lic.status === "revoked") return { ok: false, reason: "license_revoked" };
    if (lic.plan === "trial") return { ok: false, reason: "trial_cannot_renew_upgrade_to_subscription" };
    const base = Math.max(this.now().getTime(), new Date(lic.expiresAt).getTime());
    lic.expiresAt = new Date(base + months * 30.44 * 864e5).toISOString();
    if (lic.status === "expired") lic.status = lic.mt5Account ? "active" : "issued";
    this.log("renewed", { orderId, months });
    return { ok: true, license: this.publicView(lic) };
  }
  // Support agent: seat reset / transfer, owner-approved, limited, audited.
  resetSeat({ orderId, supportApproved, reason } = {}) {
    const lic = this.byOrder.get(orderId);
    if (!lic) return { ok: false, reason: "license_not_found" };
    if (supportApproved !== true) return { ok: false, reason: "support_approval_required" };
    const yearAgo = this.now().getTime() - 365 * 864e5;
    const recent = lic.resets.filter((r) => new Date(r.at).getTime() > yearAgo);
    if (recent.length >= this.maxResetsPerYear) return { ok: false, reason: "reset_limit_reached_owner_review" };
    lic.resets.push({ at: this.now().toISOString(), reason: reason || "device_change",
      previousAccount: lic.mt5Account });
    lic.mt5Account = null; lic.deviceHash = null; lic.status = "issued";
    this.log("seat_reset", { orderId, reason: reason || "device_change" });
    return { ok: true, license: this.publicView(lic), resetsUsed: recent.length + 1 };
  }
  snapshot() {
    return { licenses: [...this.licenses.values()], audit: [...this.audit], trialBindings: [...this.trialBindings] };
  }
  restore(data = {}) {
    this.licenses.clear(); this.byOrder.clear(); this.audit = Array.isArray(data.audit) ? data.audit : [];
    this.trialBindings = new Set(data.trialBindings || []);
    for (const lic of data.licenses || []) {
      this.licenses.set(lic.codeHash, lic);
      if (lic.orderId) this.byOrder.set(lic.orderId, lic);
    }
    return this;
  }
}

class SalesLicenseAgent {
  constructor(system) { this.name = "SalesLicense"; this.system = system; }
  deliverAfterPayment(order = {}) {
    return this.system.issue({ orderId: order.id, customerRef: order.customerRef,
      plan: order.plan || "full", paymentAmountUsd: order.paymentAmountUsd,
      paymentConfirmed: order.paymentStatus === "paid" });
  }
}
class SupportLicenseAgent {
  constructor(system) { this.name = "SupportLicense"; this.system = system; }
  resetSeat(req) { return this.system.resetSeat(req); }
  auditTrail() { return [...this.system.audit]; }
}
function createLicenseSystem(opts) {
  const system = new LicenseSystem(opts);
  return { system, agents: { sales: new SalesLicenseAgent(system), support: new SupportLicenseAgent(system) } };
}
module.exports = { createLicenseSystem, LicenseSystem, SalesLicenseAgent, SupportLicenseAgent, generateCode, PLANS, TRIAL_CREDIT_USD };
