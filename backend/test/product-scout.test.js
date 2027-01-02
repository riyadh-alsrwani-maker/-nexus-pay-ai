"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createProductScout } = require("../services/miracleCommerce/productScout");

test("candidates: draft, SAR, evidence labelled, no profit promises", () => {
  const s = createProductScout();
  const items = s.candidates();
  assert.ok(items.length >= 6);
  for (const p of items) {
    assert.strictEqual(p.status, "draft");
    assert.strictEqual(p.currency, "SAR");
    assert.strictEqual(p.profitPromise, false);
    assert.ok(p.evidence);
  }
});
test("ranking: shortlist excludes high-approval fragrance", () => {
  const s = createProductScout();
  const shortlist = s.testShortlist(8);
  assert.ok(shortlist.length >= 3);
  assert.ok(!shortlist.some((r) => r.sku === "SCOUT-GIFT-001"));
  const gift = s.ranked().find((r) => r.sku === "SCOUT-GIFT-001");
  assert.strictEqual(gift.verdict, "hold_for_approvals");
});
test("zid and salla first: dry-run drafts need owner approval", () => {
  const s = createProductScout();
  for (const platform of ["zid", "salla", "shopify"]) {
    assert.strictEqual(s.preparePlatformDraft(platform, "SCOUT-DIGI-001").ok, false);
    const r = s.preparePlatformDraft(platform, "SCOUT-DIGI-001", { ownerApproved: true });
    assert.strictEqual(r.ok, true); assert.strictEqual(r.dryRun, true);
    assert.strictEqual(r.payload.status, "draft");
  }
  assert.strictEqual(s.publishingEnabled, false);
  assert.strictEqual(s.inventoryPurchaseEnabled, false);
  const blocked = s.preparePlatformDraft("zid", "SCOUT-GIFT-001", { ownerApproved: true });
  assert.strictEqual(blocked.ok, false); assert.strictEqual(blocked.reason, "hold_for_approvals");
});
test("listing, pricing and marketing drafts are honest", () => {
  const s = createProductScout();
  const page = s.draftListing("SCOUT-HOME-002");
  assert.strictEqual(page.ok, true); assert.strictEqual(page.status, "draft");
  assert.ok(!page.description.includes("ربح مضمون"));
  const price = s.pricing("SCOUT-DIGI-001");
  assert.ok("contributionHypothesisSar" in price);
  const plan = s.marketingPlan("SCOUT-DIGI-001");
  assert.strictEqual(plan.status, "draft_requires_owner_approval");
  assert.ok(plan.forbidden.length >= 3);
});
test("performance: scale only with data, pause with spend and no orders", () => {
  const s = createProductScout();
  assert.strictEqual(s.decide("SCOUT-DIGI-001").decision, "collect_data");
  s.recordResult("SCOUT-DIGI-001", { orders: 0, adSpendSar: 200, revenueSar: 0 });
  assert.strictEqual(s.decide("SCOUT-DIGI-001").decision, "pause_and_review");
  s.recordResult("SCOUT-HOME-002", { orders: 25, adSpendSar: 500, revenueSar: 1500, refunds: 1 });
  assert.strictEqual(s.decide("SCOUT-HOME-002").decision, "propose_scale_owner_approval");
});
