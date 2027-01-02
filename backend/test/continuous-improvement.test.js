"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const ci = require("../services/tradingBrain/continuousImprovement");

const baseline = { netProfit: 100, profitFactor: 1.1, maxDrawdownPct: 4, trades: 200 };
const good = {
  backtest: { netProfit: 150, profitFactor: 1.25, maxDrawdownPct: 4.5, trades: 220, errorRatePct: 0.2 },
  outOfSample: { netProfit: 60, profitFactor: 1.15, maxDrawdownPct: 4, trades: 80 },
  demo: { netProfit: 20, profitFactor: 1.1, maxDrawdownPct: 3, trades: 40, days: 10 },
};
function experiment() {
  const e = new ci.Experiment({ id: "exp-1", agent: "physics", title: "بوابة تسارع",
    hypothesis: "منع الإضافة ضد التسارع يقلل التراجع", parametersChanged: ["physicsWeight"],
    baselineVersion: "2.10.0" });
  e.startBranch("experiment/physics-gate");
  return e;
}

test("eight specialist agents propose bounded hypotheses, none touches live", () => {
  assert.equal(ci.AGENT_ROLES.length, 8);
  const proposals = ci.agentProposals({ maxDrawdownPct: 8, avgSpreadPoints: 45, profitFactor: 1.05 });
  assert.ok(proposals.length >= 6);
  for (const p of proposals) {
    assert.equal(p.touchesLive, false);
    assert.equal(p.requiresOwnerApproval, true);
    assert.ok(p.parametersChanged.length <= ci.GATES.maxParametersChanged);
  }
});

test("anti-overfitting: too many parameters is refused", () => {
  assert.throws(() => new ci.Experiment({ id: "x", agent: "risk", title: "t", hypothesis: "h",
    parametersChanged: ["a", "b", "c", "d"] }), /anti-overfitting/);
});

test("candidate failing out-of-sample is rejected even if backtest shines", () => {
  const e = experiment();
  e.recordResult("backtest", { netProfit: 900, profitFactor: 2, maxDrawdownPct: 3, trades: 300 });
  e.recordResult("outOfSample", { netProfit: -50, profitFactor: 0.8, maxDrawdownPct: 6, trades: 80 },
    { walkForwardFolds: 3 });
  e.recordResult("demo", good.demo);
  const cmp = e.compare(baseline);
  assert.equal(cmp.passed, false);
  assert.equal(e.decide(cmp, { ownerApproved: true }).decision, "rejected_gates");
  assert.equal(e.stage, "rejected");
});

test("passing candidate still waits for owner approval before release", () => {
  const e = experiment();
  e.recordResult("backtest", good.backtest);
  e.recordResult("outOfSample", good.outOfSample, { walkForwardFolds: 4 });
  e.recordResult("demo", good.demo);
  const cmp = e.compare(baseline);
  assert.equal(cmp.passed, true, JSON.stringify(cmp.checks.filter((c) => !c.ok)));
  const waiting = e.decide(cmp, { ownerApproved: false });
  assert.equal(waiting.decision, "awaiting_owner_approval");
  assert.equal(waiting.release, null);
  const approved = e.decide(cmp, { ownerApproved: true });
  assert.equal(approved.release.version, "2.11.0");
  assert.equal(approved.release.touchesLiveAutomatically, false);
  assert.match(approved.release.changelog, /لا وعد ربح/);
});

test("drawdown worsening beyond tolerance fails the gate", () => {
  const e = experiment();
  e.recordResult("backtest", { ...good.backtest, maxDrawdownPct: 9 });
  e.recordResult("outOfSample", good.outOfSample, { walkForwardFolds: 3 });
  e.recordResult("demo", good.demo);
  assert.equal(e.compare(baseline).passed, false);
});

test("rollback triggers only on real degradation", () => {
  const e = experiment();
  assert.equal(e.rollback("check", { maxDrawdownPct: 4.5, profitFactor: 1.1, trades: 50 }, baseline).rolledBack, false);
  const rb = e.rollback("dd spike", { maxDrawdownPct: 9, profitFactor: 0.8, trades: 50 }, baseline);
  assert.equal(rb.rolledBack, true);
  assert.equal(rb.toVersion, "2.10.0");
  assert.equal(e.stage, "rolled_back");
});

test("weekly plan and registry status are complete and safe", () => {
  const plan = ci.weeklyPlan(new Date(Date.UTC(2027, 0, 4)));
  assert.equal(plan.length, 7);
  const reg = new ci.ImprovementRegistry();
  reg.add(experiment());
  const status = reg.status();
  assert.equal(status.liveChangesAutomatic, false);
  assert.equal(status.ownerApprovalRequiredForRelease, true);
  assert.equal(status.agents.length, 8);
});
