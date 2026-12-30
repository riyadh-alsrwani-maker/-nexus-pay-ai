"use strict";

// High-risk gold scalping: a stop and a target at fixed dollar distances instead of distances that follow the market.
// At 0.01 lot (one ounce) one dollar of price is one dollar of result.
// Demo accounts only, off unless NEXUS_MT5_HIGH_RISK is set, for example "1:3".
// Tested on 2026 one-minute gold prices with the bot's own entries, after the spread and 5 cents of slippage: a 1 dollar
// stop lost 1130 dollars with a 3 dollar target and 1635 with 1.5. None of 192 combinations of stop, target, rest and
// trailing made money on January to August or on September to December. It is an experiment, not a product:
// customers never copy it, and its trades do not count towards opening a real account.
// The value "asia" trades the Asia range breakout of mt5SessionBreakout.js instead, alone.
// "every5:1:3" trades at a fixed pace instead: at most one trade every five (or two, or three) minutes, see paceSignal.
// "every5:5:10:4" also lets up to four of them be open at once; the terminal needs bot file 1.14 for that. On gold from July 2025
// to December 2026 one at a time lost 6 dollars a day, up to four 13, up to ten 16. The queue never opens a trade against an open one; before that rule the last two lost 25 and 40.
// "every5:5:10:4-10": the AI model chooses from 1 to 10 once an hour (mt5Crowd.js), and 4 counts without its answer. Bot file 1.15.
const TAG = "High risk";
const LIMITS = Object.freeze({ minStop: 1, maxStop: 10, minReward: 1.5, maxTarget: 50 }); // maxStop: the terminal's MaxLossAtStop
const MAX_SPREAD_SHARE = 0.3;   // of the stop
const MAX_DRIFT_SHARE = 0.25;   // of the stop, between pricing the order and sending it

// Null when the setting is empty.
function parseHighRisk(text) {
    if (!text) return null;
    if (text.trim() === "asia") return Object.freeze({ session: true });
    const match = /^(?:every([235]):)?(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)(?::([1-4])(?:-([2-9]|10))?)?$/.exec(text.trim()), stop = Number(match?.[2]), target = Number(match?.[3]);
    const usual = Number(match?.[4]), most = Number(match?.[5]);
    if (!match || (match[4] && !match[1]) || (match[5] ? most < usual : usual === 1) || stop < LIMITS.minStop || stop > LIMITS.maxStop || target < LIMITS.minReward * stop || target > LIMITS.maxTarget) {
        throw new RangeError("NEXUS_MT5_HIGH_RISK must be asia, stop:target in dollars, for example 1:3, or a pace of 2, 3 or 5 minutes with them, for example every5:1:3, with up to 4 open at once every5:5:10:4, and with the AI choosing up to 10 every5:5:10:4-10");
    }
    return Object.freeze({ stop, target, ...(match[1] ? { every: Number(match[1]) } : {}), ...(match[4] ? { open: usual } : {}), ...(match[5] ? { most } : {}) });
}

function highRiskPlan(side, { bid, ask }, { stop, target }) {
    if (ask - bid > MAX_SPREAD_SHARE * stop) return null;
    const direction = side === "buy" ? 1 : -1, entry = direction > 0 ? ask : bid;
    return { side, referencePrice: entry, stopLoss: entry - direction * stop, takeProfit: entry + direction * target };
}

// The last check against the terminal's current price, in place of safePlan, whose distances suit wide stops.
function highRiskSafe({ side, referencePrice, stopLoss, takeProfit }, { bid, ask }) {
    if (!["buy", "sell"].includes(side) || ![referencePrice, stopLoss, takeProfit].every(n => Number.isFinite(n) && n > 0)) return false;
    const direction = side === "buy" ? 1 : -1, entry = direction > 0 ? ask : bid, spread = ask - bid;
    return Math.abs(entry - referencePrice) <= MAX_DRIFT_SHARE * Math.abs(referencePrice - stopLoss) &&
        direction * (entry - stopLoss) > spread && direction * (takeProfit - entry) > spread;
}

const highRiskLabel = ({ stop, target }) => TAG + ", stop " + stop + " and target " + target + " dollars | ";
const isHighRisk = order => typeof order.rationale === "string" && order.rationale.startsWith(TAG);

module.exports = { parseHighRisk, highRiskPlan, highRiskSafe, highRiskLabel, isHighRisk, TAG, MAX_DRIFT_SHARE };
