"use strict";
/**
 * Modern, safe AI methods for NexusGridAI as testable voting agents.
 * Original implementations of well-known statistical techniques:
 *  - Kalman filter price-state estimation (denoising + velocity)
 *  - Bayesian ensemble: posterior direction probability from agent votes
 *  - Regime detection (HMM-style transition smoothing over volatility/trend)
 *  - Anomaly detection (robust z-score on returns; pause signal)
 *  - Conformal-style prediction interval from recent absolute residuals
 *  - Online weight learning with hard bounds (never self-applies live:
 *    proposals only, owner approval required for live parameter changes)
 * Every agent returns {score in [-1,1], reason} or a bounded proposal.
 * No profit claims; these are decision-support signals gated by risk rules.
 */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

class KalmanPriceAgent {
  constructor({ processNoise = 1e-5, measurementNoise = 1e-3 } = {}) {
    this.q = processNoise; this.r = measurementNoise;
    this.x = null; this.v = 0; this.p = 1;
  }
  update(price) {
    if (!Number.isFinite(price) || price <= 0) return { score: 0, reason: "kalman: invalid price" };
    if (this.x === null) { this.x = price; return { score: 0, estimate: price, velocity: 0, reason: "kalman: init" }; }
    const predicted = this.x + this.v;
    this.p += this.q;
    const gain = this.p / (this.p + this.r);
    const innovation = price - predicted;
    this.x = predicted + gain * innovation;
    this.v = 0.9 * this.v + 0.1 * innovation;
    this.p = (1 - gain) * this.p;
    const rel = this.v / price;
    return { score: clamp(rel * 5000, -1, 1), estimate: this.x, velocity: this.v, reason: `kalman velocity ${(rel * 100).toFixed(4)}%` };
  }
}

function bayesianEnsemble(votes) {
  // votes: [{score:-1..1, weight>0}] -> posterior P(up) via log-odds pooling
  let logOdds = 0, totalWeight = 0;
  for (const v of votes || []) {
    const s = clamp(Number(v.score) || 0, -0.99, 0.99);
    const w = Math.max(0, Number(v.weight) || 0);
    logOdds += w * Math.atanh(s);
    totalWeight += w;
  }
  if (!totalWeight) return { probabilityUp: 0.5, score: 0, reason: "bayes: no votes" };
  const p = 1 / (1 + Math.exp(-2 * logOdds / totalWeight * Math.sqrt(totalWeight)));
  return { probabilityUp: p, score: clamp(2 * p - 1, -1, 1), reason: `bayes P(up)=${p.toFixed(3)} from ${votes.length} votes` };
}

class RegimeAgent {
  constructor() { this.state = "RANGE"; this.confidence = 0.5; }
  update({ trendStrength = 0, volatilityRatio = 1 } = {}) {
    let next = "RANGE";
    if (volatilityRatio > 2) next = "HIGH_VOLATILITY";
    else if (trendStrength > 0.6) next = "TREND_UP";
    else if (trendStrength < -0.6) next = "TREND_DOWN";
    // HMM-style smoothing: confidence builds only on repeated evidence
    if (next === this.state) this.confidence = clamp(this.confidence + 0.15, 0, 0.95);
    else { this.state = next; this.confidence = 0.4; }
    const score = this.state === "TREND_UP" ? this.confidence
      : this.state === "TREND_DOWN" ? -this.confidence : 0;
    return { regime: this.state, confidence: this.confidence, score, pause: this.state === "HIGH_VOLATILITY" && this.confidence > 0.6, reason: `regime ${this.state} conf ${this.confidence.toFixed(2)}` };
  }
}

function anomalyCheck(returns, latest) {
  const xs = (returns || []).filter(Number.isFinite);
  if (xs.length < 10 || !Number.isFinite(latest)) return { anomaly: false, z: 0, reason: "anomaly: insufficient data" };
  const sorted = [...xs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const mad = sorted.map((x) => Math.abs(x - median)).sort((a, b) => a - b)[Math.floor(sorted.length / 2)] || 1e-9;
  const z = 0.6745 * (latest - median) / mad;
  return { anomaly: Math.abs(z) > 4, z, reason: `robust z=${z.toFixed(2)}` };
}

function conformalInterval(residuals, estimate, coverage = 0.9) {
  const xs = (residuals || []).filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b);
  if (xs.length < 10 || !Number.isFinite(estimate)) return null;
  const idx = Math.min(xs.length - 1, Math.ceil((xs.length + 1) * coverage) - 1);
  const half = xs[Math.max(0, idx)];
  return { low: estimate - half, high: estimate + half, halfWidth: half, coverage };
}

class OnlineWeightLearner {
  constructor(weights, { min = 0.05, max = 0.5, rate = 0.02 } = {}) {
    this.weights = { ...weights }; this.min = min; this.max = max; this.rate = rate;
  }
  // Returns a PROPOSAL only; never mutates live weights by itself.
  propose(agentName, wasCorrect) {
    const current = this.weights[agentName];
    if (!Number.isFinite(current)) return null;
    const delta = wasCorrect ? this.rate : -this.rate;
    const proposed = clamp(current + delta, this.min, this.max);
    return { agentName, current, proposed, requiresOwnerApproval: true, reason: wasCorrect ? "recent votes correct" : "recent votes wrong" };
  }
}

function modernAIVote({ price, votes, trendStrength, volatilityRatio, returns, latestReturn, kalman }) {
  const k = (kalman || new KalmanPriceAgent()).update(price);
  const bayes = bayesianEnsemble([...(votes || []), { score: k.score, weight: 0.2 }]);
  const regime = new RegimeAgent().update({ trendStrength, volatilityRatio });
  const anomaly = anomalyCheck(returns, latestReturn);
  const score = anomaly.anomaly || regime.pause ? 0 : clamp(0.7 * bayes.score + 0.3 * regime.score, -1, 1);
  return { score, kalman: k, bayes, regime, anomaly, pause: anomaly.anomaly || regime.pause, reason: [k.reason, bayes.reason, regime.reason, anomaly.reason].join("; ") };
}

module.exports = { KalmanPriceAgent, bayesianEnsemble, RegimeAgent, anomalyCheck, conformalInterval, OnlineWeightLearner, modernAIVote, clamp };
