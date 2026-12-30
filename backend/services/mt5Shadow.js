"use strict";

// Paper trades of every rule on the prices a demo terminal reports, so the rules can be compared with each
// other and with the AI agent's choices. It places nothing: rows in a table, never an order.
// Every rule gets the same stop, target, spread limit, pause and candle trailing as the real queue. Results
// are in R: profit after the spread, divided by the first stop distance. Commission and slippage are not in it.
const { analyzeMt5 } = require("./mt5Analysis");
const { momentumSignal, momentumPlan, pricedPlan } = require("./mt5Momentum");
const { patternSides } = require("./mt5Patterns");
const { scalpSignals } = require("./mt5Scalp");
const { WAYS, carryAsia } = require("./mt5AsiaPaper");
const { NAME: BASKET, basketPlan, carryBasket } = require("./mt5BasketPaper");

const MINUTE = 60, HISTORY = 300, ANALYSIS_BARS = 100;
const VIDEO = Object.freeze({ look: 48, atrBars: 192, sweepAtr: 0.3 });
const AGENT = "agent";

const marketOf = symbol => symbol.startsWith("BTC") ? "bitcoin" : "gold";
const sided = value => value > 0 ? "buy" : value < 0 ? "sell" : null;

// The rules read from the settings screen of the video: a break of the last 48 candles, or a failed one, with RSI.
function videoSide(candles, rsi) {
    if (candles.length <= VIDEO.atrBars) return null;
    const last = candles.at(-1), before = candles.slice(-1 - VIDEO.look, -1);
    const high = Math.max(...before.map(bar => bar.high)), low = Math.min(...before.map(bar => bar.low));
    let ranges = 0;
    for (let i = candles.length - VIDEO.atrBars; i < candles.length; i++) {
        ranges += Math.max(candles[i].high, candles[i - 1].close) - Math.min(candles[i].low, candles[i - 1].close);
    }
    const sweep = VIDEO.sweepAtr * ranges / VIDEO.atrBars;
    if (low - last.low >= sweep && last.close > low && rsi < 45) return "buy";
    if (last.high - high >= sweep && last.close < high && rsi > 75) return "sell";
    if (last.close > high && rsi > 55) return "buy";
    return last.close < low && rsi < 45 ? "sell" : null;
}

// The side each rule would take on the last closed candle. The older rules were written for hourly candles;
// here they read one-minute candles, like the momentum rule. The three basic ones only ever buy.
function ruleSides(candles) {
    if (candles.length < ANALYSIS_BARS) return { atr: null, sides: {} };
    let a;
    try { a = analyzeMt5(candles); } catch { return { atr: null, sides: {} }; } // for example a flat market without a range
    return { atr: a.atr, sides: {
        channel: sided(a.channel), reentry: sided(a.reentry), pullback: sided(a.pullback),
        breakout: a.breakout ? "buy" : null, cross: a.cross ? "buy" : null, bounce: a.bounce ? "buy" : null,
        video: videoSide(candles, a.rsi)
    } };
}

// Carries one open trade over a closed candle. The stop is checked first, so a candle that touches both is a loss.
function carry(trade, bar) {
    const direction = trade.side === "buy" ? 1 : -1, add = direction > 0 ? 0 : trade.spread; // candles show the bid; a sell closes at the ask
    const worst = direction > 0 ? bar.low : bar.high + add, best = direction > 0 ? bar.high : bar.low + add, first = bar.open + add;
    if (direction * (worst - trade.stop) <= 0) return { exit: direction * (first - trade.stop) <= 0 ? first : trade.stop };
    if (direction * (best - trade.target) >= 0) return { exit: trade.target };
    return { stop: direction * (worst - trade.stop) > 0 ? worst : trade.stop };
}

// asia: a session breakout of its own (see mt5SessionBreakout.js). With it, both ways out of that breakout are compared too.
// basket: the owner's basket engine on hourly candles (see mt5BasketPaper.js).
function createShadow({ db, account, clock = Date.now, restSeconds, asia = null, basket = null }) {
    db.exec(`CREATE TABLE IF NOT EXISTS mt5_shadow_trades (
        id INTEGER PRIMARY KEY, account TEXT NOT NULL, symbol TEXT NOT NULL, strategy TEXT NOT NULL, side TEXT NOT NULL,
        opened INTEGER NOT NULL, entry REAL NOT NULL, stop REAL NOT NULL, target REAL NOT NULL, risk REAL NOT NULL, spread REAL NOT NULL,
        seen INTEGER NOT NULL, closed INTEGER, r REAL, void INTEGER NOT NULL DEFAULT 0) STRICT;
        CREATE INDEX IF NOT EXISTS mt5_shadow_lookup ON mt5_shadow_trades (account, symbol, strategy, id)`);
    const history = new Map();
    const running = db.prepare("SELECT * FROM mt5_shadow_trades WHERE account = ? AND symbol = ? AND closed IS NULL");
    const latest = db.prepare("SELECT opened, closed FROM mt5_shadow_trades WHERE account = ? AND symbol = ? AND strategy = ? ORDER BY id DESC LIMIT 1");
    const insert = db.prepare(`INSERT INTO mt5_shadow_trades (account, symbol, strategy, side, opened, entry, stop, target, risk, spread, seen)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const move = db.prepare("UPDATE mt5_shadow_trades SET stop = ?, seen = ? WHERE id = ?");
    const finish = db.prepare("UPDATE mt5_shadow_trades SET closed = ?, r = ?, void = ? WHERE id = ?");
    const totals = db.prepare(`SELECT strategy, symbol, COUNT(*) AS trades, SUM(r) AS totalR, SUM(r > 0) AS wins FROM mt5_shadow_trades
        WHERE account = ? AND closed IS NOT NULL AND void = 0 GROUP BY strategy, symbol ORDER BY strategy, symbol`);
    const seconds = () => Math.floor(clock() / 1000);

    function remember(symbol, candles) {
        const old = history.get(symbol) ?? [], joined = old.length && candles[0].time <= old.at(-1).time + MINUTE;
        const bars = joined ? [...old.filter(bar => bar.time < candles[0].time), ...candles] : candles;
        history.set(symbol, bars.slice(-HISTORY));
        return history.get(symbol);
    }

    function advance(symbol, candles) {
        for (const trade of running.all(account, symbol)) {
            // Candles went missing while the terminal or the server was off: the result cannot be known.
            if (candles[0].time > trade.seen + MINUTE) { finish.run(seconds(), null, 1, trade.id); continue; }
            let { stop, seen } = trade, exit;
            for (const bar of candles) {
                if (bar.time <= seen) continue;
                const now = { ...trade, stop, seen };
                const step = trade.strategy === BASKET && basket ? carryBasket(now, bar, basket.closedBefore(bar.time, now))
                    : WAYS.includes(trade.strategy) ? carryAsia(now, bar, history.get(symbol).filter(item => item.time <= bar.time)) : carry(now, bar);
                seen = bar.time;
                if (step.exit !== undefined) { exit = step.exit; break; }
                stop = step.stop;
            }
            if (exit === undefined) move.run(stop, seen, trade.id);
            else finish.run(seen + MINUTE, (trade.side === "buy" ? 1 : -1) * (exit - trade.entry) / trade.risk, 0, trade.id);
        }
    }

    function enter(strategy, symbol, plan, quote, bar) {
        const last = latest.get(account, symbol, strategy), now = seconds();
        if (!plan || (last && (last.closed === null || now - last.closed < restSeconds))) return;
        insert.run(account, symbol, strategy, plan.side, now, plan.referencePrice, plan.stopLoss, plan.takeProfit,
            Math.abs(plan.referencePrice - plan.stopLoss), quote.ask - quote.bid, bar);
    }

    // candles: the newest closed ones. quote: null when it is too old, too wide or too late to enter; open trades still advance.
    const step = db.transaction((symbol, candles, quote) => {
        const bars = remember(symbol, candles), bar = bars.at(-1).time;
        const pushed = basket && marketOf(symbol) === "gold" ? basket.observe(candles) : null; // before advance: open trades follow its hours
        advance(symbol, candles);
        const broken = asia && marketOf(symbol) === "gold" ? asia.observe(candles) : null; // it has to see every candle
        if (!quote) return;
        for (const way of broken ? WAYS : []) enter(way, symbol, momentumPlan(broken, quote), quote, bar);
        if (pushed) enter(BASKET, symbol, basketPlan(pushed, quote), quote, bar);
        const burst = momentumSignal(candles);
        if (burst) enter("momentum", symbol, momentumPlan(burst, quote), quote, bar);
        for (const signal of marketOf(symbol) === "gold" ? scalpSignals(candles) : []) enter(signal.rule, symbol, momentumPlan(signal, quote), quote, bar);
        for (const { atr, sides } of [ruleSides(bars), patternSides(marketOf(symbol), bars)]) {
            for (const [strategy, side] of Object.entries(sides)) {
                if (side) enter(strategy, symbol, pricedPlan({ side, atr }, quote), quote, bar);
            }
        }
    });
    // The same burst or scalp, but only when the AI agent chose to enter, at the price it had by then.
    const agentEntered = (symbol, plan, quote) => {
        const bar = history.get(symbol)?.at(-1).time;
        if (bar) enter(AGENT, symbol, plan, quote, bar);
    };
    const summary = () => totals.all(account).map(({ totalR, trades, wins, ...row }) =>
        ({ ...row, trades, winRate: wins / trades, averageR: totalR / trades, totalR }));
    return { step, agentEntered, summary };
}

module.exports = { createShadow, ruleSides, videoSide, carry };
