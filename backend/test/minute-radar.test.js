"use strict";
const test = require("node:test"); const assert = require("node:assert");
const { createMinuteRadar } = require("../services/miracleCommerce/minuteRadar");
const item = { sku:"ORG-1", name:"منظمات مطبخ", category:"home", priceSar:119, costSar:42,
  demand:5, shippingEase:4, risk:1, sourceType:"official_api" };
test("strong opportunity alerts and drafts, owner gated", () => {
  const r = createMinuteRadar();
  const out = r.cycle({ items:[item], offers:[{sku:"ORG-1",supplier:"S",costSar:40,verified:true,sourceType:"official_api"}] });
  assert.equal(out.ok, true); assert.equal(out.strong, 1);
  assert.equal(r.board().alerts.length, 1);
  assert.equal(r.publishingEnabled, false); assert.equal(r.purchasingEnabled, false);
});
test("dedupe same item next minute", () => {
  const r = createMinuteRadar();
  r.cycle({ items:[item] }); const out = r.cycle({ items:[item] });
  assert.equal(out.fresh, 0);
});
test("unofficial source and blocked product rejected", () => {
  const r = createMinuteRadar();
  const out = r.cycle({ items:[{...item, sku:"X", sourceType:"scrape"},
    {...item, sku:"Y", name:"منتج مقلد"}] });
  assert.equal(out.scanned, 1);
  assert.equal(r.report().blocked, 1);
});
test("rate limit protects sources", () => {
  const r = createMinuteRadar({ maxPerMinute:1 });
  assert.equal(r.cycle({}).ok, true);
  assert.equal(r.cycle({}).reason, "rate_limited");
});
