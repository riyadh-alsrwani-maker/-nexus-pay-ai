"use strict";

const { indicators, TRIGGERS } = require("./strategyLab");

// An EMA starts from its first bar, so a short window gives different averages. Against a warmed-up series, 100 bars
// reported about 60% false EMA 20/50 crosses, 200 bars about 3% and 300 bars none. Below 200 the cross is unknown (null).
const MIN_BARS = 100, CROSS_BARS = 200, MAX_BARS = 300;

// The authenticated feed checks closure and freshness against the sender's clock.
// Count traded bars, without interpolating prices over market closures.
function analyzeMt5(candles) {
    if (!Array.isArray(candles) || candles.length < MIN_BARS || candles.length > MAX_BARS) {
        throw new RangeError("Expected 100 to 300 H1 candles");
    }
    let previous = 0;
    for (const bar of candles) {
        const { time, open, high, low, close, volume } = bar ?? {};
        if (!Number.isSafeInteger(time) || time <= previous ||
            ![open, high, low, close, volume].every(Number.isFinite) ||
            low <= 0 || low > Math.min(open, close) || high < Math.max(open, close) || volume < 0) {
            throw new RangeError("Invalid H1 candle");
        }
        previous = time;
    }
    const x = indicators(candles), i = candles.length - 1;
    const rsi = x.rsi[i], atr = x.atr[i];
    if (![rsi, atr, x.e20[i], x.e50[i]].every(Number.isFinite)) throw new RangeError("Invalid H1 indicators");
    const close = x.closes[i], prev = x.closes[i-1];
    const prior = candles.slice(-21, -1);
    const channel = close > Math.max(...prior.map(c => c.high)) ? 1 :
        close < Math.min(...prior.map(c => c.low)) ? -1 : 0;
    function bands(end) {
        const window = x.closes.slice(end - 19, end + 1);
        const anchor = window[0];
        const mid = anchor + window.reduce((sum, c) => sum + (c - anchor), 0) / window.length;
        const width = 2 * Math.sqrt(window.reduce((sum,c) => sum + (c-mid)**2, 0) / 20);
        return { lower: mid - width, upper: mid + width };
    }
    const before = bands(i-1), current = bands(i);
    const inside = close > current.lower && close < current.upper;
    const reentry = !inside ? 0 : prev < before.lower ? 1 : prev > before.upper ? -1 : 0;
    const trend = j => Math.sign(x.e20[j] - x.e50[j]);
    const pullback = trend(i) !== trend(i-1) ? 0 :
        trend(i) > 0 && prev <= x.e20[i-1] && close > x.e20[i] ? 1 :
        trend(i) < 0 && prev >= x.e20[i-1] && close < x.e20[i] ? -1 : 0;
    return {
        rsi, atr, channel, reentry, pullback,
        breakout: TRIGGERS.breakout.at(x, i),
        cross: candles.length < CROSS_BARS ? null : TRIGGERS.cross.at(x, i),
        bounce: TRIGGERS.bounce.at(x, i)
    };
}

module.exports = { analyzeMt5 };
