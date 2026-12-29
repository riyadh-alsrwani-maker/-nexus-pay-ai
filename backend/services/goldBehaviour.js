"use strict";

// How gold behaved, for the question to the AI agent. Measured on one-minute prices from 20 July 2023 to 28 December 2026
// (1.2 million candles), each year on its own: a habit is listed only when it showed in all four, and a popular belief
// that failed is listed as failed, so that the agent does not give it as a reason. Hours are broker time (New York + 7).
const ALWAYS = Object.freeze([
    "How gold behaves, measured in each year from 2023 to 2026. Rely on this, not on chart patterns you assume:",
    "- Hours 15 to 17 move 1.4 to 2 times as much as the usual hour. Hours 6, 7 and 23 are quiet.",
    "- The direction of a candle, from one minute to four hours, does not foretell the next one. After a one-minute spike of 2.5 usual moves the next minute leans back a little: do not chase it.",
    "- Round 50-dollar levels neither stop the price nor push it on."
]);
// Known at the moment of the break, for the 802 breaks of the Asia range.
const BREAK = Object.freeze([
    "- In about nine of ten days the price touched the broken level again after the break, so a pullback alone is not a failed trade.",
    "- These did not separate good breaks from bad ones, so never give them as a reason: Asia's own direction, a narrow range, the hour, the weekday, the volume, the distance beyond the level.",
    "- In a wild market, when the last 5 days ranged over 1.5 times as much as the 30 before, breaks earned 0.25 of the stop on average, otherwise 0.03.",
    "- Weak evidence only: a break candle whose body is over half its height did slightly better in every year."
]);

const goldBehaviour = rule => (rule === "asiaBreakout" ? [...ALWAYS, ...BREAK] : ALWAYS);

module.exports = { goldBehaviour };
