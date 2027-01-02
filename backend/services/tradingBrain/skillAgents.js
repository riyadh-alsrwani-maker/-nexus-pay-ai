"use strict";
/**
 * Skill agents: one dedicated agent per trading skill.
 * Each agent owns exactly one skill, tracks its recent votes and outcomes,
 * and reports a bounded performance summary. Agents never place orders and
 * never change live risk settings; they only advise the ProfessorCouncil.
 */
const { ALL_SKILLS } = require("./skills");

class SkillAgent {
  constructor(skill, { historyLimit = 200 } = {}) {
    const instance = typeof skill === "function" ? new skill() : skill;
    if (!instance || typeof instance.evaluate !== "function" || !(instance.id || instance.name)) {
      throw new TypeError("SkillAgent requires a skill with id/name and evaluate()");
    }
    this.skill = instance;
    this.skillId = instance.id || instance.name;
    this.id = `SKILL_AGENT_${this.skillId}`;
    this.historyLimit = historyLimit;
    this.history = [];
  }

  evaluate(context) {
    const result = this.skill.evaluate(context);
    const entry = {
      at: context && context.now ? new Date(context.now).toISOString() : new Date().toISOString(),
      active: Boolean(result.active),
      score: Number.isFinite(result.score) ? result.score : 0,
      reason: String(result.reason || ""),
      outcome: null,
    };
    this.history.push(entry);
    if (this.history.length > this.historyLimit) this.history.shift();
    return { agentId: this.id, skillId: this.skillId, ...entry };
  }

  /** Record a realised outcome (+1 favourable, -1 adverse, 0 neutral) for the last vote. */
  recordOutcome(outcome) {
    const last = [...this.history].reverse().find((e) => e.outcome === null && e.active);
    if (!last) return false;
    last.outcome = Math.sign(Number(outcome) || 0);
    return true;
  }

  performance() {
    const scored = this.history.filter((e) => e.outcome !== null);
    const favourable = scored.filter((e) => e.outcome > 0).length;
    return {
      agentId: this.id,
      skillId: this.skillId,
      evaluations: this.history.length,
      activeVotes: this.history.filter((e) => e.active).length,
      scoredOutcomes: scored.length,
      favourableRate: scored.length ? favourable / scored.length : null,
    };
  }
}

function createSkillAgents(skills = ALL_SKILLS) {
  return skills.map((skill) => new SkillAgent(skill));
}

module.exports = { SkillAgent, createSkillAgents };
