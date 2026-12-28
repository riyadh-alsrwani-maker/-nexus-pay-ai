"use strict";

// Fast scalping entries on closed one-minute gold candles. Like the momentum rule, a signal is only a question to
// the AI agent. The stop, target, spread limit and candle trailing are the ones every other trade uses.
// Rule ideas adapted from the Apache-2.0 "scalping-strategy" skill of SKE-Labs/agent-trading-skills; the numbers are
// this project's own. Seven rules were tested on July to November 2026 prices of a gold token (PAXG), after the spread.
// A small target with a quick exit lost money for six of them, and the seventh had too few trades to judge. These two
// kept a positive average in both halves with a wider spread, an entry one minute late and the stop 20% nearer or
// further. The averages are small, and bitcoin failed, so the rules are for gold only and still unproven.
const ATR_BARS = 14, VOLUME_BARS = 60, LEVEL_BARS = 60, MIN_BARS = 62, MAX_GAP_SECONDS = 300;
const BODY_ATR = 1.5, VOLUME_RATIO = 2, END_SHARE = 0.2, WICK_SHARE = 0.5;

const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;
const averageRange = (candles, end) => mean(candles.slice(end - ATR_BARS, end).map((bar, i) => {
    const before = candles[end - ATR_BARS + i - 1].close;
    return Math.max(bar.high, before) - Math.min(bar.low, before);
}));
const flip = ({ time, open, high, low, close, volume }) => ({ time, open: -open, high: -low, low: -high, close: -close, volume });

// Each rule is written for the buy side and returns the price at which its idea has failed, or null.
const RULES = Object.freeze({
    // One large candle on double volume that closes near its high.
    powerCandle(candles, volumeRatio) {
        const last = candles.at(-1), before = averageRange(candles, candles.length - 1);
        return last.close - last.open > BODY_ATR * before && last.high - last.close < END_SHARE * (last.high - last.low) &&
            volumeRatio > VOLUME_RATIO ? last.open : null;
    },
    // The hour's low is pierced, and a long wick shows that it was refused.
    levelReject(candles) {
        const last = candles.at(-1), level = Math.min(...candles.slice(-1 - LEVEL_BARS, -1).map(bar => bar.low));
        return last.close > last.open && last.low < level && last.close > level &&
            last.open - last.low >= WICK_SHARE * (last.high - last.low) ? last.low : null;
    }
});

// Every rule that fires on the last closed candle, in the shape of a momentum signal. candles: oldest first.
function scalpSignals(candles) {
    const n = candles.length;
    if (n < MIN_BARS || candles.slice(-22).some((bar, i, used) => i && bar.time - used[i - 1].time > MAX_GAP_SECONDS)) return [];
    const atr = averageRange(candles, n), usual = mean(candles.slice(-VOLUME_BARS).map(bar => bar.volume));
    if (!(atr > 0) || !(usual > 0)) return [];
    const last = candles[n - 1], volumeRatio = last.volume / usual, mirrored = candles.map(flip);
    return Object.entries(RULES).flatMap(([rule, failsAt]) => [["buy", candles, 1], ["sell", mirrored, -1]].flatMap(([side, bars, sign]) => {
        const level = failsAt(bars, volumeRatio);
        return level === null ? [] : [{ rule, side, atr, level: sign * level, moveAtr: Math.abs(last.close - last.open) / atr, volumeRatio }];
    }));
}

module.exports = { scalpSignals };
