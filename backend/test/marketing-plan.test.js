"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { plan } = require("../services/miracleCommerce/marketingPlan");

test("marketing plan: all product types, dry-run gates", () => {
  const p = plan();
  assert.strictEqual(p.dryRun, true);
  assert.strictEqual(p.publishingEnabled, false);
  assert.strictEqual(p.adsEnabled, false);
  const types = new Set(p.products.map((x) => x.type));
  for (const t of ["digital_templates", "trading_bot", "dropshipping", "subscription", "content_series", "agent_service", "affiliate"]) assert.ok(types.has(t), t);
  const bot = p.products.find((x) => x.sku === "NGAI-PRO-500");
  assert.strictEqual(bot.priceUsd, 500);
  assert.ok(bot.riskWarning.includes("مخاطر"));
});
test("marketing plan: agents, four languages, channels, stop rules", () => {
  const p = plan();
  assert.ok(p.agents.length >= 16);
  assert.deepStrictEqual(p.languages, ["ar", "en", "es", "zh"]);
  assert.deepStrictEqual(p.channels, ["tiktok", "instagram", "youtube", "x"]);
  for (const prod of p.products) {
    assert.strictEqual(prod.profitPromise, false);
    assert.strictEqual(prod.content.length, 4);
    assert.ok(prod.ads.stopRules.length >= 3);
    assert.ok(prod.measurement.includes("conversion"));
  }
  assert.strictEqual(p.timeline.length, 3);
  assert.ok(p.daily.length >= 5);
  assert.ok(p.ownerEscalations.includes("أول نشر"));
});
