"use strict";
/**
 * Trading Brain entry point.
 *
 * Paper/simulation only by construction: the orchestrator uses PaperBroker
 * and exposes no live-order API. Connecting a real broker is a separate,
 * owner-approved step behind the risk gates documented in
 * docs/trading-brain/ARCHITECTURE.md.
 */
const agents = require("./agents");
const skills = require("./skills");
const { SkillAgent, createSkillAgents } = require("./skillAgents");
const improvement = require("./improvement");
const continuousImprovement = require("./continuousImprovement");
const proStrategies = require("./proStrategies");

function createTradingBrain(config = {}) {
  const orchestrator = new agents.TradingOrchestrator(config);
  const skillAgents = createSkillAgents();
  return {
    orchestrator,
    skillAgents,
    tick: (candle) => orchestrator.onTick(candle),
    status: (price) => ({
      ...orchestrator.status(price),
      skillAgents: skillAgents.map((a) => a.performance()),
      mode: "paper",
      liveTradingEnabled: false,
    }),
    proStrategies: new proStrategies.ProStrategyAgents(config),
    bankRisk: new proStrategies.BankRiskAgent(config.bankRisk),
    improvementProposals: (stats) =>
      improvement.proposeImprovements({ config: orchestrator.cfg, skillAgents, stats }),
  };
}

module.exports = { createTradingBrain, ...agents, ...skills, SkillAgent, createSkillAgents, improvement, continuousImprovement, proStrategies, ...proStrategies };
