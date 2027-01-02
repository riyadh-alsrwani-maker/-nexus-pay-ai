"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createDropshipping200, PRODUCTS200, FEATURED_FIRST } =
  require("../services/miracleCommerce/dropshipping200");

test("bot first, then 200 draft products across expanded categories", () => {
  const d = createDropshipping200();
  assert.strictEqual(PRODUCTS200.length, 200);
  assert.strictEqual(d.storefrontOrder()[0].sku, "NEXUSGRIDAI-PRO");
  assert.strictEqual(d.storefrontOrder().length, 201);
  assert.strictEqual(FEATURED_FIRST.priceUsd, 500);
  assert.strictEqual(FEATURED_FIRST.trialUsd, 20);
  assert.ok(d.categories.length >= 20, d.categories.join(","));
  assert.ok(PRODUCTS200.every((p) => p.status.startsWith("draft")));
  assert.strictEqual(d.publishingEnabled, false);
  assert.strictEqual(d.purchasingEnabled, false);
  const v = d.validate();
  assert.strictEqual(v.ok, true, JSON.stringify(v.problems.slice(0, 10)));
});

test("AI name/image/price, share 10-15%, all gates on 200", () => {
  for (const p of PRODUCTS200) {
    assert.ok(p.aiName && p.aiPrice && p.image.aiGeneratedOriginalOnly, p.sku);
    assert.ok(p.ourPct >= 10 && p.ourPct <= 15, p.sku);
    assert.ok(p.priceSar > p.landedCostHypothesisSar, p.sku);
    for (const g of ["verified_supplier","sample_passed","landed_cost_confirmed",
      "compliance_passed","original_images","owner_approval_before_publish_or_purchase"])
      assert.ok(p.gates.includes(g), `${p.sku}:${g}`);
    assert.strictEqual(p.supplier.status, "unverified", p.sku);
    assert.strictEqual(p.languages.length, 12, p.sku);
  }
  const skus = new Set(PRODUCTS200.map((p) => p.sku));
  assert.strictEqual(skus.size, 200);
});

test("scout strategies every minute, ranked opportunities, 12-language content", () => {
  const d = createDropshipping200();
  assert.ok(d.scoutStrategies.length >= 10);
  assert.ok(d.scoutStrategies.some((s) => s.cadence === "every_minute"));
  const cycle = d.minuteScoutCycle();
  assert.strictEqual(cycle.intervalMs, 60000);
  assert.strictEqual(cycle.evaluated, 200);
  assert.ok(cycle.sourcePolicy.includes("official_api"));
  const top = d.topOpportunities(20);
  assert.strictEqual(top.length, 20);
  assert.ok(top[0].score >= top[19].score);
  assert.strictEqual(d.contentPlan("NEXUSGRIDAI-PRO").languages.length, 12);
  assert.strictEqual(d.contentPlan(PRODUCTS200[0].sku).ok, true);
  assert.strictEqual(d.contentPlan("NOPE").ok, false);
});

test("hourly marketing within platform caps, bot first, no spam", () => {
  const d = createDropshipping200();
  const s = d.hourlyMarketingSchedule({ date: "2027-01-03" });
  assert.strictEqual(s.slots.length, 15); // 09:00-23:00 Riyadh
  assert.strictEqual(s.slots[0].featuredBot, true);
  assert.strictEqual(s.slots[0].productSku, "NEXUSGRIDAI-PRO");
  const perChannel = {};
  for (const slot of s.slots) {
    assert.ok(slot.rules.includes("no_spam"));
    assert.ok(slot.rules.includes("paid_ads_owner_budget_only"));
    if (slot.action.startsWith("publish"))
      perChannel[slot.channel] = (perChannel[slot.channel] || 0) + 1;
  }
  for (const [ch, n] of Object.entries(perChannel))
    assert.ok(n <= s.capsPerDay[ch], `${ch}:${n}`);
  assert.ok(s.publishableSlots < s.slots.length); // caps force drafts, no spam
  const langs = new Set(s.slots.map((x) => x.language));
  assert.ok(langs.size >= 10);
});
