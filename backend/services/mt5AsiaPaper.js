"use strict";

// Two ways out of the same Asia breakout, on paper only, so live prices can show which is better. It never sends an order.
// "asiaTarget": the bot's own, a target of 0.35 of the stop. "asiaTrail": the idea of a video (Humbled Trader, "Trend Join"):
// no target, the stop goes to the entry once the trade is one stop ahead, then follows the five-minute swings, and the
// trade ends at 22:51 broker time. The video also sells a third early, which 0.01 lot cannot do.
//
// Measured on one-minute gold after the spread and 5 cents of slippage, at 0.01 lot:
//   July 2023 to June 2025:     target 311 dollars, 78% won. Trail 673 dollars, 52% won.
//   July 2025 to December 2026: target 992 dollars, 80% won. Trail 1,588 dollars, 55% won.
// Each way skips a break while its own trade is open, as the bot does. The target may stay open over night, so the two
// can have different numbers of trades, here and in the measurement.
// Most of the trail's gain came in 2026, and simply closing at 22:51 earned about as much, so the swings themselves are
// unproven. MiracleMT5Setup cannot move a stop on the server's word yet, so real orders would need a new version of it.
const { brokerTime } = require("./mt5SessionBreakout");

const DAY = 86_400, MINUTE = 60, FIVE = 300;
const LAST_SECOND = (22 * 60 + 51) * MINUTE; // of the broker's day
const WAYS = Object.freeze(["asiaTarget", "asiaTrail"]);

// The low (for a buy) or high (for a sell) of a five-minute candle that two candles on each side did not reach,
// at the minute that completes the second one after it. Otherwise null.
function swing(bars, direction) {
    const last = bars.at(-1);
    if ((last.time + MINUTE) % FIVE) return null;
    const newest = Math.floor(last.time / FIVE), edges = [];
    for (let back = 4; back >= 0; back--) {
        const inside = bars.filter(bar => Math.floor(bar.time / FIVE) === newest - back);
        if (!inside.length) return null;
        edges.push(direction > 0 ? Math.min(...inside.map(bar => bar.low)) : -Math.max(...inside.map(bar => bar.high)));
    }
    return edges.every((edge, i) => i === 2 || edge > edges[2]) ? direction * edges[2] : null;
}

// Carries one paper trade over a closed candle. bars: the history that ends with this candle.
// The stop is checked first, so a candle that touches both ends is a loss. A moved stop counts from the next candle.
function carryAsia(trade, bar, bars) {
    const direction = trade.side === "buy" ? 1 : -1, add = direction > 0 ? 0 : trade.spread; // candles show the bid; a sell closes at the ask
    const first = bar.open + add, worst = direction > 0 ? bar.low : bar.high + add, best = direction > 0 ? bar.high : bar.low + add;
    const trails = trade.strategy === "asiaTrail";
    if (trails && brokerTime(bar.time) >= Math.floor(brokerTime(trade.opened) / DAY) * DAY + LAST_SECOND) return { exit: first };
    if (direction * (worst - trade.stop) <= 0) return { exit: direction * (first - trade.stop) <= 0 ? first : trade.stop };
    if (!trails) return direction * (best - trade.target) >= 0 ? { exit: trade.target } : { stop: trade.stop };
    const safe = direction * (trade.stop - trade.entry) >= 0;
    if (!safe && direction * (best - trade.entry) < trade.risk) return { stop: trade.stop };
    const start = safe ? trade.stop : trade.entry, found = swing(bars, direction), level = found === null ? start : found + add;
    return { stop: direction * (level - start) > 0 ? level : start };
}

module.exports = { WAYS, carryAsia, swing };
