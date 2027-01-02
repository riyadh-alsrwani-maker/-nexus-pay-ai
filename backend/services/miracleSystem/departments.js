"use strict";
// Departments of the Miracle pyramid. Trading and Marketing wrap the
// existing brains; Accounting is a calculator/ledger only (no real
// payments); Monitoring/Audit watches health and logs; Risk/Compliance
// and Support/CRM are light but real.
const { createTradingBrain } = require("../tradingBrain");
const { createMiracleMarketing } = require("../miracleMarketing");
const { createMiracleOperations } = require("../miracleOperations");
const ops = createMiracleOperations();

class TradingDepartment {
  constructor() { this.id = "trading"; this.name = "قسم التداول"; this.brain = createTradingBrain({}); }
  status() { return { id: this.id, name: this.name, mode: "paper", liveTradingEnabled: false }; }
}
class MarketingDepartment {
  constructor() { this.id = "marketing"; this.name = "قسم التسويق والمحتوى"; this.system = createMiracleMarketing({}); }
  status() { return { id: this.id, name: this.name, ...this.system.status() }; }
}
class AccountingDepartment {
  constructor() { this.id = "accounting"; this.name = "قسم المحاسبة"; this.entries = []; this.budgets = {}; }
  record(type, amount, category, note = "") {
    if (!["income", "expense"].includes(type) || !(amount > 0)) return { ok: false, reason: "invalid_entry" };
    const e = { type, amount, category, note, at: new Date().toISOString() };
    this.entries.push(e); return { ok: true, entry: e };
  }
  setBudget(category, limit) { this.budgets[category] = limit; return { category, limit }; }
  report() {
    const income = this.entries.filter((e) => e.type === "income").reduce((s, e) => s + e.amount, 0);
    const expense = this.entries.filter((e) => e.type === "expense").reduce((s, e) => s + e.amount, 0);
    const byCategory = {};
    for (const e of this.entries) byCategory[e.category] = (byCategory[e.category] || 0) + (e.type === "income" ? e.amount : -e.amount);
    const budgetAlerts = Object.entries(this.budgets)
      .filter(([c, limit]) => this.entries.filter((e) => e.category === c && e.type === "expense")
        .reduce((s, e) => s + e.amount, 0) > limit)
      .map(([c, limit]) => ({ category: c, limit, alert: "budget_exceeded" }));
    return { income, expense, cashFlow: income - expense, byCategory, budgetAlerts, paymentsEnabled: false };
  }
  status() { const r = this.report(); return { id: this.id, name: this.name, income: r.income, expense: r.expense, cashFlow: r.cashFlow, agents: ops.accounting.agents }; }
}
class MonitoringDepartment {
  constructor() { this.id = "monitoring"; this.name = "قسم المراقبة والتدقيق"; this.events = []; this.alerts = []; }
  observe(source, metric, value, threshold) {
    const ev = { source, metric, value, at: new Date().toISOString() };
    this.events.push(ev);
    if (threshold !== undefined && value > threshold) {
      const alert = { ...ev, threshold, alert: "threshold_exceeded" }; this.alerts.push(alert); return alert;
    }
    return ev;
  }
  health() { return { events: this.events.length, alerts: this.alerts.length,
    status: this.alerts.length ? "attention" : "healthy" }; }
  status() { return { id: this.id, name: this.name, ...this.health() }; }
}
class RiskComplianceDepartment {
  constructor(head) { this.id = "risk"; this.name = "قسم المخاطر والامتثال"; this.head = head; }
  check(action) {
    const gate = this.head.approveGate(action.kind);
    return { allowed: !gate.ownerApprovalRequired || !!action.ownerApproved,
      ownerApprovalRequired: gate.ownerApprovalRequired, kind: action.kind };
  }
  status() { return { id: this.id, name: this.name, limits: this.head.riskLimits }; }
}
class SupportDepartment {
  constructor() { this.id = "support"; this.name = "قسم الدعم وCRM"; this.tickets = []; this.seq = 0; }
  openTicket(customer, subject) {
    const t = { id: `ticket-${++this.seq}`, customer, subject, status: "open" };
    this.tickets.push(t); return t;
  }
  status() { return { id: this.id, name: this.name, openTickets: this.tickets.filter((t) => t.status === "open").length }; }
}
class CustomsDepartment {
  constructor() { this.id = "customs"; this.name = "قسم الجمارك والسياسات"; this.agents = ops.customs; }
  status() { return { id: this.id, name: this.name, ...this.agents.status() }; }
}
class ShippingDepartment {
  constructor() { this.id = "shipping"; this.name = "قسم الشحن واللوجستيات"; this.agents = ops.shipping; }
  status() { return { id: this.id, name: this.name, ...this.agents.status() }; }
}
class SuppliersDepartment {
  constructor() { this.id = "suppliers"; this.name = "قسم الموردين والمشتريات"; this.agents = ops.suppliers; }
  status() { return { id: this.id, name: this.name, ...this.agents.status() }; }
}
module.exports = { TradingDepartment, MarketingDepartment, AccountingDepartment,
  MonitoringDepartment, RiskComplianceDepartment, SupportDepartment,
  CustomsDepartment, ShippingDepartment, SuppliersDepartment, operationsAgents: ops };
