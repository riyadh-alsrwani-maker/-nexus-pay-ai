"use strict";

const { openExecutionBridge, loadLimits } = require("./executionBridge");
const { marketForExecution, safePlan } = require("./mt5Agent");
const { createDemoFeed } = require("./mt5DemoFeed");
const { momentumSignal, momentumPlan } = require("./mt5Momentum");
const { createDemoAgent, LOWEST_RISK } = require("./mt5DemoAgent");

const MAX_ACCOUNTS = 4, ORDER_MINUTES = 1;
const SIGNAL_SECONDS = 45;      // a burst seen later than this after its candle closed is old news
const REST_MS = 5 * 60_000;     // pause after a symbol's last order, close or answer, so one burst is not traded or asked about twice
// Each market has its own price scale, so each needs its own limits.
const MARKETS = [
    { symbols: ["BTCUSDT", "BTCUSD"], spread: "NEXUS_MT5_MAX_SPREAD", drift: "NEXUS_MT5_MAX_DRIFT" },
    { symbols: ["XAUUSD"], spread: "NEXUS_MT5_MAX_SPREAD_GOLD", drift: "NEXUS_MT5_MAX_DRIFT_GOLD" }
];

function parseDemoAccounts(text) {
    let list;
    try { list = JSON.parse(text); } catch { throw new RangeError("NEXUS_MT5_DEMO_ACCOUNTS must be a JSON list"); }
    if (!Array.isArray(list) || !list.length || list.length > MAX_ACCOUNTS) {
        throw new RangeError("NEXUS_MT5_DEMO_ACCOUNTS must hold 1 to " + MAX_ACCOUNTS + " accounts");
    }
    const accounts = list.map(item => {
        const { login, server } = item ?? {};
        if (typeof login !== "string" || !/^[1-9][0-9]{0,18}$/.test(login) ||
            typeof server !== "string" || !/^[A-Za-z0-9][A-Za-z0-9 ._#-]{0,95}$/.test(server)) {
            throw new RangeError("Each demo account needs a login and a server, both as text");
        }
        return { login, server };
    });
    if (new Set(accounts.map(accountKey)).size !== accounts.length) throw new RangeError("A demo account is listed twice");
    return accounts;
}

// Letters, digits and _ only: used in a file name.
const accountKey = ({ login, server }) => login + "_" + server.toLowerCase().replace(/[^a-z0-9]/g, "_");

function symbolLimits(env) {
    const limits = new Map();
    for (const { symbols, spread, drift } of MARKETS) {
        const maxSpread = Number(env[spread]), maxDrift = Number(env[drift]);
        if (![maxSpread, maxDrift].every(value => Number.isFinite(value) && value > 0)) continue;
        for (const symbol of symbols) limits.set(symbol, { maxSpread, maxDrift });
    }
    return limits;
}

function openAccount({ secret, env, clock, ledgerPath, account, limits, agent }) {
    const symbols = [...limits.keys()], notes = new Map();
    const pending = new Map(), restUntil = new Map(), risks = new Map(); // by symbol, by symbol, by order
    let day = null;
    const feed = createDemoFeed({ symbols, clock });
    const bridge = openExecutionBridge(ledgerPath(accountKey(account)), {
        limits: {
            ...loadLimits({ ...env, NEXUS_EXECUTION_MODE: "demo" }),
            maxDailyLoss: 0, maxPending: symbols.length, ttlMinutes: ORDER_MINUTES
        },
        now: clock, eaSecret: secret, automatic: true, symbols
    });

    // NEXUS_EXECUTION_MAX_DAILY_LOSS, when set, is a fixed amount that no percentage can exceed.
    const cap = env.NEXUS_EXECUTION_MAX_DAILY_LOSS ? loadLimits(env).maxDailyLoss : Infinity;

    function sendable(symbol, plan) {
        const market = feed.view(symbol), { maxSpread, maxDrift } = limits.get(symbol);
        return marketForExecution(market, maxSpread, { symbol, accountMode: "demo" }) && safePlan(plan, market, maxDrift);
    }
    const canSend = order => sendable(order.symbol, {
        side: order.side, referencePrice: order.reference_price, stopLoss: order.stop_loss, takeProfit: order.take_profit
    });
    const resting = symbol => {
        if (clock() < (restUntil.get(symbol) ?? 0)) return true;
        const last = bridge.orders(200).find(order => order.symbol === symbol);
        return last !== undefined && clock() - Date.parse(last.closed_at ?? last.created_at) < REST_MS;
    };

    function decide(symbol, candles) {
        if (clock() / 1000 - (candles.at(-1).time + 60) > SIGNAL_SECONDS) return "late candle";
        const signal = momentumSignal(candles);
        if (!signal) return "no momentum";
        if (bridge.symbolBusy(symbol)) return "a trade is already open";
        if (resting(symbol)) return "resting after the last trade";
        const { quote } = feed.view(symbol);
        if (!quote) return "no fresh price";
        const plan = momentumPlan(signal, quote);
        if (!plan) return "spread too high for this move, or the move has failed";
        if (!sendable(symbol, plan)) return "outside the spread or drift limit";
        const { halted, dailyLossLimitReached } = bridge.status();
        if (halted || dailyLossLimitReached) return "stopped, or the daily loss limit was reached";
        const key = agent.ask(symbol, signal, candles, quote);
        if (!key) return "the AI agent is not available";
        pending.set(symbol, { key, signal, asked: quote });
        return settle(symbol);
    }

    // Uses the agent's answer. Everything is checked again, because the price has moved on since the question.
    function settle(symbol) {
        const { key, signal, asked } = pending.get(symbol), { waiting, problem, decision } = agent.answer(key);
        if (waiting) return "waiting for the AI agent";
        pending.delete(symbol);
        restUntil.set(symbol, clock() + REST_MS);
        if (problem) return problem;
        if (decision.action === "wait") return "the AI agent chose to wait: " + decision.why;
        const risk = Math.min(decision.risk, day.ceiling);
        if (bridge.status().dailyRealizedPnl <= -day.start * risk / 100) return "today's loss is already past the agent's risk level";
        const { quote } = feed.view(symbol);
        if (!quote) return "no fresh price";
        if (Math.abs(quote.bid - asked.bid) > limits.get(symbol).maxDrift) return "the price moved away while the AI agent was deciding";
        const plan = momentumPlan(signal, quote);
        if (!plan) return "spread too high for this move, or the move has failed";
        if (!sendable(symbol, plan)) return "outside the spread or drift limit";
        const order = bridge.enqueueAgentOrder({ symbol, volume: bridge.limits.maxLots, ...plan,
            rationale: "AI agent, daily loss up to " + risk + "%: " + decision.why + " | M1 momentum: move " + signal.moveAtr.toFixed(1) + " ATR, volume x" + signal.volumeRatio.toFixed(1) });
        if (!order) return "stopped, or the daily loss limit was reached";
        risks.set(order.id, risk);
        return signal.side + " order queued by the AI agent, daily loss up to " + risk + "%: " + decision.why;
    }

    // A price report from this account's terminal. A finished answer is used at once, so the terminal's next request gets the order.
    function accept(text) {
        const { symbol, candles, day: reported, reply } = feed.accept(text);
        day = reported;
        bridge.setDailyLoss(Math.min(day.start * day.ceiling / 100, cap));
        const note = pending.has(symbol) ? settle(symbol) : candles ? decide(symbol, candles) : null;
        if (note) notes.set(symbol, { at: new Date(clock()).toISOString(), decision: note });
        return reply;
    }
    // What the shared memory holds about this account. No login or broker name: it goes to the model.
    function state() {
        const orders = bridge.orders(200), short = ({ symbol, side }) => symbol + " " + side;
        return { todayPercent: day ? Number((100 * bridge.status().dailyRealizedPnl / day.start).toFixed(2)) : null,
            open: orders.filter(order => order.status === "filled" && order.closed_at === null).map(short),
            lastResults: orders.filter(order => order.closed_at !== null).slice(0, 4).map(order => short(order) + " " + order.profit) };
    }
    const markets = () => symbols.map(symbol => ({ symbol, status: feed.view(symbol).status, ...notes.get(symbol) }));
    return { account: { mode: "demo", ...account }, symbols, feed, bridge, canSend, accept, markets, riskOf: id => risks.get(id) ?? LOWEST_RISK, state };
}

// Runs gold and bitcoin on every listed demo account without approvals. It cannot reach a real
// account: the terminal signs its account type, and only "demo" is accepted here.
// Returns null when no market has its limits.
function createDemoDesk({ db, secret, runtime, others, env = process.env, clock = Date.now,
    ledgerPath = key => db.name + ".mt5-demo-" + key + ".sqlite" }) {
    const accounts = parseDemoAccounts(env.NEXUS_MT5_DEMO_ACCOUNTS);
    const limits = symbolLimits(env);
    if (!limits.size) return null;
    // The owner's stop lives in the main database, so it also covers an account that is listed later.
    db.exec("CREATE TABLE IF NOT EXISTS mt5_demo_state (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT");
    const stopped = () => db.prepare("SELECT value FROM mt5_demo_state WHERE key = 'halted'").get()?.value === "1";
    const desks = [], agent = createDemoAgent({ runtime, db, clock, others,
        accounts: () => desks.map((desk, i) => ({ account: "ABCD"[i], ...desk.state() })) });
    const close = () => desks.forEach(desk => desk.bridge.close());

    function setHalted(halted, actor = "owner") {
        if (typeof halted !== "boolean") throw new RangeError("halted must be true or false");
        db.prepare("INSERT INTO mt5_demo_state VALUES ('halted', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(halted ? "1" : "0");
        for (const { bridge } of desks) bridge.setHalted(halted, actor);
        return { halted };
    }
    try {
        for (const account of accounts) {
            const desk = openAccount({ secret, env, clock, ledgerPath, account, limits, agent });
            desks.push(desk);
            if (desk.bridge.status().halted !== stopped()) desk.bridge.setHalted(stopped(), "system");
        }
    } catch (error) {
        close();
        throw error;
    }
    return { desks, setHalted, close, mind: () => agent.mind(3) };
}

module.exports = { createDemoDesk, parseDemoAccounts };
