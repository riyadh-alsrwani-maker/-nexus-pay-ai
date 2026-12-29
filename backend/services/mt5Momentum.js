"use strict";

// Instant momentum on closed one-minute candles: a fast move, measured against normal volatility, that
// breaks the recent range on raised activity and in the direction of the last hour.
// Rule ideas adapted from the Apache-2.0 "momentum-trading", "scalping-strategy" and "breakout-trading"
// skills of SKE-Labs/agent-trading-skills. The numbers below are this project's own choices.
// Tested on July to November 2026 one-minute prices: profitable before costs, about break-even or losing after
// the spread. It is not a proven strategy, which is why a real account stays locked until a demo account passes mt5Readiness.js.
// It decides nothing by itself: a signal is a question to the AI agent (mt5DemoAgent.js).
const { highRiskPlan } = require("./mt5HighRisk");

const RULE = Object.freeze({
    moveBars: 5,        // length of the burst
    moveAtr: 2,         // the burst must cover this many average candle ranges
    rangeBars: 20,      // range that has to be broken, before the burst's last candle
    bufferAtr: 0.1,     // how far beyond the range the candle must close
    atrBars: 14,
    volumeRatio: 1.5,   // burst volume per candle against the median of the hour; 0 = off
    trendBars: 60,      // the close must be on the right side of this average; 0 = off
    stopAtr: 2,         // stop distance
    reward: 3,          // target as a multiple of the stop distance plus costs
    maxCostShare: 0.1   // the spread may use at most this share of the stop distance
});
const MIN_BARS = 61, MAX_GAP_SECONDS = 300;

const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;
function median(list) {
    const sorted = [...list].sort((a, b) => a - b), half = sorted.length >> 1;
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

// candles: closed bars, oldest first. Returns null, or the direction with the numbers behind it.
function momentumSignal(candles, rule = RULE) {
    const n = candles.length, last = candles[n - 1];
    if (n < MIN_BARS) return null;
    const used = candles.slice(n - rule.rangeBars - 2);
    // Prices that jump over a market break are a gap, not momentum.
    if (used.some((bar, i) => i && bar.time - used[i - 1].time > MAX_GAP_SECONDS)) return null;
    let ranges = 0;
    for (let i = n - rule.atrBars; i < n; i++) {
        const { high, low } = candles[i], before = candles[i - 1].close;
        ranges += Math.max(high, before) - Math.min(low, before);
    }
    const atr = ranges / rule.atrBars;
    if (!(atr > 0)) return null;
    const move = last.close - candles[n - 1 - rule.moveBars].close, direction = Math.sign(move);
    if (!direction || Math.abs(move) < rule.moveAtr * atr || direction * (last.close - last.open) <= 0) return null;
    const range = candles.slice(n - 1 - rule.rangeBars, n - 1);
    const level = direction > 0 ? Math.max(...range.map(bar => bar.high)) : Math.min(...range.map(bar => bar.low));
    if (direction * (last.close - level) < rule.bufferAtr * atr) return null;
    const usual = median(candles.slice(n - 60).map(bar => bar.volume));
    const volumeRatio = usual > 0 ? mean(candles.slice(n - rule.moveBars).map(bar => bar.volume)) / usual : 0;
    if (volumeRatio < rule.volumeRatio) return null;
    if (rule.trendBars && direction * (last.close - mean(candles.slice(n - rule.trendBars).map(bar => bar.close))) <= 0) return null;
    return { side: direction > 0 ? "buy" : "sell", atr, level, moveAtr: Math.abs(move) / atr, volumeRatio };
}

// Prices for an entry at the current quote. Null when the spread is too large a share of the stop distance.
function pricedPlan({ side, atr }, quote, rule = RULE) {
    const direction = side === "buy" ? 1 : -1, spread = quote.ask - quote.bid;
    const entry = direction > 0 ? quote.ask : quote.bid, distance = rule.stopAtr * atr;
    if (!(distance > 0) || spread > rule.maxCostShare * distance) return null;
    return { side, referencePrice: entry, stopLoss: entry - direction * distance,
        takeProfit: entry + direction * (rule.reward * (distance + spread) + spread) };
}
// The same for a momentum signal. Null as well when the move has already failed.
// signal.fixed: a high-risk demo trade, with its stop and target in dollars.
function momentumPlan(signal, quote, rule = RULE) {
    const direction = signal.side === "buy" ? 1 : -1;
    if (direction * ((quote.bid + quote.ask) / 2 - signal.level) <= 0) return null;
    return signal.fixed ? highRiskPlan(signal.side, quote, signal.fixed) : pricedPlan(signal, quote, rule);
}

module.exports = { momentumSignal, momentumPlan, pricedPlan, RULE, MIN_BARS };
