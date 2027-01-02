"use strict";
// Miracle System: full pyramid — HeadBrain (CEO) -> Management ->
// Departments (Trading, Marketing/Content, Accounting, Monitoring/Audit,
// Risk/Compliance, Support) -> Executive arms. Dry-run/paper only.
const { HeadBrain } = require("./head");
const { OperationsManager, ProjectManager } = require("./management");
const depts = require("./departments");
const { ExecutiveArm } = require("./arms");
const { AutomationOrchestrator } = require("./automation");

function createMiracleSystem(config = {}) {
  const head = new HeadBrain(config);
  const operations = new OperationsManager();
  const projects = new ProjectManager();
  const departments = {
    trading: new depts.TradingDepartment(),
    marketing: new depts.MarketingDepartment(),
    accounting: new depts.AccountingDepartment(),
    monitoring: new depts.MonitoringDepartment(),
    risk: new depts.RiskComplianceDepartment(head),
    support: new depts.SupportDepartment(),
    customs: new depts.CustomsDepartment(),
    shipping: new depts.ShippingDepartment(),
    suppliers: new depts.SuppliersDepartment(),
  };
  for (const d of Object.values(departments)) operations.register(d);
  const arms = {
    tradingArm: new ExecutiveArm("trading-arm", ["paper_tick", "report"], 100),
    contentArm: new ExecutiveArm("content-arm", ["draft", "schedule_dry_run"], 20),
    financeArm: new ExecutiveArm("finance-arm", ["record_entry", "report"], 50),
    monitoringArm: new ExecutiveArm("monitoring-arm", ["observe", "alert"], 200),
    operationsArm: new ExecutiveArm("operations-arm", ["classify_customs", "quote_shipping", "compare_suppliers", "reconcile"], 100),
  };
  const automation = new AutomationOrchestrator({});
  return {
    mode: "dry_run", liveTradingEnabled: false, paymentsEnabled: false, publishingEnabled: false,
    head, operations, projects, departments, arms, automation, operationsAgents: depts.operationsAgents,
    orgChart() {
      return { head: head.name, management: [operations.name, projects.name],
        departments: Object.values(departments).map((d) => d.name),
        arms: Object.values(arms).map((a) => a.id) };
    },
    status() {
      return { mode: this.mode, head: head.status(), operations: operations.status(),
        projects: projects.report(), arms: Object.values(arms).map((a) => a.status()) };
    },
    dailyReport() {
      return { at: new Date().toISOString(), goals: head.goals,
        accounting: departments.accounting.report(),
        monitoring: departments.monitoring.health(), projects: projects.report() };
    },
  };
}
module.exports = { createMiracleSystem, HeadBrain, OperationsManager, ProjectManager, ExecutiveArm, AutomationOrchestrator, ...depts };
