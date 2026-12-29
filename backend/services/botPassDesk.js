"use strict";

// The queue of one bot pass: a customer's account, real or demo, that copies the main bot's gold decisions.
// It never asks the AI model and never sends the customer's prices to it; those prices only decide
// whether this customer's own order still makes sense.
const { openExecutionBridge, loadLimits } = require("./executionBridge");
const { marketForExecution, safePlan } = require("./mt5Agent");
const { createDemoFeed } = require("./mt5DemoFeed");
const { momentumPlan } = require("./mt5Momentum");

const SYMBOL = "XAUUSD";
const LIMITS = Object.freeze({ lots: 0.01, dailyLossPercent: 5, maxContracts: 100 }); // lots: the size of one contract
const OUNCES = 100 * LIMITS.lots; // of gold in one contract: a dollar of price is about a dollar of result
const ORDER_MINUTES = 1;
const STUCK_MS = 5 * 60_000;    // MT5 confirms an order within seconds; after this long it has been lost
const TAKEN = Object.freeze({ order: null, duplicate: true });

// account.mode: "live" for real money, "demo" otherwise. The queue accepts only a terminal of the same kind.
// contracts: () => how many the customer has chosen.
// running: () => true while the pass has time left, the owner has not stopped the bot or this market, and real accounts are open if this is one.
// ended: () => true once the pass is over.
function openPassDesk({ account, secret, ledger, env, clock, limits, contracts = () => 1, running, ended, onReport = () => {} }) {
    const symbols = [...limits.keys()], { maxSpread, maxDrift } = limits.get(SYMBOL);
    const feed = createDemoFeed({ symbols, clock, mode: account.mode });
    const bridge = openExecutionBridge(ledger, {
        limits: { ...loadLimits({ ...env, NEXUS_EXECUTION_MODE: account.mode }), maxLots: LIMITS.lots * LIMITS.maxContracts, maxDailyLoss: 0, maxPending: 1, ttlMinutes: ORDER_MINUTES },
        now: clock, eaSecret: secret, automatic: true, symbols, gate: running
    });
    let lastKey = null, dayStart = 0;

    // The terminal also sends the results of an earlier pass on the same account, and of an order the owner settled.
    // They are taken without a record, or MT5 would send them again and again.
    const known = id => bridge.orders(200).find(order => order.id === id);
    const foreign = id => typeof id === "string" && /^[a-f0-9]{12}$/.test(id) && !bridge.has(id);
    const queue = { ...bridge,
        report: entry => (foreign(entry.id) ? TAKEN : bridge.report(entry)),
        reportClosed: entry => (foreign(entry.id) || known(entry.id)?.status === "failed" ? TAKEN : bridge.reportClosed(entry)) };

    // An order MT5 took and never confirmed holds back every later one.
    function stuckOrder() {
        const waiting = bridge.awaitingBroker();
        return waiting && clock() - Date.parse(waiting.dispatched_at) > STUCK_MS ? waiting : null;
    }
    function settle() {
        const order = stuckOrder();
        if (!order) return false;
        bridge.report({ id: order.id, outcome: "failed", error: "Settled by the owner: MT5 never confirmed it" });
        return true;
    }

    function sendable(plan) {
        const market = feed.view(SYMBOL);
        return marketForExecution(market, maxSpread, { symbol: SYMBOL, accountMode: account.mode }) && safePlan(plan, market, maxDrift);
    }
    const canSend = order => order.symbol === SYMBOL && sendable({
        side: order.side, referencePrice: order.reference_price, stopLoss: order.stop_loss, takeProfit: order.take_profit
    });

    // The customer's choice, lowered until one loss at the stop stays within the day's loss limit. Never below one contract:
    // for a balance that is too small even for that, the terminal's own limits refuse the order.
    function lotsFor({ referencePrice, stopLoss }) {
        const affordable = Math.floor(dayStart * LIMITS.dailyLossPercent / 100 / (OUNCES * Math.abs(referencePrice - stopLoss)));
        return Number((LIMITS.lots * Math.max(1, Math.min(contracts(), affordable))).toFixed(2));
    }

    // A decision of the main bot to enter. Two accounts of the owner can share one decision, so it is used once.
    function follow({ key, symbol, signal, asked }) {
        if (symbol !== SYMBOL || key === lastKey || !running()) return null;
        lastKey = key;
        const { quote } = feed.view(SYMBOL);
        if (!quote || Math.abs(quote.bid - asked.bid) > maxDrift) return null;
        const plan = momentumPlan(signal, quote);
        if (!plan || !sendable(plan)) return null;
        return bridge.enqueueAgentOrder({ symbol: SYMBOL, volume: lotsFor(plan), ...plan, rationale: "Bot pass: follows the main bot's decision" });
    }

    function accept(text) {
        const { day, reply } = feed.accept(text);
        dayStart = day.start;
        bridge.setDailyLoss(day.start * Math.min(day.ceiling, LIMITS.dailyLossPercent) / 100);
        onReport();
        return reply;
    }

    function trades() {
        const orders = bridge.orders(200), closed = orders.filter(order => order.closed_at !== null);
        return { openTrades: orders.filter(order => order.status === "filled" && order.closed_at === null).length,
            closedTrades: closed.length, result: Number(closed.reduce((sum, order) => sum + order.profit, 0).toFixed(2)) };
    }

    return { account, bridge: queue, feed, canSend, accept, follow, trades, stuck: () => stuckOrder() !== null, settle, ended, riskOf: () => LIMITS.dailyLossPercent, close: () => bridge.close() };
}

module.exports = { openPassDesk, LIMITS, SYMBOL };
