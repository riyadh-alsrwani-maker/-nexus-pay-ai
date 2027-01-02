"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { ProStrategyAgents, BankRiskAgent, backtestProStrategies, indicators } =
  require("../services/tradingBrain/proStrategies");
const { createTradingBrain } = require("../services/tradingBrain");

function trendCandles(n = 160, drift = 0.6) {
  const out = []; let p = 2600;
  for (let i = 0; i < n; i++) {
    p += drift + Math.sin(i / 4) * 0.4;
    out.push({ date: new Date(Date.UTC(2027, 0, 4, 14, i % 60)),
      open: p - drift / 2, high: p + 0.8, low: p - 0.8, close: p, volume: 100 + i });
  }
  return out;
}

test("pro strategies vote with all ten concepts plus professors/candles", () => {
  const r = new ProStrategyAgents().analyze(trendCandles(), { professorScore: 0.6, candleScore: 0.4 });
  assert.equal(r.ok, true);
  const names = r.votes.map((v) => v.name);
  for (const n of ["MarketStructure", "LiquiditySweep", "BreakoutRetest", "EmaTrend", "Vwap",
    "Rsi", "Macd", "Bollinger", "Fibonacci", "SmaTrend", "Stochastic", "AtrVolatility",
    "AdxTrendStrength", "Ichimoku", "PivotPoints", "Volume", "SupportResistance",
    "Session", "Professors", "CandleExpert"])
    assert.ok(names.includes(n), n);
  assert.ok(r.score > 0, `uptrend score=${r.score}`);
  assert.match(r.disclaimer, /Not bank-approved/);
});

test("downtrend scores negative and short data is rejected honestly", () => {
  const r = new ProStrategyAgents().analyze(trendCandles(160, -0.6));
  assert.ok(r.score < 0);
  assert.equal(new ProStrategyAgents().analyze(trendCandles(10)).ok, false);
});

test("indicators are sane", () => {
  const c = trendCandles().map((x) => x.close);
  assert.ok(indicators.rsi(c) > 50);
  assert.ok(indicators.bollinger(c).upper > indicators.bollinger(c).lower);
  assert.equal(indicators.sessionAt(new Date(Date.UTC(2027, 0, 4, 8))).name, "LONDON");
  assert.equal(indicators.sessionAt(new Date(Date.UTC(2027, 0, 4, 15))).name, "NEW_YORK");
  assert.equal(indicators.fibonacci(trendCandles()).levels.length, 5);
});

test("bank risk: sizing, daily loss, drawdown, diversification, no martingale", () => {
  const risk = new BankRiskAgent();
  assert.equal(risk.positionSize({ equity: 10000, stopDistance: 5 }).ok, true);
  assert.equal(risk.positionSize({ equity: 40, stopDistance: 50 }).ok, false);
  assert.equal(risk.check({ equity: 9700, dayStartEquity: 10000, peakEquity: 10000 }).allowed, false);
  assert.ok(risk.check({ equity: 9000, peakEquity: 10000 }).reasons.includes("max_drawdown_limit"));
  assert.ok(risk.check({ equity: 10000, symbolExposurePct: 80 }).reasons.includes("symbol_concentration_limit"));
  assert.ok(risk.check({ equity: 10000, lotMultiplier: 2 }).reasons.includes("martingale_like_multiplier_blocked"));
  assert.equal(risk.check({ equity: 10000, dayStartEquity: 10000, peakEquity: 10000 }).allowed, true);
});

test("honest backtest reports costs and no guarantee", () => {
  const bt = backtestProStrategies(trendCandles(300), { spread: 0.3 });
  assert.ok(bt.trades > 0);
  assert.equal(bt.spreadCostIncluded, 0.3);
  assert.match(bt.note, /do not guarantee/);
});

test("trading brain exposes pro strategies and bank risk, still paper-only", () => {
  const brain = createTradingBrain({ enforceSessions: false });
  assert.ok(brain.proStrategies);
  assert.ok(brain.bankRisk);
  assert.equal(brain.status(2650).liveTradingEnabled, false);
});
