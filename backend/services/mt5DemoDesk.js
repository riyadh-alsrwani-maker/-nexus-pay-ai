"use strict";

const { openExecutionBridge, loadLimits, ExecutionError } = require("./executionBridge");
const { marketForExecution, safePlan } = require("./mt5Agent");
const { createDemoFeed } = require("./mt5DemoFeed");
const { momentumSignal, momentumPlan } = require("./mt5Momentum");
const { scalpSignals } = require("./mt5Scalp");
const { parseHighRisk, highRiskSafe, highRiskLabel, isHighRisk, MAX_DRIFT_SHARE } = require("./mt5HighRisk");
const { highRiskEntries, paceSignal } = require("./mt5HighRiskSetups");
const { createSessionBreakout } = require("./mt5SessionBreakout");
const { lessons, keepsLosing } = require("./mt5HighRiskLessons");
const { parseAgentLots, sizesFor, lotsOf, LOSS_PERCENT } = require("./mt5TradeSize");
const { createMarketState, WILD } = require("./mt5MarketState");
const { createAccountGuard } = require("./mt5AccountGuard");
const { healthOf, MARK } = require("./mt5TradeHealth");
const { nightReview, REVIEW_MS } = require("./mt5NightReview");
const { createDemoAgent, LOWEST_RISK } = require("./mt5DemoAgent");
const { createShadow } = require("./mt5Shadow");
const { createBasketPaper } = require("./mt5BasketPaper");
const { createScout, parseScout } = require("./mt5Scout");
const { createCrowd } = require("./mt5Crowd");
const { councilMembers } = require("./aiCouncil");
const { readiness, brokerOf, RULE: READY } = require("./mt5Readiness");

const MAX_ACCOUNTS = 4, ORDER_MINUTES = 1;
const SIGNAL_SECONDS = 45;      // a burst seen later than this after its candle closed is old news
const REST_MS = 5 * 60_000;     // pause after a symbol's last order, close or answer, so one burst is not traded or asked about twice
const FALLEN = "the account fell 15% from its highest, so it waits for the owner";
const HIGH_RISK_REST_MS = 3 * 60_000; // the same for gold in the high-risk demo mode
const PACE_SLACK_MS = 15_000;   // the terminal reports a candle up to ten seconds late, which must not cost the paced mode a minute
// Each market has its own price scale, so each needs its own limits.
const MARKETS = [
    { name: "bitcoin", symbols: ["BTCUSDT", "BTCUSD"], spread: "NEXUS_MT5_MAX_SPREAD", drift: "NEXUS_MT5_MAX_DRIFT" },
    { name: "gold", symbols: ["XAUUSD"], spread: "NEXUS_MT5_MAX_SPREAD_GOLD", drift: "NEXUS_MT5_MAX_DRIFT_GOLD" }
];

function parseDemoAccounts(text, name = "NEXUS_MT5_DEMO_ACCOUNTS") {
    let list;
    try { list = JSON.parse(text); } catch { throw new RangeError(name + " must be a JSON list"); }
    if (!Array.isArray(list) || !list.length || list.length > MAX_ACCOUNTS) {
        throw new RangeError(name + " must hold 1 to " + MAX_ACCOUNTS + " accounts");
    }
    const accounts = list.map(item => {
        const { login, server } = item ?? {};
        if (typeof login !== "string" || !/^[1-9][0-9]{0,18}$/.test(login) ||
            typeof server !== "string" || !/^[A-Za-z0-9][A-Za-z0-9 ._#-]{0,95}$/.test(server)) {
            throw new RangeError("Each account in " + name + " needs a login and a server, both as text");
        }
        return { login, server };
    });
    if (new Set(accounts.map(accountKey)).size !== accounts.length) throw new RangeError("An account is listed twice in " + name);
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

// Keeps the breakout's day in the main database, so a new version of the server does not cost the day's trade.
function savedDay(db, account) {
    const key = "breakout:" + account;
    return {
        read() {
            try { return JSON.parse(db.prepare("SELECT value FROM mt5_demo_state WHERE key = ?").get(key)?.value ?? "null"); } catch { return null; }
        },
        write(state) {
            db.prepare("INSERT INTO mt5_demo_state VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, JSON.stringify(state));
        }
    };
}

// gate: only for a real account (mode "live"). It trades the same rules, with the smallest size and daily loss.
// onEnter: told about every decision to enter, before this account's own checks.
// highRisk: demo accounts only. Gold gets this stop and target in dollars (see mt5HighRisk.js), and nobody copies those trades.
// agentLots: with highRisk only. The most contracts the AI agent may choose for a gold trade; without it every trade has the usual size.
// practising: demo accounts only. Every setup is traded at once at the lowest daily loss, and the AI's answer is only recorded.
function openAccount({ secret, env, clock, ledgerPath, account, limits, agent, db, mode = "demo", gate, switchedOn = () => true, practising = () => false, highRisk = null, agentLots = null, marketState = null, scout = null, crowd = null, onEnter = () => {} }) {
    const symbols = [...limits.keys()], notes = new Map(), answers = new Map(); // answers: how each market's last question to the agent ended
    const pending = new Map(), restUntil = new Map(), risks = new Map(); // by symbol, by symbol, by order
    const watched = new Map(), source = mode + ":" + accountKey(account); // practice trades whose question is still open, by symbol
    const breakout = highRisk?.session ? createSessionBreakout(savedDay(db, source)) : null;
    let day = null;
    const guard = createAccountGuard(db, source);
    const feed = createDemoFeed({ symbols, clock, mode });
    const base = { ...loadLimits({ ...env, NEXUS_EXECUTION_MODE: mode }), ...(mode === "live" ? { maxLots: READY.live.lots } : {}) }, usualLots = base.maxLots;
    const chooses = mode === "demo" && Boolean(highRisk) && agentLots !== null; // whether the agent decides the size of gold trades
    const bridge = openExecutionBridge(ledgerPath(accountKey(account), mode), {
        limits: {
            ...base, ...(chooses ? { maxLots: Math.max(usualLots, lotsOf(agentLots)) } : {}),
            maxDailyLoss: 0, maxPending: symbols.length, ttlMinutes: ORDER_MINUTES
        },
        now: clock, eaSecret: secret, automatic: true, symbols, gate, mostOpen: symbol => (symbol === "XAUUSD" && mode === "demo" && (crowd?.now() ?? highRisk?.open)) || 1
    });
    const shadow = mode === "demo" ? createShadow({ db, account: accountKey(account), clock, restSeconds: REST_MS / 1000,
        asia: createSessionBreakout(savedDay(db, "paper:" + source)), basket: createBasketPaper(savedDay(db, "basket:" + source)) }) : null;

    // NEXUS_EXECUTION_MAX_DAILY_LOSS, when set, is a fixed amount that no percentage can exceed.
    const cap = env.NEXUS_EXECUTION_MAX_DAILY_LOSS ? loadLimits(env).maxDailyLoss : Infinity;

    const label = signal => (signal.fixed ? highRiskLabel(signal.fixed) : "");
    function sendable(symbol, plan, fixed) {
        const market = feed.view(symbol), { maxSpread, maxDrift } = limits.get(symbol);
        return marketForExecution(market, maxSpread, { symbol, accountMode: mode }) &&
            (fixed ? highRiskSafe(plan, market.quote) : safePlan(plan, market, maxDrift));
    }
    const canSend = order => !guard.stopped() && switchedOn(order.symbol) && sendable(order.symbol, {
        side: order.side, referencePrice: order.reference_price, stopLoss: order.stop_loss, takeProfit: order.take_profit
    }, isHighRisk(order));
    const restOf = symbol => (highRisk && symbol === "XAUUSD" ? HIGH_RISK_REST_MS : REST_MS);
    const paced = symbol => (highRisk && symbol === "XAUUSD" ? highRisk.every : undefined); // minutes from one trade's start to the next
    const resting = symbol => {
        if (clock() < (restUntil.get(symbol) ?? 0)) return true;
        const last = bridge.orders(200).find(order => order.symbol === symbol);
        if (last && paced(symbol)) return clock() - Date.parse(last.created_at) < paced(symbol) * 60_000 - PACE_SLACK_MS;
        return last !== undefined && clock() - Date.parse(last.closed_at ?? last.created_at) < restOf(symbol);
    };

    // Comparison only: a fault here must never touch the real queue.
    function compare(work) {
        try { if (shadow) work(shadow); } catch (error) { console.error("MT5 strategy comparison failed:", error.message); }
    }
    function watchMarket(candles) {
        try { marketState?.observe(candles); } catch (error) { console.error("The daily ranges of gold were not saved:", error.message); }
    }
    // What one contract of this trade loses at the stop, and the sizes whose loss fits: at most LOSS_PERCENT of the wallet
    // and what is left of the day's loss limit. The price may drift before the order is filled while the stop stays where it
    // is, so the sizes are counted with the largest drift that is still sent.
    function sizing({ referencePrice, stopLoss }, quote, percent) {
        const today = Math.min(0, bridge.status().dailyRealizedPnl), stop = Math.abs(referencePrice - stopLoss), spread = quote.ask - quote.bid;
        const wild = (marketState.heat(clock() / 1000) ?? 0) > WILD;
        const budget = Math.min((day.start + today) * LOSS_PERCENT[wild ? "wild" : "usual"] / 100, Math.min(day.start * percent / 100, cap) + today);
        return { wild, loss: stop + spread, sizes: sizesFor({ budget, loss: stop * (1 + MAX_DRIFT_SHARE) + spread, most: agentLots }) };
    }
    function scoutMarket(candles) { // it only watches, so a fault here must never touch a trade
        try { scout?.observe(candles); } catch (error) { console.error("The gold scout failed:", error.message); }
    }
    function askCrowd(candles, quote) { // a fault here leaves the number as it was
        if (!crowd || !quote) return;
        const { openPositions, dailyRealizedPnl } = bridge.status();
        try { crowd.observe(candles, { open: openPositions, today: dailyRealizedPnl, spread: quote.ask - quote.bid }); } catch (error) { console.error("The number of open trades was not asked:", error.message); }
    }
    const late = candles => clock() / 1000 - (candles.at(-1).time + 60) > SIGNAL_SECONDS;

    // broken: today's break of the Asia range, when this very candle made it.
    function decide(symbol, candles, broken) {
        if (bridge.locked()) return "the real account is locked, or the owner has not switched to it";
        if (!switchedOn(symbol)) return "the owner switched this market off";
        if (guard.stopped()) return FALLEN;
        if (late(candles)) return "late candle";
        const daring = highRisk && symbol === "XAUUSD"; // it has entries of its own
        if (daring && breakout && !broken) return "waiting for the day's break of the Asia range";
        const seen = daring ? (breakout ? [broken] : paced(symbol) ? [paceSignal(candles)].filter(Boolean) : highRiskEntries(candles)) : [momentumSignal(candles) ?? (symbol === "XAUUSD" ? scalpSignals(candles)[0] : null)].filter(Boolean);
        if (!seen.length) return "no momentum";
        const learned = daring && !paced(symbol) ? lessons(bridge.orders(200)) : [], found = seen.find(item => !keepsLosing(learned, item, clock()));
        if (!found) return "this kind of trade lost twice in a row, so it rests";
        const signal = daring ? { fixed: highRisk, ...found } : found;
        if (bridge.symbolBusy(symbol)) return "a trade is already open";
        if (resting(symbol)) return "resting after the last trade";
        if (bridge.opposed(symbol, signal.side)) return "a trade the other way is open";
        const { quote } = feed.view(symbol);
        if (!quote) return "no fresh price";
        const plan = momentumPlan(signal, quote);
        if (!plan) return "spread too high for this move, or the move has failed";
        if (!sendable(symbol, plan, signal.fixed)) return "outside the spread or drift limit";
        const { halted, dailyLossLimitReached } = bridge.status();
        if (halted || dailyLossLimitReached) return "stopped, or the daily loss limit was reached";
        if (mode === "demo" && (practising() || paced(symbol))) return practise(symbol, signal, candles, quote, plan);
        const size = chooses && signal.fixed ? sizing(plan, quote, day.ceiling) : undefined;
        if (size && !size.sizes.length) return "the balance is too small for this stop";
        const key = agent.ask(symbol, signal, candles, quote, source, size);
        if (!key) return "the AI agent is not available";
        pending.set(symbol, { key, signal, asked: quote });
        return settle(symbol);
    }

    // The order goes out before the question, so nothing the AI does can hold it back.
    // The paced mode asks nothing: hundreds of trades a day would use up the day's questions by the first hours.
    function practise(symbol, signal, candles, quote, plan) {
        if (bridge.status().dailyRealizedPnl <= -day.start * LOWEST_RISK / 100) return "practice reached its daily loss";
        const order = bridge.enqueueAgentOrder({ symbol, volume: usualLots, ...plan,
            rationale: label(signal) + "Practice, daily loss up to " + LOWEST_RISK + "% | M1 " + (signal.rule ?? "momentum") + ": move " + signal.moveAtr.toFixed(1) + " ATR, volume x" + signal.volumeRatio.toFixed(1) });
        if (!order) return "stopped, or the daily loss limit was reached";
        risks.set(order.id, LOWEST_RISK);
        if (paced(symbol)) return signal.side === "buy" ? "paced buy order queued" : "paced sell order queued";
        const key = agent.ask(symbol, signal, candles, quote, source);
        if (key) watched.set(symbol, { key, signal, asked: quote });
        return signal.side === "buy" ? "practice buy order queued" : "practice sell order queued";
    }
    // What the AI said about a practice trade. It changes nothing on this account; bot passes still follow only its yes.
    function hearOpinion(symbol) {
        const { key, signal, asked } = watched.get(symbol), { waiting, problem, decision } = agent.answer(key);
        if (waiting) return;
        watched.delete(symbol);
        answers.set(symbol, { at: new Date(clock()).toISOString(), side: signal.side, decision: problem ??
            (decision.action === "wait" ? "the AI agent would have waited: " : "the AI agent agreed with the practice trade: ") + decision.why });
        if (decision?.action !== "enter" || !switchedOn(symbol) || signal.fixed) return;
        onEnter({ key, symbol, signal, asked });
        const { quote } = feed.view(symbol), plan = quote && momentumPlan(signal, quote);
        if (plan) compare(book => book.agentEntered(symbol, plan, quote));
    }

    // Keeps how the question ended for the owner's page, where the next minute's note would replace it.
    function settle(symbol) {
        const { side } = pending.get(symbol).signal, decision = useAnswer(symbol);
        if (!pending.has(symbol)) answers.set(symbol, { at: new Date(clock()).toISOString(), side, decision });
        return decision;
    }

    // Uses the agent's answer. Everything is checked again, because the price has moved on since the question.
    function useAnswer(symbol) {
        const { key, signal, asked } = pending.get(symbol), { waiting, problem, decision } = agent.answer(key);
        if (waiting) return "waiting for the AI agent";
        pending.delete(symbol);
        restUntil.set(symbol, clock() + restOf(symbol));
        if (problem) return problem;
        if (!switchedOn(symbol)) return "the owner switched this market off";
        if (guard.stopped()) return FALLEN;
        if (decision.action === "wait") return "the AI agent chose to wait: " + decision.why;
        if (!signal.fixed) onEnter({ key, symbol, signal, asked });
        const risk = Math.min(decision.risk, day.ceiling);
        if (bridge.status().dailyRealizedPnl <= -day.start * risk / 100) return "today's loss is already past the agent's risk level";
        const { quote } = feed.view(symbol);
        if (!quote) return "no fresh price";
        if (Math.abs(quote.bid - asked.bid) > Math.min(signal.fixed?.stop ?? Infinity, limits.get(symbol).maxDrift)) return "the price moved away while the AI agent was deciding";
        const plan = momentumPlan(signal, quote);
        if (!plan) return "spread too high for this move, or the move has failed";
        if (!sendable(symbol, plan, signal.fixed)) return "outside the spread or drift limit";
        // The price and the day's result may have changed since the question, so the chosen size is checked again and may shrink.
        const contracts = decision.contracts ? sizing(plan, quote, risk).sizes.findLast(size => size <= decision.contracts) : null;
        if (contracts === undefined) return "the balance is too small for this stop";
        const volume = contracts ? lotsOf(contracts) : usualLots, chosen = contracts ? decision.why + " (" + volume + " لوت)" : decision.why;
        const order = bridge.enqueueAgentOrder({ symbol, volume, ...plan,
            rationale: label(signal) + "AI agent, daily loss up to " + risk + "%: " + chosen + " | M1 " + (signal.rule ?? "momentum") + ": move " + signal.moveAtr.toFixed(1) + " ATR, volume x" + signal.volumeRatio.toFixed(1) });
        if (!order) return "stopped, or the daily loss limit was reached";
        risks.set(order.id, risk);
        if (!signal.fixed) compare(book => book.agentEntered(symbol, plan, quote));
        return signal.side + " order queued by the AI agent, daily loss up to " + risk + "%: " + chosen;
    }

    // A price report from this account's terminal. A finished answer is used at once, so the terminal's next request gets the order.
    function accept(text) {
        const { symbol, candles, day: reported, reply } = feed.accept(text);
        day = mode === "live" ? { ...reported, ceiling: Math.min(reported.ceiling, READY.live.dailyLossPercent) } : reported;
        bridge.noteBalance(day.start);
        guard.note(day.start);
        bridge.setDailyLoss(Math.min(day.start * day.ceiling / 100, cap));
        if (watched.has(symbol)) hearOpinion(symbol);
        if (candles) {
            if (symbol === "XAUUSD") { watchMarket(candles); scoutMarket(candles); }
            agent.observe(source, symbol, candles);
            const { quote } = feed.view(symbol);
            if (symbol === "XAUUSD") askCrowd(candles, quote);
            compare(book => book.step(symbol, candles, quote && !late(candles) && quote.ask - quote.bid <= limits.get(symbol).maxSpread ? quote : null));
        }
        const broken = candles && breakout && symbol === "XAUUSD" ? breakout.observe(candles) : null; // it has to see every candle
        const note = pending.has(symbol) ? settle(symbol) : candles ? decide(symbol, candles, broken) : null;
        if (note) notes.set(symbol, { at: new Date(clock()).toISOString(), decision: note });
        return reply;
    }
    // What the shared memory holds about this account. No login or broker name: it goes to the model.
    function state() {
        const orders = bridge.orders(200), short = ({ symbol, side }) => symbol + " " + side;
        return { todayPercent: day ? Number((100 * bridge.status().dailyRealizedPnl / day.start).toFixed(2)) : null,
            open: orders.filter(order => order.status === "filled" && order.closed_at === null).map(short),
            lastResults: orders.filter(order => order.closed_at !== null).slice(0, 4).map(order => short(order) + " " + order.profit),
            ...(highRisk ? { lessons: lessons(orders).slice(0, 6).map(({ lastClosed, ...lesson }) => lesson) } : {}) };
    }
    // After a restart a demo account shows the saved reply. It may come from another account, so a real one never does.
    const lastAnswer = symbol => answers.get(symbol) ?? (mode === "demo" ? agent.last(symbol) : null);
    const markets = () => symbols.map(symbol => ({ symbol, status: feed.view(symbol).status, ...notes.get(symbol), answer: lastAnswer(symbol) }));
    return { account: { mode, ...account }, readiness: () => {
        const result = readiness(bridge.record(), clock());
        return highRisk ? { ...result, ready: false } : result; // the account is trading something else than what it would open
    }, strategies: () => shadow?.summary() ?? [], scout: () => scout?.summary() ?? [], crowd: () => crowd?.summary() ?? null, symbols, feed, bridge, canSend, accept, markets, riskOf: id => risks.get(id) ?? LOWEST_RISK, state, guard,
        review: () => nightReview(bridge.closedSince(clock() - REVIEW_MS), clock()),
        health: () => ({ ...healthOf(bridge.closedWith(MARK)), stopped: guard.stopped() }) };
}

// Runs gold and bitcoin on every listed demo account without approvals.
// Real accounts are listed separately (NEXUS_MT5_LIVE_ACCOUNTS) and need the owner's switch as well. Each one stays
// locked until a demo account at the same broker has passed every check and the owner has then switched to the real
// account on the page. It locks again when the demo no longer passes, and only the owner can switch it back on.
// The demo goes on trading beside it, because its results are what keep the real account open.
// The terminal signs its account type, and a real account signs with its own secret (NEXUS_MT5_LIVE_EA_SECRET),
// so neither kind can pass as the other.
// Returns null when no market has its limits.
function createDemoDesk({ db, secret, runtime, others, env = process.env, clock = Date.now,
    ledgerPath = (key, mode) => db.name + ".mt5-" + mode + "-" + key + ".sqlite" }) {
    const accounts = parseDemoAccounts(env.NEXUS_MT5_DEMO_ACCOUNTS);
    const liveSecret = env.NEXUS_MT5_LIVE_EA_SECRET, listed = env.NEXUS_MT5_LIVE_AGENT_ENABLED === "true" && Boolean(env.NEXUS_MT5_LIVE_ACCOUNTS);
    const ownSecret = liveSecret?.length >= 32 && liveSecret !== secret && liveSecret !== env.NEXUS_MT5_READ_TOKEN;
    if (listed && !ownSecret) console.error("MT5 real accounts are off: NEXUS_MT5_LIVE_EA_SECRET needs 32 characters or more and must differ from the other secrets");
    const real = listed && ownSecret
        ? parseDemoAccounts(env.NEXUS_MT5_LIVE_ACCOUNTS, "NEXUS_MT5_LIVE_ACCOUNTS") : [];
    const limits = symbolLimits(env);
    if (!limits.size) return null;
    // The owner's stop lives in the main database, so it also covers an account that is listed later.
    db.exec("CREATE TABLE IF NOT EXISTS mt5_demo_state (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT");
    const isSet = key => db.prepare("SELECT value FROM mt5_demo_state WHERE key = ?").get(key)?.value === "1";
    const put = (key, on) => db.prepare("INSERT INTO mt5_demo_state VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, on ? "1" : "0");
    const stopped = () => isSet("halted"), isOff = name => isSet("off:" + name);
    const switchedOn = symbol => !isOff(MARKETS.find(market => market.symbols.includes(symbol)).name);
    const switches = () => Object.fromEntries(MARKETS.map(({ name }) => [name, !isOff(name)]));
    // Bot passes copy the demo's decisions. A fault there must never touch the owner's own queue.
    const followers = new Set();
    function announce(entry) {
        for (const follow of followers) try { follow(entry); } catch (error) { console.error("MT5 follower failed:", error.message); }
    }
    let council = [];
    try { council = councilMembers(env.NEXUS_MT5_COUNCIL); } catch (error) { console.error("MT5 council is off, one model decides:", error.message); }
    let highRisk = null;
    try { highRisk = parseHighRisk(env.NEXUS_MT5_HIGH_RISK); } catch (error) { console.error("MT5 high-risk mode is off:", error.message); }
    let agentLots = null;
    try { agentLots = parseAgentLots(env.NEXUS_MT5_AGENT_LOTS); } catch (error) { console.error("The AI agent does not choose the size:", error.message); }
    const marketState = highRisk ? createMarketState(db) : null;
    let scout = null;
    try { const choice = parseScout(env.NEXUS_MT5_SCOUT); scout = choice && createScout({ db, runtime, clock, ai: choice.ai }); } catch (error) { console.error("The gold scout is off:", error.message); }
    const newCrowd = () => (highRisk?.most ? createCrowd({ runtime, clock, usual: highRisk.open, most: highRisk.most, plan: highRisk }) : null);
    const practising = () => isSet("practice");
    function setPractice(on) {
        if (typeof on !== "boolean") throw new RangeError("practice must be true or false");
        put("practice", on);
        return { practice: on };
    }
    const desks = [], agent = createDemoAgent({ runtime, db, clock, others, council,
        accounts: () => desks.map((desk, i) => ({ account: "ABCDEFGH"[i], type: desk.account.mode, ...desk.state() })) });
    const close = () => desks.forEach(desk => desk.bridge.close());

    function setHalted(halted, actor = "owner") {
        if (typeof halted !== "boolean") throw new RangeError("halted must be true or false");
        put("halted", halted);
        for (const { bridge, guard } of desks) {
            bridge.setHalted(halted, actor);
            if (!halted) guard.restart();
        }
        return { halted };
    }
    // Orders the terminal has not taken yet. Open trades stay open, with their stop at the broker.
    function cancelWaiting(bridge, actor, matches = () => true) {
        for (const order of bridge.orders(200)) if (order.status === "approved" && matches(order)) bridge.cancel(order.id, actor);
    }
    // One market on every account. Switching it off also cancels an order the terminal has not taken yet; open trades stay open.
    function setMarket(name, on, actor = "owner") {
        const market = MARKETS.find(item => item.name === name);
        if (!market || typeof on !== "boolean") throw new RangeError("Choose gold or bitcoin, and true or false");
        put("off:" + name, !on);
        for (const { bridge } of on ? [] : desks) cancelWaiting(bridge, actor, order => market.symbols.includes(order.symbol));
        return { switches: switches() };
    }
    const ofMode = mode => desks.filter(desk => desk.account.mode === mode), choiceKey = account => "real:" + accountKey(account);
    const passed = account => ofMode("demo").some(desk => brokerOf(desk.account.server) === brokerOf(account.server) && desk.readiness().ready);
    // The owner's choice ends as soon as the demo stops passing, so a later recovery cannot reopen the real account by itself.
    function realOpen(account) {
        if (!isSet(choiceKey(account))) return false;
        if (passed(account)) return true;
        put(choiceKey(account), false);
        return false;
    }
    // real: "missing" (not listed on the server), "testing", "ready" (waits for the owner) or "on".
    function accountChoice() {
        const live = ofMode("live"), on = live.some(({ account }) => realOpen(account));
        return { trading: on ? "live" : "demo", real: !live.length ? "missing" : on ? "on" : live.some(({ account }) => passed(account)) ? "ready" : "testing" };
    }
    function setAccount(mode, actor = "owner") {
        if (mode !== "demo" && mode !== "live") throw new RangeError("Choose demo or live");
        const live = ofMode("live"), ready = live.filter(({ account }) => passed(account));
        if (mode === "live" && !live.length) throw new ExecutionError("الحساب الحقيقي غير مضاف على الخادم.");
        if (mode === "live" && !ready.length) throw new ExecutionError("لم يجتز الحساب التجريبي الشروط بعد.");
        for (const { account } of mode === "live" ? ready : live) put(choiceKey(account), mode === "live");
        if (mode === "demo") for (const { bridge } of live) cancelWaiting(bridge, actor);
        return accountChoice();
    }
    try {
        for (const [mode, account] of [...accounts.map(item => ["demo", item]), ...real.map(item => ["live", item])]) {
            const desk = openAccount({ secret: mode === "live" ? liveSecret : secret, env, clock, ledgerPath, account, limits, agent, db, mode, gate: mode === "live" ? () => realOpen(account) : undefined, switchedOn, practising, highRisk: mode === "demo" ? highRisk : null, agentLots, marketState, scout: mode === "demo" ? scout : null, crowd: mode === "demo" ? newCrowd() : null, onEnter: mode === "demo" ? announce : undefined });
            desks.push(desk);
            if (desk.bridge.status().halted !== stopped()) desk.bridge.setHalted(stopped(), "system");
        }
    } catch (error) {
        close();
        throw error;
    }
    // Whether new decisions can come for a market now: not stopped, switched on, the AI model can be asked, and a demo
    // terminal is reporting its prices and has not reached its daily loss limit. An open trade is only a pause.
    const allowed = symbol => !stopped() && limits.has(symbol) && switchedOn(symbol);
    // High-risk gold decisions are not for customers, so for them there is no source.
    const deciding = symbol => allowed(symbol) && !(highRisk && symbol === "XAUUSD") && agent.available() &&
        ofMode("demo").some(desk => desk.feed.view(symbol).status === "connected" && !desk.guard.stopped() && !desk.bridge.status().dailyLossLimitReached);
    return { desks, setHalted, setMarket, switches, setPractice, practising, council: () => agent.council(), setAccount, accountChoice, close, mind: () => agent.mind(3),
        limits, allowed, deciding, highRisk, onEnter: follow => { followers.add(follow); return () => followers.delete(follow); } };
}

module.exports = { createDemoDesk, parseDemoAccounts };
