"use strict";
/**
 * Continuous improvement system for NexusGridAI — safely.
 *
 * Specialist agents (research, physics, mathematics, chart reading, candle
 * expert, risk, execution, testing) propose hypotheses and measure them on
 * Strategy Tester backtests, out-of-sample data and demo accounts. Nothing
 * here touches a live version, lot size or risk setting: every release is
 * versioned, documented, compared against the current baseline, and gated
 * behind explicit owner approval. No profit is promised; a candidate that
 * only wins in-sample is rejected as overfitting.
 */

const AGENT_ROLES = Object.freeze([
  { id: "research", ar: "وكيل البحث", focus: "فرضيات جديدة ومراجعة أدبيات السوق" },
  { id: "physics", ar: "أستاذ الفيزياء", focus: "سرعة وتسارع وطاقة السعر وقوة الارتداد" },
  { id: "mathematics", ar: "أستاذ الرياضيات", focus: "انحدار واحتمالات وحجم مركز محافظ" },
  { id: "chart", ar: "قارئ الشارت", focus: "بنية السوق والدعم والمقاومة والاختراق" },
  { id: "candle", ar: "خبير الشموع", focus: "أنماط M1 بسياق الاتجاه والدعم/المقاومة" },
  { id: "risk", ar: "وكيل المخاطر", focus: "تراجع وخسارة يومية وهامش وقفل أمان" },
  { id: "execution", ar: "وكيل التنفيذ", focus: "سبريد وانزلاق وأخطاء أوامر وزمن سلة" },
  { id: "testing", ar: "وكيل الاختبار", focus: "Strategy Tester وخارج العينة والديمو" },
]);

const STAGES = Object.freeze([
  "hypothesis", "branch", "backtest", "out_of_sample", "demo",
  "comparison", "decision", "release", "monitor", "rolled_back", "rejected",
]);

const GATES = Object.freeze({
  minTrades: 100,
  minOutOfSampleTrades: 50,
  minDemoTrades: 30,
  minDemoDays: 7,
  maxDrawdownWorseningPct: 1, // candidate DD may exceed baseline by at most 1pt
  maxParametersChanged: 3, // anti-overfitting: few knobs per experiment
  minWalkForwardFolds: 3,
  maxErrorRatePct: 1,
});

function num(v, fallback = 0) { return Number.isFinite(v) ? v : fallback; }

function normalizeMetrics(m = {}) {
  return {
    netProfit: num(m.netProfit),
    profitFactor: num(m.profitFactor),
    maxDrawdownPct: num(m.maxDrawdownPct),
    trades: Math.max(0, Math.trunc(num(m.trades))),
    winRatePct: num(m.winRatePct),
    avgSlippagePoints: num(m.avgSlippagePoints),
    avgSpreadPoints: num(m.avgSpreadPoints),
    avgBasketMinutes: num(m.avgBasketMinutes),
    errorRatePct: num(m.errorRatePct),
    days: num(m.days),
  };
}

/** Each specialist turns observed metrics into a bounded, testable hypothesis. */
function agentProposals(metrics = {}) {
  const m = normalizeMetrics(metrics);
  const proposals = [];
  const add = (agent, title, hypothesis, parameters) => proposals.push({
    agent, title, hypothesis, parametersChanged: parameters,
    requiresOwnerApproval: true, touchesLive: false, status: "proposed",
  });
  if (m.maxDrawdownPct > 5) add("risk", "تقليل التراجع", "تصغير اللوت الأساسي أو توسيع خطوة الشبكة يقلل التراجع دون قتل الربحية", ["baseLot", "gridStepFactor"]);
  if (m.avgSpreadPoints > 30) add("execution", "فلتر سبريد أشد", "رفض الدخول عند سبريد مرتفع يقلل الانزلاق والخسائر الصغيرة", ["maxSpread"]);
  if (m.avgSlippagePoints > 50) add("execution", "تقليل الانزلاق", "حد انحراف أضيق وإعادة محاولة محدودة يحسنان سعر التنفيذ", ["slippagePoints"]);
  if (m.avgBasketMinutes > 240) add("research", "تقصير زمن السلة", "هدف سلة أصغر أو قفل ربح متحرك أبكر يحرر الهامش أسرع", ["basketTarget", "trailStart"]);
  if (m.profitFactor > 0 && m.profitFactor < 1.1) add("mathematics", "تحسين جودة الدخول", "رفع عتبة مجلس الأساتذة يقلل الصفقات الضعيفة ويرفع PF", ["councilBlockThreshold"]);
  add("physics", "بوابة تسارع", "منع الإضافة ضد تسارع قوي يقلل خسائر الاتجاهات الحادة", ["physicsWeight"]);
  add("chart", "تأكيد بنية", "اشتراط توافق بنية HH/HL أو LH/LL مع اتجاه الشبكة يحسن الدخول", ["chartWeight"]);
  add("candle", "تأكيد شموع", "اشتراط رفض ذيل أو ابتلاع عند دعم/مقاومة يقلل الدخول العشوائي", ["candleWeight"]);
  add("testing", "تحقق خارج العينة", "كل فرضية تثبت على بيانات لم ترها وعلى ديمو قبل أي قرار", []);
  return proposals;
}

class Experiment {
  constructor({ id, agent, title, hypothesis, parametersChanged = [], baselineVersion }) {
    if (!AGENT_ROLES.some((a) => a.id === agent)) throw new Error(`unknown agent: ${agent}`);
    if (parametersChanged.length > GATES.maxParametersChanged) {
      throw new Error(`anti-overfitting: at most ${GATES.maxParametersChanged} parameters per experiment`);
    }
    this.id = id; this.agent = agent; this.title = title; this.hypothesis = hypothesis;
    this.parametersChanged = [...parametersChanged];
    this.baselineVersion = baselineVersion || "2.10.0";
    this.stage = "hypothesis";
    this.branch = null;
    this.results = {}; // backtest | outOfSample | demo -> metrics
    this.walkForwardFolds = 0;
    this.decision = null;
    this.audit = [{ at: new Date().toISOString(), event: "created", by: agent }];
  }
  log(event, by = "system") { this.audit.push({ at: new Date().toISOString(), event, by }); }
  startBranch(branch) {
    if (this.stage !== "hypothesis") throw new Error("branch only from hypothesis");
    this.branch = branch; this.stage = "branch"; this.log(`branch:${branch}`, this.agent);
    return this;
  }
  recordResult(kind, metrics, { walkForwardFolds } = {}) {
    const stageFor = { backtest: "backtest", outOfSample: "out_of_sample", demo: "demo" };
    if (!stageFor[kind]) throw new Error(`unknown result kind: ${kind}`);
    this.results[kind] = normalizeMetrics(metrics);
    if (walkForwardFolds) this.walkForwardFolds = walkForwardFolds;
    this.stage = stageFor[kind]; this.log(`result:${kind}`, "testing");
    return this;
  }
  /** Compare candidate vs baseline; returns gate-by-gate verdict. */
  compare(baseline) {
    const b = normalizeMetrics(baseline);
    const bt = this.results.backtest, oos = this.results.outOfSample, demo = this.results.demo;
    const checks = [];
    const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });
    check("backtest_present", bt, "Strategy Tester result required");
    if (bt) {
      check("min_trades", bt.trades >= GATES.minTrades, `${bt.trades}/${GATES.minTrades} trades`);
      check("profit_factor", bt.profitFactor >= Math.max(1, b.profitFactor), `PF ${bt.profitFactor} vs baseline ${b.profitFactor}`);
      check("drawdown", bt.maxDrawdownPct <= b.maxDrawdownPct + GATES.maxDrawdownWorseningPct,
        `DD ${bt.maxDrawdownPct}% vs baseline ${b.maxDrawdownPct}%`);
      check("errors", bt.errorRatePct <= GATES.maxErrorRatePct, `error rate ${bt.errorRatePct}%`);
    }
    check("out_of_sample_present", oos, "out-of-sample result required (anti-overfitting)");
    if (oos) {
      check("oos_trades", oos.trades >= GATES.minOutOfSampleTrades, `${oos.trades}/${GATES.minOutOfSampleTrades}`);
      check("oos_profitable", oos.netProfit > 0 && oos.profitFactor >= 1, `OOS net ${oos.netProfit}, PF ${oos.profitFactor}`);
    }
    check("walk_forward", this.walkForwardFolds >= GATES.minWalkForwardFolds,
      `${this.walkForwardFolds}/${GATES.minWalkForwardFolds} folds`);
    check("demo_present", demo, "demo result required before release");
    if (demo) {
      check("demo_trades", demo.trades >= GATES.minDemoTrades, `${demo.trades}/${GATES.minDemoTrades}`);
      check("demo_days", demo.days >= GATES.minDemoDays, `${demo.days}/${GATES.minDemoDays} days`);
      check("demo_drawdown", demo.maxDrawdownPct <= b.maxDrawdownPct + GATES.maxDrawdownWorseningPct,
        `demo DD ${demo.maxDrawdownPct}%`);
    }
    const passed = checks.every((c) => c.ok);
    this.stage = "comparison"; this.log(`comparison:${passed ? "pass" : "fail"}`, "testing");
    return { passed, checks, baseline: b, candidate: { backtest: bt || null, outOfSample: oos || null, demo: demo || null } };
  }
  decide(comparison, { ownerApproved = false } = {}) {
    if (!comparison.passed) {
      this.stage = "rejected"; this.decision = "rejected_gates";
      this.log("decision:rejected", "testing");
      return { decision: this.decision, release: null };
    }
    if (!ownerApproved) {
      this.stage = "decision"; this.decision = "awaiting_owner_approval";
      this.log("decision:awaiting_owner", "system");
      return { decision: this.decision, release: null };
    }
    const version = bumpVersion(this.baselineVersion);
    this.stage = "release"; this.decision = "approved_release";
    this.log(`release:${version}`, "owner");
    return {
      decision: this.decision,
      release: {
        version, fromVersion: this.baselineVersion, experimentId: this.id,
        changelog: changelogEntry(this, version, comparison),
        touchesLiveAutomatically: false,
        note: "Owner deploys manually after baskets are flat; never run two versions on one symbol/account.",
      },
    };
  }
  /** Roll back a released version when live/demo monitoring degrades. */
  rollback(reason, currentMetrics, baseline) {
    const m = normalizeMetrics(currentMetrics), b = normalizeMetrics(baseline);
    const degraded = m.maxDrawdownPct > b.maxDrawdownPct + GATES.maxDrawdownWorseningPct
      || m.errorRatePct > GATES.maxErrorRatePct
      || (m.trades >= GATES.minDemoTrades && m.profitFactor < 0.9);
    if (!degraded) return { rolledBack: false, reason: "metrics within tolerance" };
    this.stage = "rolled_back"; this.log(`rollback:${reason}`, "risk");
    return { rolledBack: true, toVersion: this.baselineVersion, reason,
      note: "Restore previous version only when baskets are flat; owner confirms timing." };
  }
}

function bumpVersion(v) {
  const parts = String(v).split(".").map((n) => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  parts[1] += 1; parts[2] = 0;
  return parts.join(".");
}

function changelogEntry(exp, version, comparison) {
  const c = comparison.candidate;
  return [
    `## ${version} — ${exp.title}`,
    `- الوكيل: ${exp.agent} | الفرضية: ${exp.hypothesis}`,
    `- معاملات تغيرت: ${exp.parametersChanged.join(", ") || "لا شيء"}`,
    c.backtest ? `- Strategy Tester: صافي ${c.backtest.netProfit}، PF ${c.backtest.profitFactor}، تراجع ${c.backtest.maxDrawdownPct}%، صفقات ${c.backtest.trades}` : "",
    c.outOfSample ? `- خارج العينة: صافي ${c.outOfSample.netProfit}، PF ${c.outOfSample.profitFactor}، صفقات ${c.outOfSample.trades}` : "",
    c.demo ? `- ديمو: صافي ${c.demo.netProfit}، تراجع ${c.demo.maxDrawdownPct}%، صفقات ${c.demo.trades} خلال ${c.demo.days} أيام` : "",
    "- لا وعد ربح؛ النتائج الماضية لا تضمن المستقبل.",
  ].filter(Boolean).join("\n");
}

/** Weekly cadence: hypothesis Mon, branch Tue, test Wed-Thu, OOS Fri, demo week, decision next Mon. */
function weeklyPlan(startDate = new Date()) {
  const day = (offset, task, owner) => {
    const d = new Date(startDate); d.setUTCDate(d.getUTCDate() + offset);
    return { date: d.toISOString().slice(0, 10), task, owner };
  };
  return [
    day(0, "اختيار فرضية واحدة من مقترحات الوكلاء", "research"),
    day(1, "تنفيذ على فرع مستقل دون لمس النسخة الحية", "testing"),
    day(2, "Strategy Tester على بيانات حقيقية للوسيط", "testing"),
    day(3, "خارج العينة وWalk-forward بثلاث طيات على الأقل", "mathematics"),
    day(4, "بدء ديمو ومراقبة سبريد وانزلاق وأخطاء", "execution"),
    day(11, "مقارنة بالأساس وقرار: رفض أو انتظار موافقة مالك", "risk"),
    day(12, "إصدار مرقم وسجل تغييرات أو تراجع موثق", "research"),
  ];
}

class ImprovementRegistry {
  constructor() { this.experiments = new Map(); this.releases = []; }
  add(exp) { this.experiments.set(exp.id, exp); return exp; }
  status() {
    const byStage = {};
    for (const e of this.experiments.values()) byStage[e.stage] = (byStage[e.stage] || 0) + 1;
    return {
      agents: AGENT_ROLES, stages: STAGES, gates: GATES, byStage,
      experiments: [...this.experiments.values()].map((e) => ({
        id: e.id, agent: e.agent, title: e.title, stage: e.stage, decision: e.decision,
      })),
      releases: this.releases,
      liveChangesAutomatic: false,
      ownerApprovalRequiredForRelease: true,
    };
  }
}

module.exports = {
  AGENT_ROLES, STAGES, GATES, normalizeMetrics, agentProposals,
  Experiment, ImprovementRegistry, bumpVersion, changelogEntry, weeklyPlan,
};
