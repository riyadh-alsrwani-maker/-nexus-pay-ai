"use strict";

// The entries of the high-risk demo mode for gold. highRiskEntries lists them all, the best tested first, and ends with
// quickBreak: a close beyond the last five minutes in the direction of the last hour. It is there so that the mode trades
// often, about every quarter of an hour. On 2026 gold prices it lost 24 cents a trade at 0.01 lot after the spread.
//
// Two extra gold entries for the high-risk demo mode (mt5HighRisk.js), on closed one-minute candles, 8:00 to 14:00 in
// New York. Ideas adapted from the Apache-2.0 "candlestick-patterns" and "vwap-trading" skills of
// SKE-Labs/agent-trading-skills; the numbers are this project's own.
// Seven such ideas were tested on 2026 gold, each with 69 combinations of stop, target and hours, after the spread and
// 5 cents of slippage. Only these two ended above zero both on January to August, where they were chosen, and on
// September to December: 169 and 22 dollars, and 26 and 103, at 0.01 lot with a 5 dollar stop and a 15 dollar target.
// Two of seven can be luck, so they are unproven. Left out, because they lost in one period or both: sweep, gap return,
// band squeeze, pullback and stochastic.
const { momentumSignal, RULE } = require("./mt5Momentum");
const { scalpSignals } = require("./mt5Scalp");

const QUICK = Object.freeze({ ...RULE, moveBars: 2, moveAtr: 0.5, rangeBars: 5, bufferAtr: 0, volumeRatio: 0 });
const FIXED = Object.freeze({ stop: 5, target: 15 });
const FROM_HOUR = 8, TO_HOUR = 14;
const MIN_BARS = 70, MAX_GAP_SECONDS = 300, ATR_BARS = 14;
const newYork = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });

const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;
const lowest = bars => Math.min(...bars.map(bar => bar.low));
const flip = ({ time, open, high, low, close, volume }) => ({ time, open: -open, high: -low, low: -high, close: -close, volume });
function averageRange(bars) {
    return mean(bars.slice(-ATR_BARS).map((bar, i, used) => {
        const before = i ? used[i - 1].close : bars[bars.length - ATR_BARS - 1].close;
        return Math.max(bar.high, before) - Math.min(bar.low, before);
    }));
}
function inHours(time) {
    const hour = Number(newYork.format(new Date(time * 1000)));
    return hour >= FROM_HOUR && hour < TO_HOUR;
}

// Each rule is written for the buy side and returns the price at which its idea has failed, or null.
const RULES = Object.freeze({
    // A large candle swallows the one before it at the bottom of the last half hour.
    engulfing(bars, atr) {
        const [previous, last] = bars.slice(-2), low = lowest([previous, last]);
        return previous.close < previous.open && last.open <= previous.close && last.close > previous.open &&
            last.close - last.open > atr && low <= lowest(bars.slice(-30)) ? low : null;
    },
    // Above the volume-weighted average for ten candles, then a dip to it that is bought.
    vwapBounce(bars) {
        const last = bars.at(-1), total = bars.reduce((sum, bar) => sum + bar.volume, 0);
        const vwap = bars.reduce((sum, bar) => sum + bar.volume * (bar.high + bar.low + bar.close) / 3, 0) / total;
        return last.low <= vwap && last.close > vwap && last.close > last.open &&
            bars.slice(-11, -1).every(bar => bar.close > vwap) ? last.low : null;
    }
});

// Every rule that fires on the last closed candle, in the shape of a momentum signal with its own stop and target.
// candles: oldest first, times in UTC.
function highRiskSignals(candles) {
    if (candles.length < MIN_BARS) return [];
    const bars = candles.slice(-MIN_BARS), last = bars.at(-1);
    if (bars.slice(-22).some((bar, i, used) => i && bar.time - used[i - 1].time > MAX_GAP_SECONDS)) return [];
    const atr = averageRange(bars), usual = mean(bars.slice(-60).map(bar => bar.volume));
    if (!(atr > 0) || !(usual > 0)) return [];
    const mirrored = bars.map(flip);
    const found = Object.entries(RULES).flatMap(([rule, failsAt]) => [["buy", bars, 1], ["sell", mirrored, -1]].flatMap(([side, view, sign]) => {
        const level = failsAt(view, atr);
        return level === null ? [] : [{ rule, side, atr, level: sign * level, moveAtr: Math.abs(last.close - last.open) / atr,
            volumeRatio: last.volume / usual, fixed: FIXED }];
    }));
    return found.length && inHours(last.time) ? found : [];
}

// The entry of the paced mode: always against the move of the last three minutes, so there is one at almost every minute.
// It exists to trade often, not because it earns. Of 14 such rules, chosen on July 2023 to June 2025, it lost the least.
// On gold from July 2025 to December 2026, a 1 dollar stop and a 3 dollar target lost 17 to 18 cents a trade at 0.01 lot after the spread and
// 5 cents of slippage: about 40 dollars a day at a pace of five minutes (217 trades), 70 at two minutes (404).
const PACE_BARS = 3;
function paceSignal(candles) {
    if (candles.length < ATR_BARS + 1) return null;
    const last = candles.at(-1), used = candles.slice(-PACE_BARS - 1), move = last.close - used[0].close;
    if (!move || used.some((bar, i) => i && bar.time - used[i - 1].time > MAX_GAP_SECONDS)) return null;
    const atr = averageRange(candles), usual = mean(candles.slice(-60).map(bar => bar.volume)), side = move > 0 ? "sell" : "buy";
    return { rule: "pace", side, atr, level: side === "buy" ? -Infinity : Infinity, // no price makes it fail before it is sent
        moveAtr: atr > 0 ? Math.abs(move) / atr : 0, volumeRatio: usual > 0 ? last.volume / usual : 0 };
}

function highRiskEntries(candles) {
    const quick = momentumSignal(candles, QUICK);
    return [...highRiskSignals(candles), momentumSignal(candles), ...scalpSignals(candles), quick && { ...quick, rule: "quickBreak" }].filter(Boolean);
}

module.exports = { highRiskSignals, highRiskEntries, paceSignal };
