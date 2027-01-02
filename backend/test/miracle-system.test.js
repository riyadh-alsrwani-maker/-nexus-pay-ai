"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createMiracleSystem } = require("../services/miracleSystem");

test("pyramid: head, management, nine departments, arms; dry-run", () => {
  const s = createMiracleSystem({});
  const org = s.orgChart();
  assert.ok(org.head.includes("CEO"));
  assert.strictEqual(org.departments.length, 9);
  assert.strictEqual(org.arms.length, 5);
  assert.strictEqual(s.liveTradingEnabled, false);
  assert.strictEqual(s.paymentsEnabled, false);
  assert.strictEqual(s.publishingEnabled, false);
});
test("accounting calculator: income, expense, cash flow, budget alert", () => {
  const s = createMiracleSystem({});
  const a = s.departments.accounting;
  a.record("income", 100, "sales"); a.record("expense", 40, "tools");
  a.setBudget("tools", 30);
  const r = a.report();
  assert.strictEqual(r.cashFlow, 60);
  assert.strictEqual(r.budgetAlerts.length, 1);
  assert.strictEqual(a.record("income", -5, "x").ok, false);
});
test("monitoring alerts and project report", () => {
  const s = createMiracleSystem({});
  s.departments.monitoring.observe("bot", "drawdownPct", 12, 10);
  assert.strictEqual(s.departments.monitoring.health().status, "attention");
  const t = s.projects.addTask("مراجعة", "monitoring");
  s.projects.completeTask(t.id);
  assert.strictEqual(s.projects.report().done, 1);
});
test("arms require permission and owner approval; risk gate", () => {
  const s = createMiracleSystem({});
  assert.strictEqual(s.arms.contentArm.execute("publish", {}, true).ok, false);
  assert.strictEqual(s.arms.contentArm.execute("draft", {}, false).ok, false);
  assert.strictEqual(s.arms.contentArm.execute("draft", {}, true).ok, true);
  assert.strictEqual(s.departments.risk.check({ kind: "payment" }).allowed, false);
  assert.strictEqual(s.departments.risk.check({ kind: "payment", ownerApproved: true }).allowed, true);
});
test("daily report aggregates departments", () => {
  const s = createMiracleSystem({});
  s.departments.accounting.record("income", 10, "sales");
  const r = s.dailyReport();
  assert.strictEqual(r.accounting.cashFlow, 10);
  assert.ok(r.goals.length >= 3);
});
