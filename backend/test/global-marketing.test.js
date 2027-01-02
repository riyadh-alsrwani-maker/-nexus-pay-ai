"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createGlobalMarketing, AGENTS, CHANNELS } = require("../services/miracleMarketing/globalMarketing");

test("global summary: 12 languages, legal markets, 7 channels, 9 agents", () => {
  const s = createGlobalMarketing().summary();
  assert.strictEqual(s.languages, 12);
  assert.ok(s.markets >= 25);
  assert.deepStrictEqual(s.channels, ["tiktok","instagram","youtube","x","search","email","partnerships"]);
  assert.strictEqual(AGENTS.length, 9);
  assert.strictEqual(s.publishingEnabled, false);
  assert.strictEqual(s.adsEnabled, false);
  assert.ok(s.rules.includes("no_spam") && s.rules.includes("opt_in_email_only"));
});

test("per product/market plan has message, currency price, page, content, ad stop rules, KPIs", () => {
  const gm = createGlobalMarketing();
  const p = gm.plan({ sku:"NGAI-PRO", market:"GB" });
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.language, "en");
  assert.strictEqual(p.price.currency, "GBP");
  assert.ok(p.price.amount > 300 && p.price.amount < 500);
  assert.ok(p.riskWarning);
  assert.strictEqual(p.content.length, CHANNELS.length);
  assert.ok(p.adDraft.stopRules.length >= 4);
  assert.ok(p.measurement.kpis.includes("margin_after_costs"));
  assert.strictEqual(p.publishingEnabled, false);
  const ar = gm.plan({ sku:"MIR-CONTENT-001", market:"SA" });
  assert.strictEqual(ar.price.amount, 149);
  assert.strictEqual(ar.riskWarning, null);
});

test("excluded markets never appear; calendar is daily draft with agents", () => {
  const gm = createGlobalMarketing();
  assert.ok(!gm.markets().some(m=>["KP","IR","SY","CU"].includes(m.market)));
  const cal = gm.calendar(14);
  assert.strictEqual(cal.length, 14);
  assert.ok(cal.every(d=>d.slots.length===6 && d.timezone==="Asia/Riyadh"));
});
