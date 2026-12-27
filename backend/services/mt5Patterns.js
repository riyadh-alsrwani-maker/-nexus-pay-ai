"use strict";

// Chart patterns from the owner's second reference video, on closed one-minute candles, for the paper comparison only.
// Nine patterns were tested on July to November 2026 prices with this project's stop, target, spread and trailing.
// Only these four kept a positive average in both halves and with the stop 20% nearer and further, each in one
// market. None of them was statistically strong, so they are candidates to watch, not proven rules.
// Each rule returns "buy", "sell" or null for the last candle.
const ATR_BARS = 14, SWING = 3, VWAP_BARS = 240, AVERAGE_BARS = 50;

const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;

function averageRange(bars) {
    if (bars.length <= ATR_BARS) return null;
    return mean(bars.slice(-ATR_BARS).map((bar, i) => {
        const before = bars[bars.length - ATR_BARS + i - 1].close;
        return Math.max(bar.high, before) - Math.min(bar.low, before);
    }));
}

// The same candles upside down, so every rule is written once, for the buy side.
const flip = bars => bars.map(({ open, high, low, close, volume }) => ({ open: -open, high: -low, low: -high, close: -close, volume }));

// The two newest confirmed swing prices, newest first. direction: 1 for highs, -1 for lows.
function swings(bars, key, direction) {
    const found = [];
    for (let i = bars.length - 2 - SWING; i >= SWING && found.length < 2; i--) {
        let isSwing = true;
        for (let k = 1; k <= SWING && isSwing; k++) {
            isSwing = direction * (bars[i][key] - bars[i - k][key]) > 0 && direction * (bars[i][key] - bars[i + k][key]) >= 0;
        }
        if (isSwing) found.push(bars[i][key]);
    }
    return found;
}

// The first close above the last swing high, with the last two highs and the last two lows both going one way.
// trend 1: rising swings, the trend goes on. trend -1: falling swings, the first break against the trend.
const swingBreak = trend => bars => {
    const [high, olderHigh] = swings(bars, "high", 1), [low, olderLow] = swings(bars, "low", -1);
    if (olderHigh === undefined || olderLow === undefined) return false;
    return trend * (high - olderHigh) > 0 && trend * (low - olderLow) > 0 && bars.at(-1).close > high && bars.at(-2).close <= high;
};

// A candle inside the one before it, then a close beyond both, on the right side of the average.
function insideBar(bars) {
    const [outer, inner, last] = bars.slice(-3);
    return inner.high <= outer.high && inner.low >= outer.low && last.close > outer.high &&
        last.close > mean(bars.slice(-AVERAGE_BARS).map(bar => bar.close));
}

// Two deviations below the volume-weighted average price of four hours, and turning up.
function vwapReturn(bars) {
    const used = bars.slice(-VWAP_BARS), last = used.at(-1), volume = used.reduce((sum, bar) => sum + bar.volume, 0);
    if (used.length < VWAP_BARS || !(volume > 0) || last.close <= last.open) return false;
    const typical = bar => (bar.high + bar.low + bar.close) / 3;
    const vwap = used.reduce((sum, bar) => sum + typical(bar) * bar.volume, 0) / volume;
    const deviation = Math.sqrt(used.reduce((sum, bar) => sum + (typical(bar) - vwap) ** 2 * bar.volume, 0) / volume);
    return last.close < vwap - 2 * deviation;
}

const RULES = Object.freeze({
    bitcoin: { vwapReturn },
    gold: { breakOfStructure: swingBreak(1), changeOfCharacter: swingBreak(-1), insideBar }
});

function patternSides(market, bars) {
    const atr = averageRange(bars);
    if (bars.length < AVERAGE_BARS || !(atr > 0)) return { atr: null, sides: {} };
    const mirrored = flip(bars);
    return { atr, sides: Object.fromEntries(Object.entries(RULES[market] ?? {}).map(([name, rule]) =>
        [name, rule(bars) ? "buy" : rule(mirrored) ? "sell" : null])) };
}

module.exports = { patternSides };
