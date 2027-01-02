"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createMiracleCommerce } = require("../services/miracleCommerce");
const { createMiracleSystem } = require("../services/miracleSystem");

test("catalog: original digital products in SAR, no profit promises", () => {
  const c = createMiracleCommerce({});
  const products = c.catalog();
  assert.ok(products.length >= 5);
  for (const p of products) { assert.strictEqual(p.currency, "SAR"); assert.ok(p.priceSar > 0); assert.strictEqual(p.profitPromise, false); }
});
test("platforms salla/zid/shopify: dry-run, owner approval gate", () => {
  const c = createMiracleCommerce({});
  for (const platform of ["salla", "zid", "shopify"]) {
    assert.strictEqual(c.prepareListing(platform, "MIR-CONTENT-001").ok, false);
    const r = c.prepareListing(platform, "MIR-CONTENT-001", { ownerApproved: true });
    assert.strictEqual(r.ok, true); assert.strictEqual(r.dryRun, true);
    assert.strictEqual(r.payload.status, "draft");
  }
  assert.strictEqual(c.publishingEnabled, false);
});
test("orders link to accounting report", () => {
  const s = createMiracleSystem({});
  const c = createMiracleCommerce({ accounting: s.departments.accounting });
  const r = c.recordOrder({ sku: "MIR-SUB-001", platform: "salla", quantity: 2 });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.order.totalSar, 198);
  const report = c.report();
  assert.strictEqual(report.revenueSar, 198);
  assert.strictEqual(report.accounting.income, 198);
});
test("automation: routine jobs run by agents, sensitive escalate to owner", async () => {
  const s = createMiracleSystem({});
  const a = s.automation;
  a.registerHandler("daily_report", async () => ({ done: true }));
  const j1 = a.schedule({ id: "report", kind: "daily_report", intervalMinutes: 1 }).job;
  j1.nextRunAt = new Date(0).toISOString();
  const j2 = a.schedule({ id: "pay", kind: "payment", intervalMinutes: 1 }).job;
  j2.nextRunAt = new Date(0).toISOString();
  const out = await a.runDue(new Date());
  assert.strictEqual(out.due, 2);
  assert.strictEqual(a.report().completed, 1);
  assert.strictEqual(a.report().escalations, 1);
});
test("automation: bounded retries then alert", async () => {
  const s = createMiracleSystem({});
  const a = s.automation; let calls = 0;
  a.registerHandler("flaky", async () => { calls += 1; throw new Error("boom"); });
  const j = a.schedule({ id: "flaky", kind: "flaky" }).job;
  const r = await a.runJob(j);
  assert.strictEqual(r.ok, false); assert.strictEqual(calls, 3);
  assert.ok(a.alerts.some((x) => x.level === "error"));
});
