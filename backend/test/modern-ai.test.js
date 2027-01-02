"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { KalmanPriceAgent, bayesianEnsemble, RegimeAgent, anomalyCheck, conformalInterval, OnlineWeightLearner, modernAIVote } = require("../services/tradingBrain/modernAI");

test("kalman tracks rising price with positive bounded score", () => {
  const k = new KalmanPriceAgent();
  let out;
  for (let p = 100; p <= 110; p += 0.5) out = k.update(p);
  assert.ok(out.score > 0 && out.score <= 1);
  assert.ok(out.estimate > 100 && out.estimate <= 110.5);
  assert.strictEqual(k.update(-1).score, 0);
});

test("bayesian ensemble pools votes into probability", () => {
  const up = bayesianEnsemble([{ score: 0.8, weight: 1 }, { score: 0.6, weight: 1 }]);
  assert.ok(up.probabilityUp > 0.7 && up.score > 0);
  assert.strictEqual(bayesianEnsemble([]).probabilityUp, 0.5);
  const mixed = bayesianEnsemble([{ score: 0.9, weight: 1 }, { score: -0.9, weight: 1 }]);
  assert.ok(Math.abs(mixed.probabilityUp - 0.5) < 0.05);
});

test("regime smoothing and anomaly pause protect entries", () => {
  const r = new RegimeAgent();
  let out;
  for (let i = 0; i < 5; i++) out = r.update({ trendStrength: 0.9, volatilityRatio: 1 });
  assert.strictEqual(out.regime, "TREND_UP");
  assert.ok(out.confidence > 0.8);
  const returns = Array.from({ length: 30 }, (_, i) => (i % 2 ? 0.001 : -0.001));
  assert.strictEqual(anomalyCheck(returns, 0.05).anomaly, true);
  assert.strictEqual(anomalyCheck(returns, 0.001).anomaly, false);
});

test("conformal interval and bounded weight proposals", () => {
  const residuals = Array.from({ length: 50 }, (_, i) => (i + 1) / 100);
  const iv = conformalInterval(residuals, 100, 0.9);
  assert.ok(iv.low < 100 && iv.high > 100 && iv.halfWidth > 0.4);
  assert.strictEqual(conformalInterval([1, 2], 100), null);
  const learner = new OnlineWeightLearner({ physics: 0.49 });
  const p = learner.propose("physics", true);
  assert.ok(p.proposed <= 0.5 && p.requiresOwnerApproval);
  assert.strictEqual(learner.weights.physics, 0.49); // proposal only
});

test("modern AI vote pauses on anomaly, else bounded score", () => {
  const returns = Array.from({ length: 30 }, (_, i) => (i % 2 ? 0.001 : -0.001));
  const paused = modernAIVote({ price: 100, votes: [{ score: 0.9, weight: 1 }], returns, latestReturn: 0.09 });
  assert.strictEqual(paused.pause, true);
  assert.strictEqual(paused.score, 0);
  const normal = modernAIVote({ price: 100, votes: [{ score: 0.8, weight: 1 }], trendStrength: 0.8, returns, latestReturn: 0.001 });
  assert.ok(normal.score > 0 && normal.score <= 1);
});
