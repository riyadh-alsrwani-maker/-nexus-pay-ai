"use strict";

// Last checks of an order against the terminal's current price.
function marketForExecution(view, maxSpread, { symbol = "BTCUSDT", accountMode = "real" } = {}) {
    return view?.status === "connected" && view.accountMode === accountMode &&
        view.symbol === symbol && view.risk?.halted === false &&
        Number.isFinite(view.quote?.bid) && Number.isFinite(view.quote?.ask) &&
        view.quote.bid > 0 && view.quote.ask >= view.quote.bid &&
        view.quote.ask - view.quote.bid <= maxSpread;
}

function safePlan({ side, referencePrice, stopLoss, takeProfit }, market, maxDrift) {
    if (!["buy", "sell"].includes(side) || ![referencePrice, stopLoss, takeProfit].every(n => Number.isFinite(n) && n > 0)) return false;
    const direction = side === "buy" ? 1 : -1;
    const entry = side === "buy" ? market.quote.ask : market.quote.bid;
    const distance = direction * (entry - stopLoss);
    const spread = market.quote.ask - market.quote.bid;
    return Math.abs(entry - referencePrice) <= maxDrift && distance > spread &&
        direction * (takeProfit - entry) - spread >= 2 * (distance + spread);
}

module.exports = { marketForExecution, safePlan };
