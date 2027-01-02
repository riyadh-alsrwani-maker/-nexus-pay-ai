"use strict";
// NexusGridAI Pro licensing: one unique code per customer/order, bound to
// ONE MT5 account + ONE device. Only the hash is stored. The raw code is
// shown once after payment. Reuse on another account/device is rejected.
// Secrets (pepper / signing key) come from the environment, never code.
const crypto = require("node:crypto");

const hashCode = (code, pepper = "") =>
  crypto.createHash("sha256").update(`${pepper}:${String(code).trim().toUpperCase()}`).digest("hex");
const fingerprintHash = (v) => crypto.createHash("sha256").update(String(v || "")).digest("hex");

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
  }
  log(event, data = {}) { this.audit.push({ at: this.now().toISOString(), event, ...data }); }
  // Sales agent: issue ONLY after confirmed payment. Idempotent per order.
  issue({ orderId, customerRef, sku = "nexusgridai-pro", paymentConfirmed, months = 12 } = {}) {
    if (!orderId || !customerRef) return { ok: false, reason: "order_and_customer_required" };
    if (paymentConfirmed !== true) return { ok: false, reason: "payment_not_confirmed_no_issue" };
    if (this.byOrder.has(orderId)) return { ok: true, duplicate: true, license: this.publicView(this.byOrder.get(orderId)) };
    const code = generateCode();
    const lic = { id: crypto.randomUUID(), orderId, customerRef, sku, codeHash: hashCode(code, this.pepper),
      status: "issued", mt5Account: null, deviceHash: null, seats: 1, resets: [],
      issuedAt: this.now().toISOString(),
      expiresAt: new Date(this.now().getTime() + months * 30.44 * 864e5).toISOString() };
    this.licenses.set(lic.codeHash, lic); this.byOrder.set(orderId, lic);
    this.log("issued", { orderId, sku });
    return { ok: true, codeOnce: code, license: this.publicView(lic) };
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
      lic.mt5Account = String(mt5Account); lic.deviceHash = dev; lic.status = "active";
      lic.activatedAt = this.now().toISOString();
      this.log("activated_bound", { orderId: lic.orderId, mt5Account: lic.mt5Account });
      return { ok: true, bound: true, license: this.publicView(lic), token: this.signToken(lic) };
    }
    if (lic.mt5Account !== String(mt5Account)) { this.log("reuse_rejected_account", { orderId: lic.orderId }); return { ok: false, reason: "code_bound_to_another_mt5_account" }; }
    if (lic.deviceHash !== dev) { this.log("reuse_rejected_device", { orderId: lic.orderId }); return { ok: false, reason: "code_bound_to_another_device" }; }
    return { ok: true, bound: true, license: this.publicView(lic), token: this.signToken(lic) };
  }
  checkStatus(lic) {
    if (lic.status === "revoked") return { ok: false, reason: "license_revoked" };
    if (new Date(lic.expiresAt) < this.now()) { lic.status = "expired"; return { ok: false, reason: "license_expired" }; }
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
    return { ok: true, expiresAt: lic.expiresAt, token: this.signToken(lic),
      offlineGraceHours: this.offlineGraceHours };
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
  renew({ orderId, months = 12, paymentConfirmed } = {}) {
    const lic = this.byOrder.get(orderId);
    if (!lic) return { ok: false, reason: "license_not_found" };
    if (paymentConfirmed !== true) return { ok: false, reason: "payment_not_confirmed_no_renew" };
    if (lic.status === "revoked") return { ok: false, reason: "license_revoked" };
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
    return { licenses: [...this.licenses.values()], audit: [...this.audit] };
  }
  restore(data = {}) {
    this.licenses.clear(); this.byOrder.clear(); this.audit = Array.isArray(data.audit) ? data.audit : [];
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
module.exports = { createLicenseSystem, LicenseSystem, SalesLicenseAgent, SupportLicenseAgent, generateCode };
