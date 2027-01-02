"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createLicenseSystem } = require("../services/licensing/licenseSystem");

const make = () => createLicenseSystem({ pepper: "test-pepper", signingKey: "test-signing" });
const issue = (a, orderId = "ORD-1") =>
  a.agents.sales.deliverAfterPayment({ id: orderId, customerRef: "cust-1", paymentStatus: "paid" });

test("no code before payment; unique code after payment, hash only stored", () => {
  const a = make();
  assert.strictEqual(a.agents.sales.deliverAfterPayment({ id: "O0", customerRef: "c", paymentStatus: "pending" }).ok, false);
  const r1 = issue(a); const r2 = issue(a, "ORD-2");
  assert.ok(r1.codeOnce.startsWith("NGAI-"));
  assert.notStrictEqual(r1.codeOnce, r2.codeOnce);
  assert.strictEqual(r1.license.codeHash, undefined);
  assert.strictEqual(issue(a).duplicate, true); // same order: no second code
});

test("first activation binds one MT5 account + one device; reuse elsewhere rejected", () => {
  const a = make(); const { codeOnce } = issue(a);
  assert.strictEqual(a.system.activate({ code: codeOnce, mt5Account: "55816190", deviceFingerprint: "pc-A" }).ok, true);
  assert.strictEqual(a.system.activate({ code: codeOnce, mt5Account: "999999", deviceFingerprint: "pc-A" }).reason,
    "code_bound_to_another_mt5_account");
  assert.strictEqual(a.system.activate({ code: codeOnce, mt5Account: "55816190", deviceFingerprint: "pc-B" }).reason,
    "code_bound_to_another_device");
  assert.strictEqual(a.system.validate({ code: codeOnce, mt5Account: "55816190", deviceFingerprint: "pc-A" }).ok, true);
  assert.strictEqual(a.system.validate({ code: "NGAI-XXXXX-XXXXX-XXXXX-XXXXX", mt5Account: "1", deviceFingerprint: "x" }).ok, false);
});

test("expired and revoked licenses are rejected; renewal needs payment", () => {
  let now = new Date("2027-01-02T00:00:00Z");
  const a = createLicenseSystem({ pepper: "p", signingKey: "s", now: () => now });
  const { codeOnce } = issue(a);
  a.system.activate({ code: codeOnce, mt5Account: "1", deviceFingerprint: "d" });
  now = new Date("2028-03-01T00:00:00Z");
  assert.strictEqual(a.system.validate({ code: codeOnce, mt5Account: "1", deviceFingerprint: "d" }).reason, "license_expired");
  assert.strictEqual(a.system.renew({ orderId: "ORD-1", paymentConfirmed: false }).ok, false);
  assert.strictEqual(a.system.renew({ orderId: "ORD-1", paymentConfirmed: true }).ok, true);
  assert.strictEqual(a.system.validate({ code: codeOnce, mt5Account: "1", deviceFingerprint: "d" }).ok, true);
  a.system.revoke({ orderId: "ORD-1", reason: "refund" });
  assert.strictEqual(a.system.validate({ code: codeOnce, mt5Account: "1", deviceFingerprint: "d" }).reason, "license_revoked");
});

test("authorized transfer: support-approved seat reset with limit and audit", () => {
  const a = make(); const { codeOnce } = issue(a);
  a.system.activate({ code: codeOnce, mt5Account: "111", deviceFingerprint: "old-pc" });
  assert.strictEqual(a.agents.support.resetSeat({ orderId: "ORD-1", supportApproved: false }).ok, false);
  assert.strictEqual(a.agents.support.resetSeat({ orderId: "ORD-1", supportApproved: true, reason: "new_pc" }).ok, true);
  assert.strictEqual(a.system.activate({ code: codeOnce, mt5Account: "222", deviceFingerprint: "new-pc" }).ok, true);
  a.agents.support.resetSeat({ orderId: "ORD-1", supportApproved: true });
  assert.strictEqual(a.agents.support.resetSeat({ orderId: "ORD-1", supportApproved: true }).reason,
    "reset_limit_reached_owner_review");
  assert.ok(a.agents.support.auditTrail().some((e) => e.event === "seat_reset"));
});

test("signed offline token verifies and expires after grace", () => {
  let now = new Date("2027-01-02T00:00:00Z");
  const a = createLicenseSystem({ pepper: "p", signingKey: "s", offlineGraceHours: 72, now: () => now });
  const { codeOnce } = issue(a);
  const act = a.system.activate({ code: codeOnce, mt5Account: "1", deviceFingerprint: "d" });
  assert.strictEqual(a.system.verifyToken(act.token).ok, true);
  assert.strictEqual(a.system.verifyToken(act.token + "x").ok, false);
  now = new Date("2027-01-06T00:00:00Z");
  assert.strictEqual(a.system.verifyToken(act.token).reason, "offline_grace_expired_revalidate_online");
});

test("trial $20/24h from first activation with countdown; expiry stops new trades only", () => {
  let now = new Date("2027-01-02T00:00:00Z");
  const a = createLicenseSystem({ pepper: "p", signingKey: "s", now: () => now });
  const t = a.agents.sales.deliverAfterPayment({ id: "T1", customerRef: "c", paymentStatus: "paid", plan: "trial", paymentAmountUsd: 20 });
  assert.strictEqual(t.license.priceUsd, 20);
  assert.strictEqual(t.license.expiresAt, null); // clock not started at purchase
  now = new Date("2027-01-03T00:00:00Z"); // activate a day later
  const act = a.system.activate({ code: t.codeOnce, mt5Account: "111", deviceFingerprint: "pc1" });
  assert.strictEqual(act.countdown.display, "24:00:00");
  now = new Date("2027-01-03T12:00:00Z");
  const v = a.system.validate({ code: t.codeOnce, mt5Account: "111", deviceFingerprint: "pc1" });
  assert.strictEqual(v.countdown.display, "12:00:00");
  assert.strictEqual(v.countdown.allowNewTrades, true);
  now = new Date("2027-01-04T00:00:01Z");
  const expired = a.system.validate({ code: t.codeOnce, mt5Account: "111", deviceFingerprint: "pc1" });
  assert.strictEqual(expired.reason, "trial_expired");
  assert.strictEqual(expired.countdown.allowNewTrades, false);
  assert.strictEqual(expired.countdown.closeOpenPositions, false); // open trades not auto-closed
});

test("no second trial same account/device without owner approval; subscription $500/3mo upgrade credit $20", () => {
  const a = make();
  const t1 = a.agents.sales.deliverAfterPayment({ id: "T1", customerRef: "c", paymentStatus: "paid", plan: "trial", paymentAmountUsd: 20 });
  a.system.activate({ code: t1.codeOnce, mt5Account: "111", deviceFingerprint: "pc1" });
  const t2 = a.agents.sales.deliverAfterPayment({ id: "T2", customerRef: "c2", paymentStatus: "paid", plan: "trial", paymentAmountUsd: 20 });
  assert.match(a.system.activate({ code: t2.codeOnce, mt5Account: "111", deviceFingerprint: "other" }).reason, /trial_already_used/);
  assert.match(a.system.activate({ code: t2.codeOnce, mt5Account: "222", deviceFingerprint: "pc1" }).reason, /trial_already_used/);
  const up = a.system.upgradeFromTrial({ trialOrderId: "T1", orderId: "F1", paymentConfirmed: true, paymentAmountUsd: 480 });
  assert.strictEqual(up.ok, true); assert.strictEqual(up.dueUsd, 480); assert.strictEqual(up.license.priceUsd, 500);
  const days = (new Date(up.license.expiresAt) - Date.now()) / 864e5;
  assert.ok(days > 85 && days < 95, `3 months ~91d got ${days}`);
  assert.strictEqual(a.system.upgradeFromTrial({ trialOrderId: "T1", orderId: "F2", paymentConfirmed: false }).ok, false);
});
