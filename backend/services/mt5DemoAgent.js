"use strict";

// The AI trading agent of the MT5 accounts. Code notices a momentum burst; the agent decides whether to
// enter and how much of the day's balance may be lost. It never sets the stop or the account. The volume is fixed too,
// except for high-risk demo trades, where it may choose one of the sizes that the server offers (see mt5TradeSize.js).
// Without a clear answer in time there is no trade.
const { momentumPlan } = require("./mt5Momentum");
const { countVotes, createScorebook } = require("./aiCouncil");
const { goldBehaviour } = require("./goldBehaviour");

const MAX_WAIT_MS = 60_000;         // momentum is over by then
const KEEP_MS = 10 * 60_000;
const DAILY_QUESTIONS = 60;         // each one is a paid model request
const RISK_LEVELS = Object.freeze({ buy: [5, 10, 15, 20, 30, 50], sell: [5, 10, 15] }); // the owner's levels, in percent
const LOWEST_RISK = 5;
const MAX_QUESTION = 4000;
const REMEMBERED = 6;
const CHOSE = Object.freeze({ wait: "the AI agent chose to wait: ", enter: "the AI agent chose to enter: " });
// What the code noticed, in words. Signals without a rule are momentum bursts.
const SETUPS = Object.freeze({
    momentum: "A fast one-minute momentum burst was detected.",
    powerCandle: "Scalping setup on closed one-minute candles: one large candle on at least double volume that closed near its end.",
    levelReject: "Scalping setup on closed one-minute candles: the low or high of the last hour was pierced and refused with a long wick.",
    engulfing: "High-risk setup on closed one-minute candles: a large candle swallowed the one before it at the edge of the last half hour.",
    vwapBounce: "High-risk setup on closed one-minute candles: the price came back to its volume-weighted average and was pushed away from it again.",
    quickBreak: "High-risk setup on closed one-minute candles: the price closed beyond the range of the last five minutes, in the direction of the last hour.",
    asiaBreakout: "The day's first quarter-hour candle closed beyond the range of the Asia session."
});
// The instructions of the high-risk mode, which trades gold on demo accounts only.
const SCALPER = Object.freeze([
    "Your job is to trade, not to study the chart. Enter in its direction, unless there is a concrete reason against this very trade.",
    "Reasons to wait: the price is already back through brokenLevel, the spread is above 30% of the stop, or your lessons show that this setup and side keep losing.",
    "Playbook: momentum, powerCandle and quickBreak follow a break; levelReject, engulfing and vwapBounce join a turn. Hold until the stop or the target.",
    "lessons in mind.accounts are your own results for each setup and side: trades, won, net dollars and lossesInARow. Do not repeat a trade that just lost for the same reason; say in why what is different now.",
    "Earlier tests of these entries lost money after the spread, so this is an experiment to learn from."
]);

// The Asia range breakout: one trade a day, with a wide stop.
const BREAKOUT = Object.freeze([
    "Your job is to trade this break, not to study the chart. Enter in its direction, unless there is a concrete reason against this very trade.",
    "Reasons to wait: the price is already back inside the range, beyond brokenLevel, or the spread is unusually wide. A quiet market is not a reason.",
    "On gold from 2023 to 2026 about three of four such trades reached the target, but one loss costs about three wins. Keep risk at 5 or 10.",
    "lessons in mind.accounts are your own results for each setup and side. Use them, and say in why what decided it."
]);

// Asked of every trade. Added for its reasoning; no test has shown yet that it improves the result.
const LAST_CHECK = "Last check before you answer: which one fact in this data would most likely make this trade lose? If it has already happened, wait. Use only the numbers given here and never invent one.";

// sizing: { sizes, loss, wild } when the agent chooses the number of contracts; loss is what one contract loses at the stop.
function question(symbol, signal, candles, quote, mind, sizing) {
    const closes = candles.map(bar => bar.close), last = closes.at(-1), hour = candles.slice(-60);
    const change = bars => Number(((last - closes.at(-1 - bars)) / signal.atr).toFixed(2));
    const strong = signal.side === "buy" ? "20, 30 or 50" : "15";
    const write = (shared, facts = true) => [
        ...(signal.fixed ? ["You are the high-risk gold scalper of a demo account. " + SETUPS[signal.rule ?? "momentum"], ...(signal.rule === "asiaBreakout" ? BREAKOUT : SCALPER), ...(facts ? goldBehaviour(signal.rule) : [])]
            : ["You are the trading agent of MetaTrader 5 accounts. Each entry of mind.accounts says demo or live; live is real money. " + SETUPS[signal.rule ?? "momentum"] + " Decide: enter in its direction, or wait.",
                "Past tests: such setups were close to break-even after the spread, so wait when the evidence is mixed."]),
        "risk is the highest total loss allowed today, in percent of the day's starting balance, for this trade to be taken. " + (sizing ? "The size is lowered until its loss at the stop fits this." : "It does not change the trade size."),
        "Allowed risk levels: " + RISK_LEVELS[signal.side].join(", ") + ". Normal momentum: 5 or 10. Only for strong, clean momentum: " + strong + ".",
        signal.fixed ? "The server fixes the " + (sizing ? "" : "volume, ") + "stop (" + signal.fixed.stop + " dollars), target (" + signal.fixed.target + " dollars) and spread limits."
            : "The server fixes the volume, stop (2 ATR), target and spread limits.",
        ...(sizing ? [(sizing.wild ? "The market is wild now, so larger sizes are offered. " : "") + "contracts is the size: one is 0.01 lot and loses about " + sizing.loss.toFixed(1) + " dollars at the stop. Allowed now: " + sizing.sizes.join(", ") +
            ". Larger only when the setup is clean and your lessons for it are positive; the smallest while they are negative or missing."] : []),
        "Gold and bitcoin on every account share one memory, given as mind: today's result in percent, open trades, recent results and your own last decisions. Weigh the total exposure and learn from it. mind.others is what the project's other trading agents hold and last decided.",
        LAST_CHECK,
        'Return raw JSON only: {"action":"enter","risk":number,' + (sizing ? '"contracts":number,' : "") + '"why":string} or {"action":"wait","risk":0,"why":string}. Write why in Arabic, one short sentence.',
        JSON.stringify({ symbol, direction: signal.side, bid: quote.bid, ask: quote.ask, atr: Number(signal.atr.toPrecision(4)),
            burstInAtr: Number(signal.moveAtr.toFixed(2)), volumeAgainstUsual: Number(signal.volumeRatio.toFixed(2)),
            changeInAtr: { minutes15: change(15), minutes30: change(30), minutes60: change(60) }, brokenLevel: signal.level,
            hourHigh: Math.max(...hour.map(bar => bar.high)), hourLow: Math.min(...hour.map(bar => bar.low)), lastCloses: closes.slice(-20), mind: shared })
    ].join("\n");
    // When the question would be too long for the task queue, the oldest decisions are left out first, then the other agents'
    // notes, then each account's oldest lessons, and the facts about gold last.
    let decisions = mind.decisions, text = write(mind);
    while (text.length > MAX_QUESTION && decisions.length) {
        decisions = decisions.slice(0, -1);
        text = write({ ...mind, decisions });
    }
    for (let kept = 6; text.length > MAX_QUESTION && kept >= 0; kept--) {
        text = write({ accounts: mind.accounts.map(account => (account.lessons ? { ...account, lessons: account.lessons.slice(0, kept) } : account)), decisions: [] });
    }
    return text.length > MAX_QUESTION ? write({ accounts: mind.accounts.map(({ lessons, lastResults, ...account }) => account), decisions: [] }, false) : text;
}

// Null unless the answer is exactly one of the allowed decisions. sizes: the allowed contracts, when the agent chooses them.
function parseDecision(text, side, sizes) {
    const raw = typeof text === "string" ? text.trim() : "", fence = /^`{3}(?:json)?\s*([\s\S]*?)\s*`{3}$/i.exec(raw);
    let data;
    try { data = JSON.parse(fence ? fence[1] : raw); } catch { return null; }
    const why = typeof data?.why === "string" ? data.why.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    if (!why) return null;
    const action = String(data.action).toLowerCase(); // the model may change the capitals
    if (action === "wait") return { action, why };
    if (action !== "enter" || !RISK_LEVELS[side].includes(data.risk) || (sizes && !sizes.includes(data.contracts))) return null;
    return { action, risk: data.risk, ...(sizes ? { contracts: data.contracts } : {}), why };
}

// The reply of a council: one text or error for each member. A member without a usable answer has no decision.
function parseVotes(text, members, side, sizes) {
    let answers;
    try { ({ answers } = JSON.parse(text)); } catch { answers = null; }
    return members.map(member => ({ member, decision: parseDecision((Array.isArray(answers) ? answers : []).find(item => item?.provider === member)?.text, side, sizes) }));
}

// council: the models that vote (see aiCouncil.js). Empty: the automation model decides alone.
// runtime: the owner's automation model ({ activeOwnerId, ready, submit, result }).
// accounts: () => the state of every account, without account numbers. Together with the saved decisions it is the
// one memory behind every question, whichever market or account raised it.
function createDemoAgent({ runtime, db, accounts = () => [], others = () => ({}), council = [], clock = Date.now }) {
    const asked = new Map(), book = council.length ? createScorebook({ db, clock }) : null;
    db.exec(`CREATE TABLE IF NOT EXISTS mt5_demo_decisions (key TEXT PRIMARY KEY, at INTEGER NOT NULL, symbol TEXT NOT NULL,
        direction TEXT NOT NULL, action TEXT NOT NULL, risk INTEGER, why TEXT NOT NULL) STRICT`);
    const remember = db.prepare("INSERT OR IGNORE INTO mt5_demo_decisions VALUES (?, ?, ?, ?, ?, ?, ?)");
    const recall = db.prepare("SELECT at, symbol, direction, action, risk, why FROM mt5_demo_decisions ORDER BY at DESC, rowid DESC LIMIT ?");
    const mind = (limit = REMEMBERED) => ({ accounts: accounts(), decisions: recall.all(limit).map(({ at, why, risk, ...rest }) =>
        ({ minutesAgo: Math.round((clock() - at) / 60_000), ...rest, ...(risk === null ? {} : { risk }), why: why.slice(0, 80) })) });
    const latest = db.prepare("SELECT at, direction, action, why FROM mt5_demo_decisions WHERE symbol = ? ORDER BY at DESC, rowid DESC LIMIT 1");
    // The newest saved decision for a market, for the owner's page after a restart. Null when there is none.
    function last(symbol) {
        const row = latest.get(symbol);
        return row ? { at: new Date(row.at).toISOString(), side: row.direction, decision: CHOSE[row.action] + row.why, saved: true } : null;
    }
    let day = null, used = 0;
    // Whether a question could be asked now: the model is on and the day's questions are not used up.
    function available() {
        const today = Math.floor(clock() / 86_400_000);
        if (today !== day) { day = today; used = 0; }
        return Boolean(runtime?.activeOwnerId()) && Boolean(runtime.ready()) && used < DAILY_QUESTIONS;
    }

    // source: the account whose candles will show how the question ended. It stays on the server.
    // Accounts that see the same burst share one question. Returns its key, or null when the agent cannot be asked.
    function ask(symbol, signal, candles, quote, source = "", sizing) {
        const now = clock(), key = [symbol, signal.side, candles.at(-1).time, ...(signal.fixed ? ["high-risk"] : [])].join(":");
        if (asked.has(key)) return key;
        for (const [old, { at }] of asked) if (now - at > KEEP_MS) asked.delete(old);
        if (!available()) return null;
        const owner = runtime.activeOwnerId();
        const task = runtime.submit(owner, "CENTRAL_ORCHESTRATOR", question(symbol, signal, candles, quote, { ...mind(), others: others() }, sizing),
            { decisionRisks: RISK_LEVELS[signal.side], ...(sizing ? { decisionSizes: sizing.sizes } : {}), ...(book ? { council: Object.fromEntries(council.map(name => [name, book.lessons(name)])) } : {}) });
        if (!task) return null;
        used++;
        const plan = book && !signal.fixed && momentumPlan(signal, quote); // the scorebook trails its stop, a high-risk trade does not
        if (plan) book.open(key, source, symbol, plan, quote, candles.at(-1).time);
        asked.set(key, { owner, task, at: now, side: signal.side, symbol, sizes: sizing?.sizes });
        return key;
    }
    function answer(key) {
        const entry = asked.get(key);
        if (!entry || clock() - entry.at > MAX_WAIT_MS) return { problem: "the AI agent did not answer in time" };
        const { status, text } = runtime.result(entry.owner, entry.task) ?? { status: "failed" };
        if (status === "failed") return { problem: "the AI agent's model failed" };
        if (status !== "completed") return { waiting: true };
        let decision;
        if (book) {
            const votes = parseVotes(text, council, entry.side, entry.sizes);
            book.record(key, votes);
            decision = countVotes(votes);
        } else decision = parseDecision(text, entry.side, entry.sizes);
        if (decision) remember.run(key, entry.at, entry.symbol, entry.side, decision.action, decision.risk ?? null, decision.why);
        return decision ? { decision } : { problem: "the AI agent's answer was not usable" };
    }
    return { ask, answer, mind, last, available, observe: (source, symbol, candles) => book?.observe(source, symbol, candles),
        council: () => book?.summary(council) ?? null };
}

module.exports = { createDemoAgent, parseDecision, RISK_LEVELS, LOWEST_RISK };
