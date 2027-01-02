"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createMiracleGlobalMarketing } = require("../services/miracleGlobalMarketing");

test("structure: 5 departments, specialized agents, all world regions phased", () => {
  const p = createMiracleGlobalMarketing();
  const st = p.status();
  assert.strictEqual(st.mode, "dry_run");
  assert.strictEqual(st.incomePromise, false);
  assert.deepStrictEqual(Object.keys(st.departments).sort(),
    ["accounting", "it", "management", "marketing", "support"]);
  assert.ok(st.totalAgents >= 30);
  assert.deepStrictEqual(st.regions.map(r => r.region),
    ["gulf", "europe", "americas", "asia", "oceania"]);
  for (const r of st.regions) { assert.ok(r.languages.length); assert.ok(r.currencies.length); assert.ok(r.privacy); }
});

test("management: goals/projects/tasks, owner escalation only for sensitive kinds", () => {
  const p = createMiracleGlobalMarketing();
  assert.ok(p.management.addGoal("هدف", "europe").id);
  assert.ok(p.management.addProject("إطلاق ألمانيا", "europe", 1000).id);
  assert.strictEqual(p.management.addTask("بحث", "marketing").assignee, "MarketResearchAgent");
  assert.strictEqual(p.management.requestApproval("real_ads", "حملة").status, "pending_owner");
  assert.strictEqual(p.management.requestApproval("draft_content", "منشور").status, "auto_approved_routine");
  const report = p.management.dailyReport();
  assert.ok(report.pendingOwnerApprovals >= 1); assert.ok(report.projects >= 5);
});

test("marketing: research, draft gates, claims blocked, opt-in email, disclosure, measurement", () => {
  const p = createMiracleGlobalMarketing();
  assert.strictEqual(p.marketing.marketResearch("europe").ok, true);
  assert.strictEqual(p.marketing.marketResearch("mars").ok, false);
  const draft = p.marketing.campaignDraft({ region: "gulf", product: "قوالب محتوى", headline: "قوالب عربية جاهزة", channel: "salla" });
  assert.strictEqual(draft.ok, true); assert.strictEqual(draft.campaign.status, "draft");
  assert.strictEqual(p.marketing.campaignDraft({ region: "gulf", product: "x", headline: "ربح مضمون" }).ok, false);
  assert.strictEqual(p.marketing.campaignDraft({ region: "gulf", product: "x", headline: "ok", channel: "line" }).ok, false);
  const email = p.marketing.emailDraft({ subscribers: [{ optedIn: true }, { optedIn: false }], subject: "جديدنا" });
  assert.strictEqual(email.recipients, 1); assert.strictEqual(email.excludedNotOptedIn, 1);
  assert.strictEqual(p.marketing.partnershipDraft({ partner: "شريك", commissionRate: 0.1 }).disclosureRequired, true);
  assert.strictEqual(p.marketing.measure("C1", { spend: 100, orders: 0, revenue: 0 }).verdict, "stop_spend_no_orders");
  assert.strictEqual(p.marketing.measure("C1", { spend: 100, orders: 5, revenue: 300 }).verdict, "insufficient_data_do_not_scale");
  assert.strictEqual(p.marketing.improvementProposal({ spend: 10, orders: 40, revenue: 500 }).appliesAutomatically, false);
  assert.ok(p.marketing.contentPlan("asia", "منتج").items.length >= 3);
  assert.ok(p.marketing.seoPlan("europe", ["templates"]).hreflang.includes("de"));
});

test("IT + accounting + support + routine automation cycle", () => {
  const p = createMiracleGlobalMarketing();
  assert.strictEqual(p.it.health({ api: "up" }).ok, true);
  assert.strictEqual(p.it.health({ api: "down" }).alert, "notify_owner_and_open_incident");
  assert.strictEqual(p.it.backupPlan().encrypted, true);
  assert.ok(p.it.securityChecklist().includes("no_secrets_in_git"));
  assert.strictEqual(p.it.openIncident("عطل", "critical").escalateToOwner, true);
  assert.strictEqual(p.it.qualityGate({ passed: 10, failed: 0 }).ok, true);
  assert.strictEqual(p.it.integrationDraft("shopify").dryRunFirst, true);
  const budget = p.accounting.campaignBudget("europe", 1000, "EUR");
  assert.strictEqual(p.accounting.spendAgainstBudget(budget.id, 850).alert, "budget_alert_notify_owner");
  const inv = p.accounting.invoice({ customer: "Kunde", country: "DE", items: [{ qty: 1, unitPrice: 100 }] });
  assert.strictEqual(inv.invoice.tax, 19); assert.strictEqual(inv.invoice.total, 119);
  p.accounting.record("revenue", 500); p.accounting.record("expense", 200);
  assert.strictEqual(p.accounting.profitLoss().net, 300);
  assert.strictEqual(p.accounting.pay(50, false).escalateToOwner, true);
  assert.strictEqual(p.accounting.pay(50, true).reason, "dry_run_no_real_payments");
  assert.ok(p.support.plan().customs); assert.ok(p.support.ticket("استفسار", "de").id);
  const cycle = p.runRoutineAutomation();
  assert.strictEqual(cycle.ok, true); assert.strictEqual(cycle.dailyReport.regionsResearched, 5);
  assert.ok(p.audit.events.length > 0);
});
