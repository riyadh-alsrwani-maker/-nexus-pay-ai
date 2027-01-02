"use strict";
/**
 * Continuous improvement, safely.
 *
 * The loop is: measure -> propose -> owner approves -> apply in paper/demo
 * -> measure again. Nothing here mutates live configuration. Proposals are
 * plain data with evidence, bounded deltas, and an explicit approval flag
 * that only the owner can set through the owner-only route.
 */

const HARD_LIMITS = Object.freeze({
  // A proposal may never suggest breaching these, whatever the data says.
  maxDailyLossLimitPct: 5,
  maxDrawdownPct: 15,
  maxLotMultiplier: 1.3,
  minBasketStopToTargetRatio: 2,
});

function evaluateSkillPerformance(skillAgents, { minSamples = 30 } = {}) {
  return skillAgents.map((agent) => {
    const perf = agent.performance();
    let verdict = "insufficient_data";
    if (perf.scoredOutcomes >= minSamples && perf.favourableRate !== null) {
      if (perf.favourableRate >= 0.6) verdict = "keep";
      else if (perf.favourableRate >= 0.45) verdict = "watch";
      else verdict = "propose_disable_or_retune";
    }
    return { ...perf, verdict };
  });
}

function proposeImprovements({ config, skillAgents, stats }) {
  const proposals = [];
  for (const perf of evaluateSkillPerformance(skillAgents || [])) {
    if (perf.verdict === "propose_disable_or_retune") {
      proposals.push({
        id: `skill-${perf.skillId}-review`,
        kind: "skill_review",
        skillId: perf.skillId,
        evidence: perf,
        suggestion: "Disable or retune this skill in paper trading first; do not change live settings directly.",
        requiresOwnerApproval: true,
        approved: false,
      });
    }
  }
  if (stats && Number.isFinite(stats.maxDrawdownPct) && stats.maxDrawdownPct > config.maxDrawdownPct * 0.7) {
    proposals.push({
      id: "risk-tighten-drawdown",
      kind: "risk_review",
      evidence: { maxDrawdownPct: stats.maxDrawdownPct, limitPct: config.maxDrawdownPct },
      suggestion: "Drawdown approached the limit. Consider smaller base lot or wider grid step in paper/demo before any live change.",
      requiresOwnerApproval: true,
      approved: false,
    });
  }
  if (config.lotMultiplier > HARD_LIMITS.maxLotMultiplier) {
    proposals.push({
      id: "risk-lot-multiplier-over-hard-limit",
      kind: "risk_violation",
      evidence: { lotMultiplier: config.lotMultiplier, hardLimit: HARD_LIMITS.maxLotMultiplier },
      suggestion: "Lot multiplier exceeds the hard safety limit and must be reduced before live use.",
      requiresOwnerApproval: true,
      approved: false,
    });
  }
  return proposals;
}

module.exports = { HARD_LIMITS, evaluateSkillPerformance, proposeImprovements };
