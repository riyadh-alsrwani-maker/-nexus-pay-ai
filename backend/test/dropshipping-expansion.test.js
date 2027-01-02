"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createDropshippingExpansion, PRODUCTS, CATEGORIES } =
  require("../services/miracleCommerce/dropshippingExpansion");

test("40 draft candidates across 8 categories, 5 each", () => {
  const d = createDropshippingExpansion();
  assert.strictEqual(PRODUCTS.length, 40);
  assert.strictEqual(Object.keys(CATEGORIES).length, 8);
  for (const c of Object.keys(CATEGORIES)) assert.strictEqual(d.byCategory(c).length, 5, c);
  assert.ok(PRODUCTS.every((p) => p.status.startsWith("draft")));
  assert.strictEqual(d.publishingEnabled, false);
  assert.strictEqual(d.purchasingEnabled, false);
});

test("AI name/image/price with our share always 10-15%", () => {
  const d = createDropshippingExpansion();
  assert.strictEqual(d.validate().ok, true, JSON.stringify(d.validate().problems));
  for (const p of PRODUCTS) {
    assert.ok(p.aiName && p.aiPrice && p.image.aiGeneratedOriginalOnly, p.sku);
    assert.ok(p.image.prompt.includes("no brand logos"), p.sku);
    assert.ok(p.ourPct >= 10 && p.ourPct <= 15, p.sku);
    assert.ok(p.priceSar > p.landedCostHypothesisSar, p.sku);
  }
});

test("supplier, sample, shipping, customs, returns, compliance gates on every product", () => {
  for (const p of PRODUCTS) {
    for (const g of ["verified_supplier", "sample_passed", "landed_cost_confirmed",
      "compliance_passed", "original_images", "owner_approval_before_publish_or_purchase"])
      assert.ok(p.gates.includes(g), `${p.sku}:${g}`);
    assert.strictEqual(p.supplier.status, "unverified", p.sku);
    assert.ok(p.shipping.required.length && p.customs.required.length && p.returns.required.length, p.sku);
    assert.ok(p.compliance.length > 5, p.sku);
    assert.strictEqual(p.profitPromise, false, p.sku);
  }
});

test("12 languages, market phases, pages, content and minute radar drafts", () => {
  const d = createDropshippingExpansion();
  assert.strictEqual(d.languages.length, 12);
  assert.strictEqual(d.marketsPhases.length, 3);
  const page = d.draftPage("DROP-HOME-001");
  assert.strictEqual(page.ok, true);
  assert.strictEqual(page.languages.length, 12);
  assert.ok(page.descriptionAr.includes("عينة"));
  const content = d.contentPlan("DROP-PET-001");
  assert.deepStrictEqual(content.channels, ["tiktok", "instagram", "youtube", "x"]);
  assert.strictEqual(content.languages.length, 12);
  const cycle = d.minuteRadarCycle();
  assert.strictEqual(cycle.intervalMs, 60000);
  assert.strictEqual(cycle.evaluated, 40);
  assert.ok(d.ranked()[0].score >= d.ranked()[39].score);
  assert.strictEqual(d.draftPage("NOPE").ok, false);
});
