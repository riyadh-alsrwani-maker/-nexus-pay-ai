"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTradingBrain, createSkillAgents, improvement } = require("../services/tradingBrain");

test("trading brain is paper-only and reports skill agents", () => {
  const brain = createTradingBrain({ enforceSessions: false });
  const status = brain.status(2650);
  assert.equal(status.mode, "paper");
  assert.equal(status.liveTradingEnabled, false);
  assert.equal(status.skillAgents.length, 9);
});

test("tick runs through the gate chain without throwing", () => {
  const brain = createTradingBrain({ enforceSessions: false });
  let price = 2650;
  for (let i = 0; i < 80; i += 1) {
    price += Math.sin(i / 5) * 0.8;
    const result = brain.tick({
      date: new Date(Date.UTC(2027, 0, 4, 14, i % 60)),
      price,
      spread: 0.25,
      candle: { open: price, high: price + 0.6, low: price - 0.6, close: price },
    });
    assert.ok(Array.isArray(result.events));
  }
  assert.ok(brain.status(price).equity > 0);
});

test("each skill has a dedicated agent that tracks outcomes", () => {
  const agents = createSkillAgents();
  assert.equal(agents.length, 9);
  const agent = agents[0];
  agent.evaluate({ now: Date.now(), regime: "TREND_UP", councilScore: 0.8 });
  agent.recordOutcome(1);
  const perf = agent.performance();
  assert.equal(perf.evaluations, 1);
  assert.ok(perf.scoredOutcomes <= 1);
});

test("improvement proposals never self-apply and flag hard-limit breaches", () => {
  const proposals = improvement.proposeImprovements({
    config: { lotMultiplier: 2, maxDrawdownPct: 10 },
    skillAgents: [],
    stats: { maxDrawdownPct: 9 },
  });
  assert.ok(proposals.length >= 2);
  for (const p of proposals) {
    assert.equal(p.requiresOwnerApproval, true);
    assert.equal(p.approved, false);
  }
});
