"use strict";

// What a demo account must show before a real account at the same broker may trade.
// The owner chose three days. That is short, so the number of trades carries most of the weight.
// Passing is no promise of profit: it only means the test was long enough, ended in profit and stayed orderly.
const RULE = Object.freeze({ days: 3, trades: 200, drawdown: 0.10, live: Object.freeze({ lots: 0.01, dailyLossPercent: 5 }) });
const DAY_MS = 86_400_000, UNKNOWN_MS = 2 * 60_000; // an order that is still being reported is not yet unknown

// The deepest fall of the balance from its highest point, over closed trades.
function drawdownOf(balance, profits) {
    let equity = balance, peak = balance, worst = 0;
    for (const profit of profits) {
        equity += profit;
        peak = Math.max(peak, equity);
        worst = Math.max(worst, (peak - equity) / peak);
    }
    return worst;
}

// record: bridge.record(). Profit is what the broker booked, with spread, commission and swap.
function readiness({ balance, closed, awaiting }, now) {
    const profits = closed.map(trade => trade.profit), net = profits.reduce((sum, profit) => sum + profit, 0);
    const days = closed.length ? (Date.parse(closed.at(-1).closed_at) - Date.parse(closed[0].closed_at)) / DAY_MS : 0;
    const drawdown = balance > 0 ? drawdownOf(balance, profits) : null;
    const unknown = awaiting.filter(order => now - Date.parse(order.dispatched_at) > UNKNOWN_MS).length;
    const checks = [
        { id: "days", value: days, need: RULE.days, pass: days >= RULE.days },
        { id: "trades", value: closed.length, need: RULE.trades, pass: closed.length >= RULE.trades },
        { id: "net", value: net, need: 0, pass: net > 0 },
        { id: "drawdown", value: drawdown, need: RULE.drawdown, pass: drawdown !== null && drawdown <= RULE.drawdown },
        { id: "unknown", value: unknown, need: 0, pass: unknown === 0 }
    ];
    return { ready: checks.every(check => check.pass), checks };
}

// "Tickmill-Live" and "Tickmill-Demo" are the same broker, so the demo saw that broker's prices.
const brokerOf = server => server.split("-")[0].trim().toLowerCase();

module.exports = { readiness, brokerOf, RULE };
