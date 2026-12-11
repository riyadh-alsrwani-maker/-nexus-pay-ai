"use strict";

function evaluatePaperCopy(input) {
    const { side, capital, entryPrice, exitPrice, stopPrice, quantity } = input ?? {};
    if (!["buy", "sell"].includes(side) || ![capital, entryPrice, exitPrice, stopPrice, quantity]
        .every(value => Number.isFinite(value) && value >= 0.000001 && value <= 1e9) ||
        (side === "buy" ? stopPrice >= entryPrice : stopPrice <= entryPrice)) {
        throw new RangeError("Enter positive hypothetical values and a stop price on the loss side");
    }
    const sign = side === "buy" ? 1 : -1;
    const notional = entryPrice * quantity;
    const riskAtStop = Math.abs(entryPrice - stopPrice) * quantity;
    const capitalAtRisk = riskAtStop / capital;
    return { mode: "paper", estimatedPnlBeforeCosts: (exitPrice - entryPrice) * sign * quantity,
        notional, riskAtStop, capitalAtRisk, riskLimitPassed: capitalAtRisk <= 0.005 && notional <= capital };
}

module.exports = { evaluatePaperCopy };
