"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createInternationalExpansion } = require("../services/miracleCommerce/international");
const { LiveSalesCenter } = require("../services/miracleCommerce/liveSales");

test("markets: gulf, europe, north america with currencies and compliance", () => {
  const i = createInternationalExpansion();
  const ids = i.markets().map((m) => m.id);
  for (const id of ["SA", "AE", "GB", "DE", "FR", "NL", "ES", "IT", "US", "CA"]) assert.ok(ids.includes(id), id);
  const de = i.markets().find((m) => m.id === "DE");
  assert.strictEqual(de.currency, "EUR");
  assert.ok(de.privacy.includes("GDPR"));
  assert.strictEqual(i.publishingEnabled, false);
  assert.strictEqual(i.adsEnabled, false);
});

test("blocked destinations and products are refused", () => {
  const i = createInternationalExpansion();
  assert.strictEqual(i.check("KP", { name: "منتج" }).ok, false);
  assert.strictEqual(i.check("DE", { name: "replica watch" }).ok, false);
  assert.strictEqual(i.check("XX", { name: "منتج" }).ok, false);
});

test("localization: local currency hypothesis and native review gate", () => {
  const i = createInternationalExpansion();
  const gb = i.localize("SCOUT-DIGI-001", "GB");
  assert.strictEqual(gb.ok, true); assert.strictEqual(gb.currency, "GBP");
  assert.ok(gb.priceLocalHypothesis > 0);
  assert.strictEqual(gb.status, "draft_requires_native_review");
});

test("global scout ranks per market and holds approvals", () => {
  const i = createInternationalExpansion();
  const de = i.rankMarket("DE");
  assert.ok(de.length >= 6);
  assert.strictEqual(de.find((r) => r.sku === "SCOUT-GIFT-001").verdict, "hold_compliance");
  const plan = i.marketingPlan("FR");
  assert.strictEqual(plan.status, "draft_requires_owner_approval");
  assert.ok(plan.forbidden.length >= 4);
});

test("live sales aggregates countries and currencies", () => {
  const c = new LiveSalesCenter();
  c.seedDemo();
  const snap = c.snapshot();
  assert.strictEqual(snap.mode, "DEMO");
  assert.ok(snap.byCountry.GB > 0 || snap.byCountry.DE > 0 || snap.byCountry.FR > 0);
  assert.ok("SAR" in snap.byCurrency);
});
