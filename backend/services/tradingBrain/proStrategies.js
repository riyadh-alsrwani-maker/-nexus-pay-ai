"use strict";
/**
 * Professional / institutional-style strategies (original implementation).
 *
 * These are widely-known, public-domain trading concepts — market structure,
 * liquidity sweeps, breakout/retest, EMA trend, VWAP, RSI, MACD, Bollinger
 * Bands, Fibonacci retracement, London/New York sessions — implemented from
 * scratch here. No proprietary bank or trader system is copied, and nothing
 * here is "bank approved" or guaranteed: every strategy only casts an
 * explainable vote in [-1, 1]. Risk gates (BankRiskAgent) can always veto.
 * Paper/simulation only; this module places no orders.
 */
const clamp = (v, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
const closes = (candles) => candles.map((c) => c.close);
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const stdev = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };

function emaSeries(values, period) {
  if (!values.length) return [];
  const k = 2 / (period + 1); const out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}
function rsi(values, period = 14) {
  if (values.length <= period) return 50;
  let gain = 0, loss = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}
function macd(values) {
  const fast = emaSeries(values, 12), slow = emaSeries(values, 26);
  const line = values.map((_, i) => fast[i] - slow[i]);
  const signal = emaSeries(line, 9);
  const i = values.length - 1;
  return { macd: line[i] || 0, signal: signal[i] || 0, histogram: (line[i] || 0) - (signal[i] || 0) };
}
function bollinger(values, period = 20, mult = 2) {
  const win = values.slice(-period); const mid = mean(win); const sd = stdev(win);
  return { mid, upper: mid + mult * sd, lower: mid - mult * sd, width: mid ? (2 * mult * sd) / mid : 0 };
}
function vwap(candles) {
  let pv = 0, vol = 0;
  for (const c of candles) {
    const v = Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 1;
    pv += ((c.high + c.low + c.close) / 3) * v; vol += v;
  }
  return vol ? pv / vol : (candles.at(-1)?.close ?? 0);
}
function swings(candles, lookback = 3) {
  const highs = [], lows = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const win = candles.slice(i - lookback, i + lookback + 1);
    if (candles[i].high === Math.max(...win.map((c) => c.high))) highs.push({ i, price: candles[i].high });
    if (candles[i].low === Math.min(...win.map((c) => c.low))) lows.push({ i, price: candles[i].low });
  }
  return { highs, lows };
}
function fibonacci(candles) {
  const win = candles.slice(-60);
  const hi = Math.max(...win.map((c) => c.high)), lo = Math.min(...win.map((c) => c.low));
  const range = hi - lo;
  return { high: hi, low: lo, levels: [0.236, 0.382, 0.5, 0.618, 0.786].map((r) => ({ ratio: r, price: hi - range * r })) };
}
function sessionAt(date = new Date()) {
  const h = date.getUTCHours();
  if (h >= 7 && h < 11) return { name: "LONDON", active: true };
  if (h >= 13 && h < 17) return { name: "NEW_YORK", active: true };
  if (h >= 11 && h < 13) return { name: "LONDON_NY_OVERLAP_PREP", active: false };
  return { name: "OFF_SESSION", active: false };
}


function sma(values, period) { return mean(values.slice(-period)); }
function stochastic(candles, period = 14) {
  const win = candles.slice(-period);
  const hi = Math.max(...win.map((c) => c.high)), lo = Math.min(...win.map((c) => c.low));
  const k = hi === lo ? 50 : ((candles.at(-1).close - lo) / (hi - lo)) * 100;
  return { k, d: k }; // %D smoothing needs history; %K drives the vote
}
function atr(candles, period = 14) {
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], prev = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev)));
  }
  return mean(trs.slice(-period));
}
function adx(candles, period = 14) {
  // Simplified Wilder-style trend strength in [0,100] + direction.
  let plus = 0, minus = 0, tr = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    if (i < 1) continue;
    const up = candles[i].high - candles[i - 1].high;
    const down = candles[i - 1].low - candles[i].low;
    if (up > down && up > 0) plus += up;
    if (down > up && down > 0) minus += down;
    tr += Math.max(candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close));
  }
  if (!tr) return { adx: 0, plusDI: 0, minusDI: 0 };
  const plusDI = (plus / tr) * 100, minusDI = (minus / tr) * 100;
  const dx = (plusDI + minusDI) ? Math.abs(plusDI - minusDI) / (plusDI + minusDI) * 100 : 0;
  return { adx: dx, plusDI, minusDI };
}
function ichimoku(candles) {
  const mid = (win) => (Math.max(...win.map((c) => c.high)) + Math.min(...win.map((c) => c.low))) / 2;
  const tenkan = mid(candles.slice(-9)), kijun = mid(candles.slice(-26));
  const senkouA = (tenkan + kijun) / 2, senkouB = mid(candles.slice(-52));
  return { tenkan, kijun, senkouA, senkouB, cloudTop: Math.max(senkouA, senkouB), cloudBottom: Math.min(senkouA, senkouB) };
}
function pivotPoints(candles) {
  const prev = candles.at(-2) || candles.at(-1);
  const p = (prev.high + prev.low + prev.close) / 3;
  return { pivot: p, r1: 2 * p - prev.low, s1: 2 * p - prev.high,
    r2: p + (prev.high - prev.low), s2: p - (prev.high - prev.low) };
}
function volumeSignal(candles) {
  const vols = candles.map((c) => (Number.isFinite(c.volume) ? c.volume : 0));
  const avg = mean(vols.slice(-20)) || 1;
  const ratio = (vols.at(-1) || 0) / avg;
  const dir = Math.sign(candles.at(-1).close - candles.at(-1).open);
  return { ratio, score: ratio > 1.3 ? dir * Math.min(1, (ratio - 1) ) : 0 };
}

function prevLowCalc(candles){ const l=swings(candles).lows; return l.at(-1)?.price ?? Math.min(...candles.slice(-30).map(c=>c.low)); }
function prevHighCalc(candles){ const h=swings(candles).highs; return h.at(-1)?.price ?? Math.max(...candles.slice(-30).map(c=>c.high)); }
const vote = (name, weight, score, reason, extra = {}) =>
  ({ name, weight, active: Math.abs(score) > 0.05, score: clamp(score), reason, ...extra });

class ProStrategyAgents {
  constructor(cfg = {}) { this.cfg = cfg; this.name = "ProStrategyAgents"; }
  analyze(candles = [], ctx = {}) {
    if (!Array.isArray(candles) || candles.length < 30)
      return { ok: false, reason: "need_at_least_30_candles", votes: [], score: 0, verdict: "NEUTRAL" };
    const c = closes(candles); const price = c.at(-1);
    const ema20 = emaSeries(c, 20).at(-1), ema50 = emaSeries(c, 50).at(-1);
    const r = rsi(c), m = macd(c), bb = bollinger(c), vw = vwap(candles.slice(-60));
    const sw = swings(candles), fib = fibonacci(candles);
    const sma20 = sma(c, 20), sma50 = sma(c, 50);
    const stoch = stochastic(candles), atrValue = atr(candles);
    const adxValue = adx(candles), ichi = ichimoku(candles);
    const piv = pivotPoints(candles), vol = volumeSignal(candles);
    const support = prevLowCalc(candles), resistance = prevHighCalc(candles);
    const session = sessionAt(ctx.date ? new Date(ctx.date) : new Date());
    const atrProxy = mean(candles.slice(-14).map((x) => x.high - x.low)) || price * 0.001;
    const lastHigh = sw.highs.at(-1)?.price, prevHigh = sw.highs.at(-2)?.price;
    const lastLow = sw.lows.at(-1)?.price, prevLow = sw.lows.at(-2)?.price;
    const structure = (lastHigh > prevHigh && lastLow > prevLow) ? 0.8
      : (lastHigh < prevHigh && lastLow < prevLow) ? -0.8 : 0;
    // Liquidity sweep: wick beyond prior swing, close back inside -> fade vote.
    const last = candles.at(-1);
    const sweepDown = prevLow != null && last.low < prevLow && last.close > prevLow;
    const sweepUp = prevHigh != null && last.high > prevHigh && last.close < prevHigh;
    const liquidity = sweepDown ? 0.7 : sweepUp ? -0.7 : 0;
    // Breakout + retest: close beyond swing, pullback holding near the level.
    const breakout = prevHigh != null && price > prevHigh && price - prevHigh < atrProxy ? 0.75
      : prevLow != null && price < prevLow && prevLow - price < atrProxy ? -0.75 : 0;
    const nearFib = fib.levels.reduce((best, l) =>
      Math.abs(price - l.price) < Math.abs(price - best.price) ? l : best, fib.levels[2]);
    const fibVote = Math.abs(price - nearFib.price) < atrProxy * 0.5
      ? (ema20 >= ema50 ? 0.45 : -0.45) : 0;
    const votes = [
      vote("MarketStructure", 1.2, structure, `HH/HL vs LH/LL structure=${structure}`),
      vote("LiquiditySweep", 1.0, liquidity, sweepDown ? "sell-side liquidity swept, close back above" : sweepUp ? "buy-side liquidity swept, close back below" : "no sweep"),
      vote("BreakoutRetest", 1.0, breakout, breakout ? "breakout holding near level (retest zone)" : "no fresh breakout/retest"),
      vote("EmaTrend", 1.1, clamp(((ema20 - ema50) / atrProxy) * 0.8 + (price > ema20 ? 0.2 : -0.2)), `EMA20=${ema20.toFixed(2)} EMA50=${ema50.toFixed(2)}`),
      vote("Vwap", 0.9, clamp(((price - vw) / atrProxy) * 0.7), `price vs VWAP=${vw.toFixed(2)}`),
      vote("Rsi", 0.7, r > 70 ? -0.6 : r < 30 ? 0.6 : clamp((r - 50) / 60), `RSI=${r.toFixed(1)}`),
      vote("Macd", 0.8, clamp(m.histogram / (atrProxy * 0.5)), `MACD hist=${m.histogram.toFixed(4)}`),
      vote("Bollinger", 0.7, price > bb.upper ? -0.55 : price < bb.lower ? 0.55 : clamp((price - bb.mid) / Math.max(bb.upper - bb.mid, 1e-9)) * 0.4,
        `BB width=${(bb.width * 100).toFixed(2)}%`),
      vote("Fibonacci", 0.6, fibVote, `nearest fib ${nearFib.ratio} @ ${nearFib.price.toFixed(2)}`),
      vote("SmaTrend", 0.9, clamp(((sma20 - sma50) / atrProxy) * 0.8 + (price > sma20 ? 0.2 : -0.2)), `SMA20=${sma20.toFixed(2)} SMA50=${sma50.toFixed(2)}`),
      vote("Stochastic", 0.7, stoch.k > 80 ? -0.55 : stoch.k < 20 ? 0.55 : clamp((stoch.k - 50) / 70), `Stoch %K=${stoch.k.toFixed(1)}`),
      vote("AtrVolatility", 0.5, atrValue > atrProxy * 1.8 ? 0 : clamp(structure || (ema20 >= ema50 ? 0.3 : -0.3)) * 0.6,
        `ATR=${atrValue.toFixed(3)}${atrValue > atrProxy * 1.8 ? " extreme volatility: stand aside" : ""}`),
      vote("AdxTrendStrength", 0.9, adxValue.adx < 20 ? 0 : clamp(Math.sign(adxValue.plusDI - adxValue.minusDI) * Math.min(1, adxValue.adx / 50)),
        `ADX=${adxValue.adx.toFixed(1)} +DI=${adxValue.plusDI.toFixed(1)} -DI=${adxValue.minusDI.toFixed(1)}`),
      vote("Ichimoku", 1.0, price > ichi.cloudTop ? 0.7 : price < ichi.cloudBottom ? -0.7 : clamp((ichi.tenkan - ichi.kijun) / atrProxy),
        `price vs cloud [${ichi.cloudBottom.toFixed(2)}, ${ichi.cloudTop.toFixed(2)}] tenkan/kijun=${ichi.tenkan.toFixed(2)}/${ichi.kijun.toFixed(2)}`),
      vote("PivotPoints", 0.6, clamp(((price - piv.pivot) / atrProxy) * 0.6), `pivot=${piv.pivot.toFixed(2)} R1=${piv.r1.toFixed(2)} S1=${piv.s1.toFixed(2)}`),
      vote("Volume", 0.7, vol.score, `volume ratio=${vol.ratio.toFixed(2)}x`),
      vote("SupportResistance", 1.0,
        Math.abs(price - support) < atrProxy * 0.5 ? 0.65 : Math.abs(price - resistance) < atrProxy * 0.5 ? -0.65 : 0,
        `support=${support?.toFixed(2)} resistance=${resistance?.toFixed(2)}`),
      vote("Session", 0.5, session.active ? clamp(structure || (ema20 >= ema50 ? 0.4 : -0.4)) : 0,
        `session=${session.name}`, { session: session.name }),
    ];
    // Council: pro votes + optional professor/candle scores from existing brain.
    const extras = [];
    if (Number.isFinite(ctx.professorScore)) extras.push(vote("Professors", 1.3, ctx.professorScore, "physics/math/chart council"));
    if (Number.isFinite(ctx.candleScore)) extras.push(vote("CandleExpert", 0.7, ctx.candleScore, "candle expert"));
    const all = [...votes, ...extras];
    const wSum = all.reduce((s, v) => s + (v.active ? v.weight : 0), 0) || 1;
    const score = clamp(all.reduce((s, v) => s + (v.active ? v.score * v.weight : 0), 0) / wSum);
    const verdict = score > 0.45 ? "BULLISH" : score < -0.45 ? "BEARISH"
      : score > 0.15 ? "LEAN_BULLISH" : score < -0.15 ? "LEAN_BEARISH" : "NEUTRAL";
    return { ok: true, score, verdict, votes: all, indicators: { ema20, ema50, sma20, sma50, rsi: r, macd: m, bollinger: bb, vwap: vw, fibonacci: fib, session, stochastic: stoch, atr: atrValue, adx: adxValue, ichimoku: ichi, pivots: piv, volume: vol, support, resistance },
      allowBuy: score > -0.45, allowSell: score < 0.45,
      disclaimer: "Public concepts, original code. Not bank-approved, no profit guarantee." };
  }
}

/** Institutional-style risk discipline. Can veto; never increases risk. */
class BankRiskAgent {
  constructor(cfg = {}) {
    this.cfg = { riskPerTradePct: 0.5, maxDailyLossPct: 2, maxDrawdownPct: 8,
      maxOpenPositions: 6, maxSymbolExposurePct: 40, maxLotMultiplier: 1.15, ...cfg };
    this.name = "BankRiskAgent";
  }
  positionSize({ equity, stopDistance, valuePerUnit = 1 } = {}) {
    if (!(equity > 0) || !(stopDistance > 0)) return { ok: false, reason: "invalid_inputs", lots: 0 };
    const riskMoney = equity * (this.cfg.riskPerTradePct / 100);
    const lots = Math.floor((riskMoney / (stopDistance * valuePerUnit)) * 100) / 100;
    return { ok: lots >= 0.01, lots: Math.max(0, lots), riskMoney,
      reason: lots >= 0.01 ? "sized_by_fixed_fractional_risk" : "equity_too_small_for_min_lot_at_this_risk" };
  }
  check({ equity, dayStartEquity, peakEquity, openPositions = 0, symbolExposurePct = 0, lotMultiplier = 1 } = {}) {
    const reasons = [];
    if (dayStartEquity > 0 && equity < dayStartEquity * (1 - this.cfg.maxDailyLossPct / 100)) reasons.push("daily_loss_limit");
    if (peakEquity > 0 && equity < peakEquity * (1 - this.cfg.maxDrawdownPct / 100)) reasons.push("max_drawdown_limit");
    if (openPositions >= this.cfg.maxOpenPositions) reasons.push("max_open_positions");
    if (symbolExposurePct > this.cfg.maxSymbolExposurePct) reasons.push("symbol_concentration_limit");
    if (lotMultiplier > this.cfg.maxLotMultiplier) reasons.push("martingale_like_multiplier_blocked");
    return { allowed: reasons.length === 0, halt: reasons.length > 0, reasons,
      policy: "fixed fractional sizing, daily loss cap, drawdown cap, diversification cap, no dangerous martingale" };
  }
}

/** Honest paper backtest on supplied candles with spread cost. No promises. */
function backtestProStrategies(candles = [], { spread = 0, threshold = 0.35, holdBars = 10 } = {}) {
  const agent = new ProStrategyAgents(); const trades = [];
  for (let i = 60; i < candles.length - holdBars; i += holdBars) {
    const r = agent.analyze(candles.slice(0, i + 1), { date: candles[i].date });
    if (!r.ok || Math.abs(r.score) < threshold) continue;
    const dir = Math.sign(r.score);
    const entry = candles[i].close + dir * spread / 2;
    const exit = candles[i + holdBars].close - dir * spread / 2;
    trades.push({ i, dir, pnl: dir * (exit - entry), score: r.score });
  }
  const wins = trades.filter((t) => t.pnl > 0), losses = trades.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  let equity = 0, peak = 0, maxDd = 0;
  for (const t of trades) { equity += t.pnl; peak = Math.max(peak, equity); maxDd = Math.max(maxDd, peak - equity); }
  return { trades: trades.length, winRate: trades.length ? wins.length / trades.length : 0,
    profitFactor: grossLoss ? grossWin / grossLoss : (grossWin ? Infinity : 0),
    netPnl: equity, maxDrawdownPoints: maxDd, spreadCostIncluded: spread,
    note: "Paper backtest on supplied data only. Past/simulated results do not guarantee future results; validate on Strategy Tester + demo first." };
}

module.exports = { ProStrategyAgents, BankRiskAgent, backtestProStrategies,
  indicators: { emaSeries, sma, rsi, macd, bollinger, vwap, swings, fibonacci, sessionAt, stochastic, atr, adx, ichimoku, pivotPoints, volumeSignal } };
