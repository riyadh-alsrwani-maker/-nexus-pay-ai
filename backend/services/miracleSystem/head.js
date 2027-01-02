"use strict";
// HeadBrain / CEO agent: top of the pyramid. Sets goals, priorities,
// risk limits and approval policy; delegates to management; never executes
// trades, payments or publishing itself.
class HeadBrain {
  constructor(config = {}) {
    this.name = "HeadBrain (CEO)";
    this.goals = config.goals || [
      { id: "g1", title: "بناء منتج تداول آمن قابل للشرح", priority: 1 },
      { id: "g2", title: "محتوى وتسويق شرعي مستدام", priority: 2 },
      { id: "g3", title: "انضباط مالي ومراقبة مستمرة", priority: 3 },
    ];
    this.riskLimits = {
      maxDailyLossPct: 3, maxDrawdownPct: 10,
      liveTradingRequiresOwnerApproval: true,
      paymentsRequireOwnerApproval: true,
      publishingRequiresOwnerApproval: true,
      ...(config.riskLimits || {}),
    };
    this.decisions = [];
  }
  setGoal(goal) { this.goals.push(goal); this.goals.sort((a, b) => a.priority - b.priority); return goal; }
  decide(topic, options = []) {
    const decision = { topic, chosen: options[0] || null, alternatives: options.slice(1),
      rationale: "الأعلى أولوية ضمن حدود المخاطر وموافقات المالك", at: new Date().toISOString() };
    this.decisions.push(decision); return decision;
  }
  approveGate(kind) {
    const map = { live_trading: "liveTradingRequiresOwnerApproval",
      payment: "paymentsRequireOwnerApproval", publishing: "publishingRequiresOwnerApproval" };
    return { kind, ownerApprovalRequired: !!this.riskLimits[map[kind]] };
  }
  status() { return { name: this.name, goals: this.goals, riskLimits: this.riskLimits, decisions: this.decisions.length }; }
}
module.exports = { HeadBrain };
