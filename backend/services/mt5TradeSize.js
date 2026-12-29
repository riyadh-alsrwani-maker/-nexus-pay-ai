"use strict";

// How many contracts the AI agent may choose for a high-risk gold trade on a demo account. One contract is 0.01 lot,
// about one dollar of result for each dollar that gold moves.
// Off unless NEXUS_MT5_AGENT_LOTS holds the largest lot, from 0.01 to 1.
//
// The budget is what one loss at the stop may cost: 2% of the wallet, and 5% in a wild market (see mt5MarketState.js), where
// this strategy earned most. On its trades from 2023 to 2026 that turned a large wallet into 1.7 times itself with a largest
// fall of 8%. Risking 10% every time gave 2.1 times with a fall of 27%, and in a year drawn at random from those trades it
// nearly always fell 15% from its highest at some point. A larger size makes a losing rule lose faster.
const CONTRACT_LOTS = 0.01, MOST_CONTRACTS = 100;
const STEPS = Object.freeze([1, 2, 5, 10, 20, 50, 100]);
const LOSS_PERCENT = Object.freeze({ usual: 2, wild: 5 }); // of the wallet, for one trade

// The largest number of contracts, or null when the setting is empty.
function parseAgentLots(text) {
    if (!text) return null;
    const contracts = Number(text) / CONTRACT_LOTS, whole = Math.round(contracts);
    if (!Number.isFinite(contracts) || Math.abs(contracts - whole) > 1e-6 || whole < 1 || whole > MOST_CONTRACTS) {
        throw new RangeError("NEXUS_MT5_AGENT_LOTS must be a lot size from 0.01 to 1, for example 0.1");
    }
    return whole;
}

// loss: dollars that one contract loses at the stop. Empty when even one contract would lose more than the budget.
function sizesFor({ budget, loss, most }) {
    if (!(budget > 0) || !(loss > 0)) return [];
    return STEPS.filter(contracts => contracts <= most && contracts * loss <= budget);
}

const lotsOf = contracts => Number((contracts * CONTRACT_LOTS).toFixed(2));

module.exports = { parseAgentLots, sizesFor, lotsOf, LOSS_PERCENT };
