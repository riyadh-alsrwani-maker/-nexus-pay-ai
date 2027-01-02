"use strict";
/**
 * Nexus Grid AI — trading agents (paper trading only).
 * Original implementation inspired by the concepts in the user's videos:
 * grid tracker, buy/sell baskets, session killzones, spread filter, panel.
 * Improvements over a plain grid: regime detection (no blind buy+sell in a
 * trend), ATR-adaptive grid step, capped lot progression, basket trailing
 * lock, daily-loss + drawdown kill switch, and an explainable decision log.
 */

const { SkillRegistry, clamp } = require("./skills");

const DEFAULT_CONFIG = {
  symbol: "XAUUSD",
  contractSize: 100,          // 1 lot XAUUSD = 100 oz
  startingBalance: 10000,
  baseLot: 0.01,
  lotMultiplier: 1.15,        // gentle progression, NOT martingale x2
  maxLotPerTrade: 0.13,
  maxOpenTrades: 12,
  maxTotalLots: 0.75,
  gridStepAtrFactor: 0.35,    // step = max(minGridStep, ATR * factor)
  minGridStep: 1.2,           // in price units ($1.20 on gold)
  basketTargetMoney: 50,      // close a side basket at +$50
  basketStopMoney: 250,       // hard basket stop at -$250
  basketTrailStart: 30,       // start trailing lock after +$30 peak
  basketTrailGiveback: 0.35,  // close if peak gives back 35%
  cycleTargetMoney: 5000,     // "Grid target" from the video
  dailyLossLimitPct: 3,
  maxDrawdownPct: 10,
  maxSpreadPrice: 0.45,       // reject entries when spread > $0.45
  sessionsUtc: [[7, 11], [13, 17]], // London + New York killzones (UTC)
  enforceSessions: true,
  emaFast: 20,
  emaSlow: 50,
  atrPeriod: 14,
  highVolAtrPct: 0.0025,      // ATR/price above this = pause new entries
  // Professor council + trading skills (can be disabled as a whole)
  useProfessors: true,
  councilBlockThreshold: 0.45, // |councilScore| beyond this blocks the opposed side
  professorWeights: { physics: 0.30, math: 0.30, chart: 0.25, candle: 0.15 },
  skillWeight: 0.35,           // share of council vote from active skills
  enabledSkills: null,         // null = all skills in the registry
};

function ema(values, period) {
  if (!values.length) return null;
  const k = 2 / (period + 1);
  let out = values[0];
  for (let i = 1; i < values.length; i++) out = values[i] * k + out * (1 - k);
  return out;
}

function atr(candles, period) {
  if (candles.length < 2) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], p = candles[i - 1];
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  const slice = trs.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

/** Agent 1 — market regime: trend / range / high-volatility. */
class RegimeAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "RegimeAgent"; }
  analyze(candles) {
    const closes = candles.map(c => c.close);
    const price = closes[closes.length - 1];
    const fast = ema(closes, this.cfg.emaFast);
    const slow = ema(closes, this.cfg.emaSlow);
    const a = atr(candles, this.cfg.atrPeriod);
    if (fast == null || slow == null || a == null)
      return { regime: "WARMUP", allowedSides: [], atr: a, confidence: 0 };
    const atrPct = a / price;
    const gap = (fast - slow) / price;
    if (atrPct > this.cfg.highVolAtrPct)
      return { regime: "HIGH_VOLATILITY", allowedSides: [], atr: a, confidence: 0.9, fast, slow };
    if (gap > 0.0006) return { regime: "TREND_UP", allowedSides: ["buy"], atr: a, confidence: Math.min(1, gap / 0.002), fast, slow };
    if (gap < -0.0006) return { regime: "TREND_DOWN", allowedSides: ["sell"], atr: a, confidence: Math.min(1, -gap / 0.002), fast, slow };
    return { regime: "RANGE", allowedSides: ["buy", "sell"], atr: a, confidence: 0.7, fast, slow };
  }
}

/** Agent 2 — session / killzone filter. */
class SessionAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "SessionAgent"; }
  check(date) {
    if (!this.cfg.enforceSessions) return { ok: true, session: "ALL" };
    const h = date.getUTCHours();
    const names = ["LONDON", "NEW_YORK"];
    for (let i = 0; i < this.cfg.sessionsUtc.length; i++) {
      const [s, e] = this.cfg.sessionsUtc[i];
      if (h >= s && h < e) return { ok: true, session: names[i] || "SESSION" };
    }
    return { ok: false, session: "OFF_SESSION" };
  }
}

/** Agent 3 — spread guard. */
class SpreadAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "SpreadAgent"; }
  check(spread) { return { ok: spread <= this.cfg.maxSpreadPrice, spread }; }
}

/** Agent 4 — risk: drawdown, daily loss, exposure caps, kill switch. */
class RiskAgent {
  constructor(cfg) {
    this.cfg = cfg; this.name = "RiskAgent";
    this.peakEquity = cfg.startingBalance;
    this.dayKey = null; this.dayStartBalance = cfg.startingBalance;
    this.halted = false; this.haltReason = null;
  }
  check({ balance, equity, openTrades, totalLots, date }) {
    const key = date.toISOString().slice(0, 10);
    if (key !== this.dayKey) { this.dayKey = key; this.dayStartBalance = balance; }
    this.peakEquity = Math.max(this.peakEquity, equity);
    const drawdownPct = this.peakEquity > 0 ? (this.peakEquity - equity) / this.peakEquity * 100 : 0;
    const dailyLossPct = this.dayStartBalance > 0 ? (this.dayStartBalance - equity) / this.dayStartBalance * 100 : 0;
    const reasons = [];
    if (drawdownPct >= this.cfg.maxDrawdownPct) reasons.push("MAX_DRAWDOWN");
    if (dailyLossPct >= this.cfg.dailyLossLimitPct) reasons.push("DAILY_LOSS_LIMIT");
    if (openTrades >= this.cfg.maxOpenTrades) reasons.push("MAX_OPEN_TRADES");
    if (totalLots >= this.cfg.maxTotalLots) reasons.push("MAX_TOTAL_LOTS");
    if (reasons.includes("MAX_DRAWDOWN") || reasons.includes("DAILY_LOSS_LIMIT")) {
      this.halted = true; this.haltReason = reasons[0];
    }
    return { ok: !this.halted && reasons.length === 0, halted: this.halted, reasons, drawdownPct, dailyLossPct };
  }
  reset() { this.halted = false; this.haltReason = null; }
}

/** Paper broker — execution agent. No real orders are ever sent. */
class PaperBroker {
  constructor(cfg) {
    this.cfg = cfg; this.name = "ExecutionAgent(paper)";
    this.balance = cfg.startingBalance;
    this.positions = []; this.closed = []; this.seq = 0;
  }
  pnl(pos, price) {
    const dir = pos.side === "buy" ? 1 : -1;
    return (price - pos.entry) * dir * pos.lots * this.cfg.contractSize;
  }
  floating(price) { return this.positions.reduce((s, p) => s + this.pnl(p, price), 0); }
  equity(price) { return this.balance + this.floating(price); }
  totalLots() { return this.positions.reduce((s, p) => s + p.lots, 0); }
  open(side, lots, price, spread, date, reason) {
    const entry = side === "buy" ? price + spread / 2 : price - spread / 2;
    const pos = { id: ++this.seq, side, lots: Math.max(0.01, +lots.toFixed(2)), entry, openedAt: date.toISOString(), reason };
    this.positions.push(pos);
    return pos;
  }
  close(pos, price, date, reason) {
    const exit = pos.side === "buy" ? price : price;
    const profit = this.pnl(pos, exit);
    this.balance += profit;
    this.positions = this.positions.filter(p => p.id !== pos.id);
    const record = { ...pos, exit, closedAt: date.toISOString(), profit: +profit.toFixed(2), closeReason: reason };
    this.closed.push(record);
    return record;
  }
  closeSide(side, price, date, reason) {
    return this.positions.filter(p => p.side === side).map(p => this.close(p, price, date, reason));
  }
  closeAll(price, date, reason) {
    return [...this.positions].map(p => this.close(p, price, date, reason));
  }
}

/** Agent 5 — grid logic per side basket. */
class GridAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "GridAgent"; this.peakBasket = { buy: 0, sell: 0 }; }
  step(atrValue, stepMultiplier = 1) {
    return Math.max(this.cfg.minGridStep, (atrValue || 0) * this.cfg.gridStepAtrFactor) *
      Math.max(1, stepMultiplier || 1);
  }
  nextLot(countInBasket) {
    return Math.min(this.cfg.maxLotPerTrade, this.cfg.baseLot * Math.pow(this.cfg.lotMultiplier, countInBasket));
  }
  shouldAdd(side, positions, price, atrValue, stepMultiplier = 1) {
    const basket = positions.filter(p => p.side === side);
    if (!basket.length) return { add: true, reason: "INITIAL_ENTRY" };
    const step = this.step(atrValue, stepMultiplier);
    if (side === "buy") {
      const lowest = Math.min(...basket.map(p => p.entry));
      return price <= lowest - step ? { add: true, reason: "GRID_ADD_BUY" } : { add: false, reason: "WAIT_GRID_STEP" };
    }
    const highest = Math.max(...basket.map(p => p.entry));
    return price >= highest + step ? { add: true, reason: "GRID_ADD_SELL" } : { add: false, reason: "WAIT_GRID_STEP" };
  }
  basketExit(side, basketPnl) {
    this.peakBasket[side] = Math.max(this.peakBasket[side], basketPnl);
    if (basketPnl >= this.cfg.basketTargetMoney) return "BASKET_TARGET";
    if (basketPnl <= -this.cfg.basketStopMoney) return "BASKET_STOP";
    const peak = this.peakBasket[side];
    if (peak >= this.cfg.basketTrailStart && basketPnl <= peak * (1 - this.cfg.basketTrailGiveback))
      return "BASKET_TRAILING_LOCK";
    return null;
  }
  resetPeak(side) { this.peakBasket[side] = 0; }
}

/** Agent 6 — analyst: metrics + plain-language guardrail advice. */
class AnalystAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "AnalystAgent"; }
  report(broker, price) {
    const wins = broker.closed.filter(t => t.profit > 0);
    const losses = broker.closed.filter(t => t.profit <= 0);
    const grossWin = wins.reduce((s, t) => s + t.profit, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.profit, 0));
    return {
      balance: +broker.balance.toFixed(2),
      equity: +broker.equity(price).toFixed(2),
      floatingPnl: +broker.floating(price).toFixed(2),
      closedTrades: broker.closed.length,
      openTrades: broker.positions.length,
      winRatePct: broker.closed.length ? +(wins.length / broker.closed.length * 100).toFixed(1) : 0,
      profitFactor: grossLoss > 0 ? +(grossWin / grossLoss).toFixed(2) : (grossWin > 0 ? Infinity : 0),
      realizedPnl: +broker.closed.reduce((s, t) => s + t.profit, 0).toFixed(2),
    };
  }
}

/**
 * Professor agents — three specialist "minds" that re-study the chart on
 * every tick before any grid entry. Original, rule-based, explainable.
 * Each returns a score in [-1,1] (positive = bullish) plus its raw measures.
 * They can only block entries, widen grid steps, or shrink lots — never
 * increase risk beyond config.
 */
const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const stdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };

/** أستاذ الفيزياء — price as a moving body: velocity, acceleration,
 *  kinetic energy, and the spring force pulling price back to equilibrium. */
class PhysicsProfessorAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "PhysicsProfessorAgent"; this.last = null; }
  analyze(candles, atrValue) {
    const closes = candles.map(c => c.close);
    const price = closes[closes.length - 1];
    const a = atrValue || atr(candles, this.cfg.atrPeriod) || 0;
    if (closes.length < 12 || !a || price == null)
      return (this.last = { score: 0, label: "WARMUP", velocity: 0, acceleration: 0, energy: 0, spring: 0 });
    const vel = end => (closes[end] - closes[end - 5]) / (5 * a); // ATRs per bar
    const velocity = vel(closes.length - 1);
    const acceleration = velocity - vel(closes.length - 6);
    const energy = Math.sqrt(velocity ** 2 + (2 * acceleration) ** 2); // kinetic strength
    const slow = ema(closes, this.cfg.emaSlow);
    const spring = (price - slow) / a; // + stretched above equilibrium
    // Momentum pushes score with motion; a stretched spring pulls it back.
    const score = clamp(Math.tanh(2.2 * velocity + 3.0 * acceleration - 0.45 * Math.tanh(spring / 2.5)));
    let label = "CALM";
    if (spring > 2.5) label = "SPRING_STRETCHED_UP";
    else if (spring < -2.5) label = "SPRING_STRETCHED_DOWN";
    else if (velocity > 0.15 && acceleration > 0.05) label = "ACCELERATING_UP";
    else if (velocity < -0.15 && acceleration < -0.05) label = "ACCELERATING_DOWN";
    else if (Math.abs(velocity) > 0.15 && Math.sign(acceleration) !== Math.sign(velocity)) label = "DECELERATING";
    else if (Math.abs(velocity) > 0.15) label = velocity > 0 ? "MOVING_UP" : "MOVING_DOWN";
    return (this.last = { score, label, velocity, acceleration, energy, spring });
  }
  /** Strong acceleration against a side vetoes adding to that side. */
  veto(side, result = this.last) {
    if (!result) return false;
    if (side === "buy") return result.acceleration < -0.05 && result.velocity < -0.2;
    if (side === "sell") return result.acceleration > 0.05 && result.velocity > 0.2;
    return false;
  }
}

/** أستاذ الرياضيات — regression, z-score, variance-ratio persistence,
 *  continuation-vs-reversion probability, and a size scale that only shrinks. */
class MathProfessorAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "MathProfessorAgent"; this.last = null; }
  analyze(candles, atrValue) {
    const closes = candles.map(c => c.close).slice(-30);
    const price = closes[closes.length - 1];
    const a = atrValue || atr(candles, this.cfg.atrPeriod) || stdev(closes) || 1;
    if (closes.length < 15)
      return (this.last = { score: 0, label: "WARMUP", slope: 0, slopeScore: 0, r2: 0, zScore: 0, persistence: 0.5, continuationProb: 0.5, reversionProb: 0.5, edge: 0, lotScale: 0.5 });
    const n = closes.length, xs = closes.map((_, i) => i);
    const mx = mean(xs), my = mean(closes);
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (closes[i] - my); sxx += (xs[i] - mx) ** 2; syy += (closes[i] - my) ** 2; }
    const slope = sxx ? sxy / sxx : 0;                       // price units per bar
    const r2 = sxx && syy ? Math.min(1, (sxy ** 2) / (sxx * syy)) : 0;
    const slopeScore = Math.tanh(3 * slope / a);
    const sd = stdev(closes) || a;
    const zScore = (price - my) / sd;
    // Variance ratio VR(5): >1 persistent/trending, <1 mean-reverting.
    const d1 = [], d5 = [];
    for (let i = 1; i < n; i++) d1.push(closes[i] - closes[i - 1]);
    for (let i = 5; i < n; i++) d5.push(closes[i] - closes[i - 5]);
    const vr = stdev(d1) > 0 ? (stdev(d5) ** 2) / (5 * stdev(d1) ** 2) : 1;
    const persistence = clamp(0.5 + (vr - 1) * 0.5, 0, 1);  // Hurst-style, 0.5 = random walk
    const contLogit = 2 * slopeScore * r2 + (persistence - 0.5) * 2 - Math.abs(zScore) * 0.25;
    const continuationProb = 1 / (1 + Math.exp(-contLogit * Math.sign(slopeScore || 1) * Math.abs(slopeScore) - (persistence - 0.5)));
    const reversionProb = clamp(Math.abs(zScore) / 3, 0, 1) * (1 - persistence + 0.3);
    const edge = clamp(0.55 * r2 + 0.45 * Math.abs(slopeScore) * persistence, 0, 1);
    const score = clamp(slopeScore * (0.4 + 0.6 * r2) - Math.tanh(zScore / 2) * 0.3 * (1 - persistence));
    const lotScale = Math.min(1, 0.4 + 0.6 * edge);          // weak edge -> smaller, never bigger
    let label = "NOISE";
    if (Math.abs(zScore) > 2 && persistence < 0.45) label = "MEAN_REVERTING";
    else if (slopeScore > 0.3 && r2 > 0.4) label = "TRENDING_UP";
    else if (slopeScore < -0.3 && r2 > 0.4) label = "TRENDING_DOWN";
    else if (persistence > 0.65) label = "PERSISTENT";
    else if (persistence < 0.35) label = "ANTI_PERSISTENT";
    return (this.last = { score, label, slope, slopeScore, r2, zScore, varianceRatio: vr,
      persistence, continuationProb, reversionProb: clamp(reversionProb, 0, 1), edge, lotScale });
  }
}

/** قارئ الشارت — market structure (HH/HL vs LH/LL), support/resistance,
 *  last-candle rejection wicks, breakout vs rejection. */
class ChartReaderAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "ChartReaderAgent"; this.last = null; }
  swings(candles) {
    const highs = [], lows = [];
    for (let i = 2; i < candles.length - 2; i++) {
      const c = candles[i];
      if (c.high > candles[i-1].high && c.high > candles[i-2].high && c.high >= candles[i+1].high && c.high >= candles[i+2].high)
        highs.push({ i, price: c.high });
      if (c.low < candles[i-1].low && c.low < candles[i-2].low && c.low <= candles[i+1].low && c.low <= candles[i+2].low)
        lows.push({ i, price: c.low });
    }
    return { highs, lows };
  }
  analyze(candles, atrValue) {
    const a = atrValue || atr(candles, this.cfg.atrPeriod) || 1;
    const last = candles[candles.length - 1];
    if (!last || candles.length < 15)
      return (this.last = { score: 0, label: "WARMUP", state: "WARMUP", structure: "UNKNOWN", support: null, resistance: null });
    const price = last.close;
    const { highs, lows } = this.swings(candles.slice(-80));
    const h = highs.slice(-2), l = lows.slice(-2);
    let structure = "RANGE", structScore = 0;
    if (h.length === 2 && l.length === 2) {
      if (h[1].price > h[0].price && l[1].price > l[0].price) { structure = "HH_HL"; structScore = 0.7; }
      else if (h[1].price < h[0].price && l[1].price < l[0].price) { structure = "LH_LL"; structScore = -0.7; }
      else if (h[1].price > h[0].price || l[1].price > l[0].price) { structure = "SHIFTING_UP"; structScore = 0.3; }
      else if (h[1].price < h[0].price || l[1].price < l[0].price) { structure = "SHIFTING_DOWN"; structScore = -0.3; }
    }
    const resLevels = highs.map(s => s.price).filter(p => p > price);
    const supLevels = lows.map(s => s.price).filter(p => p < price);
    const resistance = resLevels.length ? Math.min(...resLevels) : null;
    const support = supLevels.length ? Math.max(...supLevels) : null;
    // Breakout: close beyond a swing level formed before the last 3 bars,
    // while the previous close was still inside.
    const prev = candles[candles.length - 2];
    const priorRes = highs.length ? Math.max(...highs.map(s => s.price)) : null;
    const priorSup = lows.length ? Math.min(...lows.map(s => s.price)) : null;
    let state = "INSIDE_RANGE", breakScore = 0;
    if (priorRes != null && price > priorRes + 0.1 * a && prev && prev.close <= priorRes + 0.1 * a) {
      state = "BREAKOUT_UP"; breakScore = 0.6;
    } else if (priorSup != null && price < priorSup - 0.1 * a && prev && prev.close >= priorSup - 0.1 * a) {
      state = "BREAKOUT_DOWN"; breakScore = -0.6;
    }
    // Rejection wicks on the last candle.
    const body = Math.abs(last.close - last.open) || a * 0.01;
    const upperWick = last.high - Math.max(last.open, last.close);
    const lowerWick = Math.min(last.open, last.close) - last.low;
    let wickScore = 0;
    if (lowerWick > 2 * body && last.close > last.open) { wickScore = 0.35; if (state === "INSIDE_RANGE") state = "REJECTION_DOWN_WICK"; }
    if (upperWick > 2 * body && last.close < last.open) { wickScore = -0.35; if (state === "INSIDE_RANGE") state = "REJECTION_UP_WICK"; }
    // Proximity to support favours buyers, to resistance favours sellers (range logic).
    let levelScore = 0;
    if (support != null && price - support < 0.5 * a) levelScore += 0.2;
    if (resistance != null && resistance - price < 0.5 * a) levelScore -= 0.2;
    const score = clamp(structScore * 0.6 + breakScore * 0.5 + wickScore + levelScore);
    const label = state !== "INSIDE_RANGE" ? state : structure;
    return (this.last = { score, label, state, structure, support, resistance, upperWick, lowerWick });
  }
}


/**
 * خبير الشموع — M1 candlestick expert. Reads the last closed candle(s) for
 * engulfing, hammer / shooting star, doji, wick rejection and strong-body
 * continuation, but never trades a pattern in isolation: the raw pattern
 * strength is scaled by context (EMA trend, prior move, proximity to
 * support/resistance, relative volume when the feed provides it). A doji or
 * a weak pattern without confirming context scores ~0. Score in [-1,1]
 * (positive = bullish), with confidence, pattern name and an Arabic/English
 * reason. It has no veto of its own: at weight 0.15 it can only tip the
 * council, and blocking still happens solely through the council threshold.
 */
const CANDLE_PATTERN_AR = {
  BULLISH_ENGULFING: "ابتلاع صاعد", BEARISH_ENGULFING: "ابتلاع هابط",
  HAMMER: "مطرقة", SHOOTING_STAR: "شهاب (نجمة ساقطة)", DOJI: "دوجي",
  BULLISH_WICK_REJECTION: "رفض ذيل سفلي", BEARISH_WICK_REJECTION: "رفض ذيل علوي",
  STRONG_BULLISH_BODY: "جسم صاعد قوي", STRONG_BEARISH_BODY: "جسم هابط قوي",
  NONE: "لا نمط واضح", WARMUP: "بيانات غير كافية",
};
const CANDLE_PATTERN_EN = {
  BULLISH_ENGULFING: "bullish engulfing", BEARISH_ENGULFING: "bearish engulfing",
  HAMMER: "hammer", SHOOTING_STAR: "shooting star", DOJI: "doji",
  BULLISH_WICK_REJECTION: "lower-wick rejection", BEARISH_WICK_REJECTION: "upper-wick rejection",
  STRONG_BULLISH_BODY: "strong bullish body", STRONG_BEARISH_BODY: "strong bearish body",
  NONE: "no clear pattern", WARMUP: "insufficient data",
};

class CandleExpertAgent {
  constructor(cfg) { this.cfg = cfg; this.name = "CandleExpertAgent"; this.last = null; }

  /** Nearest support/resistance from swing points before the last candle. */
  _levels(candles, price) {
    const prior = candles.slice(0, -1).slice(-80);
    const highs = [], lows = [];
    for (let i = 2; i < prior.length - 2; i++) {
      const c = prior[i];
      if (c.high > prior[i-1].high && c.high > prior[i-2].high && c.high >= prior[i+1].high && c.high >= prior[i+2].high)
        highs.push(c.high);
      if (c.low < prior[i-1].low && c.low < prior[i-2].low && c.low <= prior[i+1].low && c.low <= prior[i+2].low)
        lows.push(c.low);
    }
    const res = highs.filter(v => v > price), sup = lows.filter(v => v < price);
    return {
      resistance: res.length ? Math.min(...res)
        : (prior.length ? Math.max(...prior.map(c => c.high)) : null),
      support: sup.length ? Math.max(...sup)
        : (prior.length ? Math.min(...prior.map(c => c.low)) : null),
    };
  }

  analyze(candles, atrValue, ctx = {}) {
    const valid = Array.isArray(candles) ? candles.filter(c => c &&
      [c.open, c.high, c.low, c.close].every(Number.isFinite) && c.high >= c.low) : [];
    const last = valid[valid.length - 1], prev = valid[valid.length - 2];
    const warmup = { score: 0, confidence: 0, pattern: "WARMUP", label: "WARMUP",
      direction: "NEUTRAL", mode: "NEUTRAL", contextConfirmed: false, contextScore: 0,
      relativeVolume: null, support: null, resistance: null,
      reasonAr: "بيانات شموع غير كافية، لا إشارة", reasonEn: "insufficient candle data, no signal" };
    warmup.reason = `${warmup.reasonAr} / ${warmup.reasonEn}`;
    if (!last || !prev || valid.length < 3) return (this.last = warmup);

    const a = atrValue || atr(valid, this.cfg.atrPeriod) || (last.high - last.low) || 1;
    const range = Math.max(last.high - last.low, a * 0.01);
    const body = Math.abs(last.close - last.open);
    const bodyRatio = body / range;
    const upperWick = last.high - Math.max(last.open, last.close);
    const lowerWick = Math.min(last.open, last.close) - last.low;
    const upperRatio = upperWick / range, lowerRatio = lowerWick / range;
    const closeLoc = (last.close - last.low) / range; // 1 = closed at the high
    const dirSign = Math.sign(last.close - last.open);
    const prevBody = Math.abs(prev.close - prev.open);
    const rangeAtr = range / a;

    // ---- Context: EMA trend, prior move, support/resistance, volume ----
    const closes = valid.map(c => c.close);
    const emaFast = ema(closes, this.cfg.emaFast), emaSlow = ema(closes, this.cfg.emaSlow);
    const trendGapAtr = (emaFast - emaSlow) / a;
    const trend = trendGapAtr > 0.08 ? "UP" : trendGapAtr < -0.08 ? "DOWN" : "FLAT";
    const trendSign = trend === "UP" ? 1 : trend === "DOWN" ? -1 : 0;
    const priorRef = closes[Math.max(0, closes.length - 7)];
    const priorMoveAtr = (prev.close - priorRef) / a; // move into the pattern
    const own = this._levels(valid, last.close);
    const support = Number.isFinite(ctx.support) ? ctx.support : own.support;
    const resistance = Number.isFinite(ctx.resistance) ? ctx.resistance : own.resistance;
    const nearSupport = support != null && last.low <= support + 0.6 * a && last.close >= support - 0.25 * a;
    const nearResistance = resistance != null && last.high >= resistance - 0.6 * a && last.close <= resistance + 0.25 * a;
    const volOf = c => [c.volume, c.tickVolume, c.vol].find(Number.isFinite);
    const lastVol = volOf(last);
    const priorVols = valid.slice(0, -1).slice(-20).map(volOf).filter(v => Number.isFinite(v) && v > 0);
    const relativeVolume = Number.isFinite(lastVol) && priorVols.length >= 3
      ? lastVol / mean(priorVols) : null;
    const volFactor = relativeVolume == null ? 1
      : clamp(0.8 + 0.2 * relativeVolume, 0.8, 1.2);

    // ---- Pattern detection (strongest first) ----
    let pattern = "NONE", dir = 0, base = 0, reversalPattern = false;
    const bullEngulf = prev.close < prev.open && dirSign > 0 &&
      last.open <= prev.close && last.close >= prev.open && bodyRatio >= 0.45;
    const bearEngulf = prev.close > prev.open && dirSign < 0 &&
      last.open >= prev.close && last.close <= prev.open && bodyRatio >= 0.45;
    if (bullEngulf || bearEngulf) {
      dir = bullEngulf ? 1 : -1; reversalPattern = true;
      pattern = dir > 0 ? "BULLISH_ENGULFING" : "BEARISH_ENGULFING";
      const engulfRatio = prevBody > 0 ? Math.min(2, body / prevBody) : 1;
      base = clamp(0.55 + 0.25 * bodyRatio + 0.1 * (engulfRatio - 1), 0.5, 0.9);
    } else if (bodyRatio <= 0.35 && lowerRatio >= 0.55 && lowerWick >= 2 * Math.max(body, range * 0.02) && upperRatio <= 0.2) {
      pattern = "HAMMER"; dir = 1; reversalPattern = true;
      base = clamp(0.45 + 0.4 * lowerRatio, 0.5, 0.8);
    } else if (bodyRatio <= 0.35 && upperRatio >= 0.55 && upperWick >= 2 * Math.max(body, range * 0.02) && lowerRatio <= 0.2) {
      pattern = "SHOOTING_STAR"; dir = -1; reversalPattern = true;
      base = clamp(0.45 + 0.4 * upperRatio, 0.5, 0.8);
    } else if (bodyRatio <= 0.1 && rangeAtr >= 0.3) {
      pattern = "DOJI"; // direction decided by context only, capped tiny
      if (nearResistance && priorMoveAtr > 0.8) dir = -1;
      else if (nearSupport && priorMoveAtr < -0.8) dir = 1;
      base = dir ? 0.12 : 0;
    } else if (lowerRatio >= 0.45 && lowerWick >= 1.8 * Math.max(body, range * 0.02) && closeLoc >= 0.55) {
      pattern = "BULLISH_WICK_REJECTION"; dir = 1; reversalPattern = true;
      base = clamp(0.35 + 0.45 * lowerRatio, 0.4, 0.7);
    } else if (upperRatio >= 0.45 && upperWick >= 1.8 * Math.max(body, range * 0.02) && closeLoc <= 0.45) {
      pattern = "BEARISH_WICK_REJECTION"; dir = -1; reversalPattern = true;
      base = clamp(0.35 + 0.45 * upperRatio, 0.4, 0.7);
    } else if (bodyRatio >= 0.7 && rangeAtr >= 0.7 && dirSign !== 0 &&
               (dirSign > 0 ? closeLoc >= 0.8 : closeLoc <= 0.2)) {
      dir = dirSign;
      pattern = dir > 0 ? "STRONG_BULLISH_BODY" : "STRONG_BEARISH_BODY";
      base = clamp(0.4 + 0.35 * bodyRatio + 0.1 * Math.min(1, rangeAtr - 0.7), 0.5, 0.8);
    }

    // ---- Context scoring: an isolated pattern keeps only ~35% strength ----
    let contextScore = 0;
    const ctxAr = [], ctxEn = [];
    if (dir !== 0 && pattern !== "DOJI") {
      if (trendSign === dir) { contextScore += 0.25; ctxAr.push("اتجاه EMA موافق"); ctxEn.push("EMA trend aligned"); }
      else if (trendSign === -dir) { contextScore -= 0.15; ctxAr.push("اتجاه EMA معاكس"); ctxEn.push("EMA trend opposed"); }
      const favLevel = dir > 0 ? nearSupport : nearResistance;
      const advLevel = dir > 0 ? nearResistance : nearSupport;
      if (favLevel) {
        contextScore += 0.3;
        ctxAr.push(dir > 0 ? "قرب دعم" : "قرب مقاومة");
        ctxEn.push(dir > 0 ? "near support" : "near resistance");
      } else if (advLevel) {
        contextScore -= 0.25;
        ctxAr.push(dir > 0 ? "يصطدم بمقاومة" : "يصطدم بدعم");
        ctxEn.push(dir > 0 ? "into resistance" : "into support");
      }
      const priorWith = Math.sign(priorMoveAtr) === dir && Math.abs(priorMoveAtr) > 0.8;
      const priorAgainst = Math.sign(priorMoveAtr) === -dir && Math.abs(priorMoveAtr) > 0.8;
      if (reversalPattern && priorAgainst) {
        contextScore += 0.2; ctxAr.push("بعد حركة معاكسة (انعكاس محتمل)"); ctxEn.push("after opposing move (reversal setup)");
      } else if (!reversalPattern && priorWith) {
        // Continuation counts fully only with the EMA trend behind it.
        contextScore += trendSign === dir ? 0.2 : 0.05;
        ctxAr.push("استمرار لحركة سابقة"); ctxEn.push("continuation of prior move");
      } else if (reversalPattern && priorWith && !favLevel) {
        contextScore -= 0.1; ctxAr.push("ضد زخم سابق بلا مستوى"); ctxEn.push("against prior momentum, no level");
      }
      if ((trendSign === dir || favLevel) &&
          ((dir > 0 && last.close > emaFast && prev.close <= emaFast) ||
           (dir < 0 && last.close < emaFast && prev.close >= emaFast))) {
        contextScore += 0.1; ctxAr.push("استعاد EMA السريع"); ctxEn.push("reclaimed fast EMA");
      }
    }
    const contextConfirmed = contextScore >= 0.35;
    const mode = dir === 0 ? "NEUTRAL"
      : (Math.sign(priorMoveAtr) === -dir && Math.abs(priorMoveAtr) > 0.8) ? "REVERSAL"
      : (Math.sign(priorMoveAtr) === dir && Math.abs(priorMoveAtr) > 0.8) ? "CONTINUATION"
      : "NEUTRAL";

    let score = 0, confidence = 0;
    if (pattern === "DOJI") {
      score = dir * base; // <= 0.12, and 0 without level + prior-move context
      confidence = dir ? 0.2 : 0.05;
    } else if (dir !== 0) {
      const multiplier = clamp(0.35 + contextScore, 0.15, 1.05);
      score = clamp(dir * Math.min(0.92, base * multiplier * volFactor));
      confidence = clamp(Math.abs(score) * (relativeVolume == null ? 0.9 : 1), 0, 0.95);
    } else {
      // Weak / no pattern: near zero by construction, whatever the body.
      score = clamp(dirSign * bodyRatio * 0.05, -0.05, 0.05);
      confidence = 0.05;
    }
    if (relativeVolume != null && dir !== 0 && pattern !== "DOJI") {
      ctxAr.push(`حجم نسبي ${relativeVolume.toFixed(2)}`);
      ctxEn.push(`relative volume ${relativeVolume.toFixed(2)}`);
    }
    const noCtxAr = pattern === "DOJI" || dir === 0
      ? "بلا سياق مؤكد، إشارة مهملة" : "سياق غير مؤكد، قوة مخفّضة";
    const noCtxEn = pattern === "DOJI" || dir === 0
      ? "no confirming context, signal ignored" : "unconfirmed context, strength reduced";
    const reasonAr = `${CANDLE_PATTERN_AR[pattern]}${ctxAr.length ? " — " + ctxAr.join("، ") : " — " + noCtxAr}`;
    const reasonEn = `${CANDLE_PATTERN_EN[pattern]}${ctxEn.length ? " — " + ctxEn.join(", ") : " — " + noCtxEn}`;
    return (this.last = {
      score, confidence, pattern, label: pattern,
      direction: dir > 0 ? "BULLISH" : dir < 0 ? "BEARISH" : "NEUTRAL",
      mode, reason: `${reasonAr} / ${reasonEn}`, reasonAr, reasonEn,
      bodyRatio, upperWickRatio: upperRatio, lowerWickRatio: lowerRatio,
      rangeAtr, relativeVolume, support, resistance, nearSupport, nearResistance,
      emaFast, emaSlow, trend, priorMoveAtr, contextScore, contextConfirmed,
    });
  }
}

/** مجلس الأساتذة — weighted vote of the professors + candle expert + skills.
 *  Powers: block a side, widen grid step (>=1), shrink lots (<=1). */
class ProfessorCouncil {
  constructor(cfg) {
    this.cfg = cfg; this.name = "ProfessorCouncil";
    this.physics = new PhysicsProfessorAgent(cfg);
    this.math = new MathProfessorAgent(cfg);
    this.chart = new ChartReaderAgent(cfg);
    this.candle = new CandleExpertAgent(cfg);
    this.skills = new SkillRegistry(cfg.enabledSkills);
    this.last = null;
  }
  analyze(candles, atrValue, ctx = {}) {
    const physics = this.physics.analyze(candles, atrValue);
    const math = this.math.analyze(candles, atrValue);
    const chart = this.chart.analyze(candles, atrValue);
    const candle = this.candle.analyze(candles, atrValue,
      { support: chart.support, resistance: chart.resistance });
    const w = this.cfg.professorWeights || { physics: 0.30, math: 0.30, chart: 0.25, candle: 0.15 };
    const wCandle = w.candle ?? 0; // explicit legacy weights keep candle out
    const wSum = (w.physics + w.math + w.chart + wCandle) || 1;
    const profScore = (physics.score * w.physics + math.score * w.math +
      chart.score * w.chart + candle.score * wCandle) / wSum;
    // Skills see professor output; GridRecovery also sees a provisional score.
    const skillCtx = { candles, physics, math, chart, candle, councilScore: profScore, ...ctx };
    const skills = this.skills.evaluateAll(skillCtx);
    const hasVote = skills.results.some(r => r.active && r.weight > 0);
    const sw = hasVote ? (this.cfg.skillWeight ?? 0.35) : 0;
    const councilScore = clamp(profScore * (1 - sw) + skills.vote * sw);
    const gridStepMultiplier = Math.max(1,
      physics.energy > 1.5 ? Math.min(2.5, 1 + (physics.energy - 1.5) * 0.5) : 1,
      skills.stepMultiplier);
    const lotScale = Math.min(1, math.lotScale, skills.lotScale);
    const verdict = councilScore > 0.45 ? "BULLISH" : councilScore < -0.45 ? "BEARISH"
      : councilScore > 0.15 ? "LEAN_BULLISH" : councilScore < -0.15 ? "LEAN_BEARISH" : "NEUTRAL";
    return (this.last = {
      councilScore, verdict, physics, math, chart, candle,
      weights: { physics: w.physics / wSum, math: w.math / wSum,
        chart: w.chart / wSum, candle: wCandle / wSum },
      skills: skills.results, activeSkills: skills.active, skillVote: skills.vote,
      gridStepMultiplier, lotScale,
    });
  }
  allowSide(side, result = this.last) {
    if (!result) return true;
    const t = this.cfg.councilBlockThreshold ?? 0.45;
    if (this.physics.veto(side, result.physics)) return false;
    if (side === "buy") return result.councilScore > -t;
    if (side === "sell") return result.councilScore < t;
    return true;
  }
}

/** Orchestrator — runs all agents each tick, logs every decision. */
class TradingOrchestrator {
  constructor(config = {}) {
    this.cfg = { ...DEFAULT_CONFIG, ...config };
    this.regime = new RegimeAgent(this.cfg);
    this.session = new SessionAgent(this.cfg);
    this.spreadAgent = new SpreadAgent(this.cfg);
    this.risk = new RiskAgent(this.cfg);
    this.grid = new GridAgent(this.cfg);
    this.broker = new PaperBroker(this.cfg);
    this.analyst = new AnalystAgent(this.cfg);
    this.council = new ProfessorCouncil(this.cfg);
    this.candles = [];
    this.log = [];
    this.cycles = 0;
    this.cycleStartBalance = this.cfg.startingBalance;
  }
  _log(date, agent, action, detail) {
    this.log.push({ at: date.toISOString(), agent, action, detail });
    if (this.log.length > 500) this.log.shift();
  }
  /** tick: { date: Date, price, spread, candle?: {open,high,low,close} } */
  onTick({ date = new Date(), price, spread = 0.25, candle }) {
    if (candle) { this.candles.push(candle); if (this.candles.length > 300) this.candles.shift(); }
    const events = [];

    // 1) Basket exits first — always, even off-session.
    for (const side of ["buy", "sell"]) {
      const basket = this.broker.positions.filter(p => p.side === side);
      if (!basket.length) continue;
      const pnl = basket.reduce((s, p) => s + this.broker.pnl(p, price), 0);
      const exit = this.grid.basketExit(side, pnl);
      if (exit) {
        const closed = this.broker.closeSide(side, price, date, exit);
        this.grid.resetPeak(side);
        events.push({ type: "CLOSE_BASKET", side, reason: exit, profit: +closed.reduce((s, t) => s + t.profit, 0).toFixed(2) });
        this._log(date, "GridAgent", "CLOSE_BASKET", `${side} ${exit}`);
      }
    }

    // 2) Cycle target ("Grid target $5,000" in the video) -> bank & restart.
    if (this.broker.balance - this.cycleStartBalance >= this.cfg.cycleTargetMoney) {
      this.broker.closeAll(price, date, "CYCLE_TARGET");
      this.cycles++; this.cycleStartBalance = this.broker.balance;
      events.push({ type: "CYCLE_COMPLETE", cycles: this.cycles });
      this._log(date, "RiskAgent", "CYCLE_COMPLETE", `cycle ${this.cycles} banked`);
    }

    // 3) Risk gate — kill switch closes everything.
    const risk = this.risk.check({
      balance: this.broker.balance, equity: this.broker.equity(price),
      openTrades: this.broker.positions.length, totalLots: this.broker.totalLots(), date,
    });
    if (risk.halted && this.broker.positions.length) {
      this.broker.closeAll(price, date, "KILL_SWITCH:" + this.risk.haltReason);
      events.push({ type: "KILL_SWITCH", reason: this.risk.haltReason });
      this._log(date, "RiskAgent", "KILL_SWITCH", this.risk.haltReason);
    }
    if (!risk.ok) return { events, decision: "NO_TRADE", reasons: risk.reasons, risk };

    // 4) Session + spread gates.
    const sess = this.session.check(date);
    if (!sess.ok) return { events, decision: "NO_TRADE", reasons: ["OFF_SESSION"], session: sess };
    const spr = this.spreadAgent.check(spread);
    if (!spr.ok) return { events, decision: "NO_TRADE", reasons: ["SPREAD_TOO_WIDE"], spread: spr };

    // 5) Regime gate — the key upgrade over blind buy+sell grid.
    const reg = this.regime.analyze(this.candles);
    if (!reg.allowedSides.length)
      return { events, decision: "NO_TRADE", reasons: [reg.regime], regime: reg };

    // 6) Professor council + trading skills re-study the chart.
    let council = null;
    if (this.cfg.useProfessors) {
      const basketCtx = {};
      for (const side of ["buy", "sell"]) {
        const b = this.broker.positions.filter(p => p.side === side);
        basketCtx[side] = { trades: b.length,
          pnl: b.reduce((sum, p) => sum + this.broker.pnl(p, price), 0),
          peak: this.grid.peakBasket[side] };
      }
      council = this.council.analyze(this.candles, reg.atr,
        { baskets: basketCtx, sessionOk: sess.ok, sessionName: sess.session,
          trailStart: this.cfg.basketTrailStart });
      this._log(date, "ProfessorCouncil", council.verdict,
        `score=${council.councilScore.toFixed(2)} physics=${council.physics.label} ` +
        `math=${council.math.label} chart=${council.chart.label} ` +
        `candle=${council.candle.pattern}:${council.candle.score.toFixed(2)} ` +
        `skills=[${council.activeSkills.join(",")}] stepX=${council.gridStepMultiplier.toFixed(2)} ` +
        `lotX=${council.lotScale.toFixed(2)}`);
    }

    // 7) Grid entries for allowed sides (council may veto a side).
    for (const side of reg.allowedSides) {
      if (this.broker.positions.length >= this.cfg.maxOpenTrades) break;
      if (council && !this.council.allowSide(side, council)) {
        this._log(date, "ProfessorCouncil", "BLOCK_ENTRY",
          `${side} blocked, council=${council.councilScore.toFixed(2)}`);
        continue;
      }
      const basket = this.broker.positions.filter(p => p.side === side);
      const { add, reason } = this.grid.shouldAdd(side, this.broker.positions, price, reg.atr,
        council ? council.gridStepMultiplier : 1);
      if (!add) continue;
      const lots = this.grid.nextLot(basket.length) * (council ? council.lotScale : 1);
      if (this.broker.totalLots() + lots > this.cfg.maxTotalLots) continue;
      const pos = this.broker.open(side, lots, price, spread, date, reason);
      events.push({ type: "OPEN", side, lots: pos.lots, entry: pos.entry, reason, regime: reg.regime });
      this._log(date, "GridAgent", "OPEN", `${side} ${pos.lots} @ ${pos.entry.toFixed(2)} (${reg.regime})`);
    }
    return { events, decision: events.some(e => e.type === "OPEN") ? "TRADED" : "WAIT", regime: reg, session: sess, risk, council };
  }
  status(price) {
    const buy = this.broker.positions.filter(p => p.side === "buy");
    const sell = this.broker.positions.filter(p => p.side === "sell");
    const sidePnl = list => +list.reduce((s, p) => s + this.broker.pnl(p, price), 0).toFixed(2);
    return {
      symbol: this.cfg.symbol, price,
      gridNetPnl: +(this.broker.balance - this.cfg.startingBalance + this.broker.floating(price)).toFixed(2),
      cycleProgress: +(this.broker.balance - this.cycleStartBalance).toFixed(2),
      cycleTarget: this.cfg.cycleTargetMoney, cycles: this.cycles,
      openLots: +this.broker.totalLots().toFixed(2),
      openTrades: this.broker.positions.length,
      buyGrid: { trades: buy.length, lots: +buy.reduce((s, p) => s + p.lots, 0).toFixed(2), pnl: sidePnl(buy) },
      sellGrid: { trades: sell.length, lots: +sell.reduce((s, p) => s + p.lots, 0).toFixed(2), pnl: sidePnl(sell) },
      halted: this.risk.halted,
      professors: this.cfg.useProfessors
        ? (this.council.last || this.council.analyze(this.candles, null, {}))
        : null,
      activeSkills: this.cfg.useProfessors && this.council.last ? this.council.last.activeSkills : [],
      ...this.analyst.report(this.broker, price),
      positions: this.broker.positions,
    };
  }
}

module.exports = { DEFAULT_CONFIG, RegimeAgent, SessionAgent, SpreadAgent, RiskAgent, GridAgent, PaperBroker, AnalystAgent, PhysicsProfessorAgent, MathProfessorAgent, ChartReaderAgent, CandleExpertAgent, ProfessorCouncil, TradingOrchestrator, ema, atr };
