"use strict";

// Demo-account replay: every trading agent trades its own paper account on the same candles.
// Signals use only candles up to the close of bar i; orders fill at the open of bar i + 1 (no look-ahead).
// Fees, slippage, ATR stops and the risk manager's veto apply to every account.

const { analyzeTechnicals } = require("./indicators");

const ANALYSTS = Object.freeze({
    TECHNICAL_ANALYST: ["ema_trend", "supertrend"],
    MOMENTUM_ANALYST: ["macd", "rsi"],
    VOLATILITY_REGIME_ANALYST: ["adx_direction", "bollinger"],
    VOLUME_LIQUIDITY_ANALYST: ["obv", "vwap"]
});
const TEAM = "TRADING_CHIEF_STRATEGIST";
const BASELINE = "BUY_AND_HOLD";
const WINDOW = 250;
const MIN_TRADES = 30;

const DEFAULTS = Object.freeze({
    startingBalance: 10_000, riskPerTrade: 0.01, feeRate: 0.001, slippage: 0.0005,
    atrStopMultiple: 2, rewardRisk: 2, maxHoldBars: 48, allowShort: true, maxVolatility: 0.05
});

function readOptions(input = {}) {
    const o = { ...DEFAULTS, ...input };
    const check = (ok, message) => { if (!ok) throw new RangeError(message); };
    check(Number.isFinite(o.startingBalance) && o.startingBalance >= 100 && o.startingBalance <= 1e9, "Starting balance must be 100–1,000,000,000");
    check(Number.isFinite(o.riskPerTrade) && o.riskPerTrade > 0 && o.riskPerTrade <= 0.05, "Risk per trade must be above 0 and at most 5%");
    check(Number.isFinite(o.feeRate) && o.feeRate >= 0 && o.feeRate <= 0.01, "Fee rate must be 0–1%");
    check(Number.isFinite(o.slippage) && o.slippage >= 0 && o.slippage <= 0.01, "Slippage must be 0–1%");
    check(Number.isFinite(o.atrStopMultiple) && o.atrStopMultiple >= 0.5 && o.atrStopMultiple <= 10, "ATR stop multiple must be 0.5–10");
    check(Number.isFinite(o.rewardRisk) && o.rewardRisk >= 0.5 && o.rewardRisk <= 10, "Reward-to-risk must be 0.5–10");
    check(Number.isInteger(o.maxHoldBars) && o.maxHoldBars >= 1 && o.maxHoldBars <= 1000, "Max hold must be 1–1000 candles");
    check(typeof o.allowShort === "boolean", "allowShort must be true or false");
    return o;
}

// Signals per bar for every agent, computed once and shared by all accounts.
function signalTimeline(candles, options) {
    const rows = [];
    for (let i = WINDOW - 1; i < candles.length - 1; i++) {
        const a = analyzeTechnicals(candles.slice(i + 1 - WINDOW, i + 1));
        const votes = new Map(a.confluence.votes.map(v => [v.name, v.value]));
        const signals = {};
        for (const [agent, names] of Object.entries(ANALYSTS)) {
            signals[agent] = Math.sign(names.reduce((sum, name) => sum + (votes.get(name) ?? 0), 0));
        }
        const { bias, agreement } = a.confluence;
        signals[TEAM] = agreement >= 0.5 ? (bias === "bullish" ? 1 : bias === "bearish" ? -1 : 0) : 0;
        const veto = a.regime === "high_volatility" || a.indicators.atrPercent > options.maxVolatility;
        rows.push({ index: i, signals, veto, atr: a.indicators.atr14, regime: a.regime });
    }
    return rows;
}

function runAccount(name, candles, timeline, o) {
    let cash = o.startingBalance;
    let position = null;
    let pending = null; // signal decided at a close, executed at the next open
    const trades = [];
    const equity = [];
    let fees = 0, vetoes = 0, barsInMarket = 0;
    const markToMarket = price => cash + (position ? position.side * position.qty * (price - position.entry) : 0);

    const close = (price, bar, reason) => {
        const fill = price * (1 - position.side * o.slippage);
        const fee = fill * position.qty * o.feeRate;
        const pnl = position.side * position.qty * (fill - position.entry) - fee - position.entryFee;
        cash += position.side * position.qty * (fill - position.entry) - fee;
        fees += fee;
        trades.push({ side: position.side > 0 ? "long" : "short", entryTime: candles[position.bar].time ?? position.bar,
            exitTime: candles[bar].time ?? bar, entry: position.entry, exit: fill, qty: position.qty, pnl,
            returnOnRisk: pnl / position.risk, bars: bar - position.bar, reason });
        position = null;
    };

    const byIndex = new Map(timeline.map(row => [row.index, row]));
    const first = timeline[0].index;
    for (let bar = first + 1; bar < candles.length; bar++) {
        const c = candles[bar];
        const open = c.open ?? candles[bar - 1].close;
        // 1) execute yesterday's decision at today's open
        if (pending) {
            if (position && (pending.side !== position.side)) close(open, bar, "signal_change");
            if (!position && pending.side !== 0) {
                const entry = open * (1 + pending.side * o.slippage);
                const stopDistance = o.atrStopMultiple * pending.atr;
                const equityNow = cash;
                let qty = (equityNow * o.riskPerTrade) / stopDistance;
                qty = Math.min(qty, equityNow / entry); // no leverage
                if (qty > 0 && stopDistance > 0) {
                    const entryFee = entry * qty * o.feeRate;
                    cash -= entryFee;
                    fees += entryFee;
                    position = { side: pending.side, qty, entry, entryFee, bar, risk: stopDistance * qty,
                        stop: entry - pending.side * stopDistance, target: entry + pending.side * stopDistance * o.rewardRisk };
                }
            }
            pending = null;
        }
        // 2) manage the open position inside this candle (stop checked first: conservative)
        if (position) {
            barsInMarket++;
            const hitStop = position.side > 0 ? c.low <= position.stop : c.high >= position.stop;
            const hitTarget = position.side > 0 ? c.high >= position.target : c.low <= position.target;
            if (hitStop) close(position.stop, bar, "stop");
            else if (hitTarget) close(position.target, bar, "target");
            else if (bar - position.bar >= o.maxHoldBars) close(c.close, bar, "time");
        }
        equity.push({ time: c.time ?? bar, equity: markToMarket(c.close) });
        // 3) decide at this close for the next open
        const row = byIndex.get(bar);
        if (row) {
            let side = name === BASELINE ? 1 : row.signals[name];
            if (side < 0 && !o.allowShort) side = 0;
            if (name !== BASELINE && row.veto && side !== 0) { vetoes++; side = 0; }
            const wantsChange = position ? side !== position.side && side !== 0 : side !== 0;
            if (wantsChange) pending = { side, atr: row.atr };
        }
    }
    if (position) close(candles.at(-1).close, candles.length - 1, "end_of_test");
    equity[equity.length - 1].equity = cash;
    return { trades, equity, fees, vetoes, barsInMarket, bars: candles.length - first - 1 };
}

function buyAndHold(candles, first, o) {
    const entry = (candles[first + 1].open ?? candles[first].close) * (1 + o.slippage);
    const qty = o.startingBalance / (entry * (1 + o.feeRate));
    const entryFee = entry * qty * o.feeRate;
    const equity = [];
    for (let bar = first + 1; bar < candles.length; bar++) {
        equity.push({ time: candles[bar].time ?? bar, equity: o.startingBalance - entryFee + qty * (candles[bar].close - entry) });
    }
    const exit = candles.at(-1).close * (1 - o.slippage);
    const exitFee = exit * qty * o.feeRate;
    const pnl = qty * (exit - entry) - entryFee - exitFee;
    equity[equity.length - 1].equity = o.startingBalance + pnl;
    return { trades: [{ side: "long", entry, exit, qty, pnl, returnOnRisk: null, bars: equity.length, reason: "end_of_test" }],
        equity, fees: entryFee + exitFee, vetoes: 0, barsInMarket: equity.length, bars: equity.length };
}

function maxDrawdown(equity) {
    let peak = -Infinity, worst = 0;
    for (const { equity: e } of equity) {
        peak = Math.max(peak, e);
        worst = Math.min(worst, e / peak - 1);
    }
    return worst;
}

function summarize(agent, run, o) {
    const { trades } = run;
    const final = run.equity.at(-1).equity;
    const wins = trades.filter(t => t.pnl > 0), losses = trades.filter(t => t.pnl <= 0);
    const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
    const grossLoss = -losses.reduce((s, t) => s + t.pnl, 0);
    const returns = run.equity.slice(1).map((p, i) => p.equity / run.equity[i].equity - 1);
    const mean = returns.reduce((s, r) => s + r, 0) / (returns.length || 1);
    const sd = Math.sqrt(returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length || 1));
    const profitFactor = grossLoss === 0 ? (grossWin > 0 ? null : 0) : grossWin / grossLoss;
    const netPnl = final - o.startingBalance;
    let verdict;
    if (agent === BASELINE) verdict = "baseline";
    else if (trades.length < MIN_TRADES) verdict = "insufficient_sample";
    else if (netPnl > 0 && (profitFactor === null || profitFactor >= 1.2)) verdict = "promising";
    else if (netPnl > 0) verdict = "marginal";
    else verdict = "losing";
    return {
        agent, verdict,
        startingBalance: o.startingBalance, finalBalance: final, netPnl, returnPct: netPnl / o.startingBalance,
        trades: trades.length, winRate: trades.length ? wins.length / trades.length : null,
        averageWin: wins.length ? grossWin / wins.length : null, averageLoss: losses.length ? -grossLoss / losses.length : null,
        profitFactor, expectancyPerTrade: trades.length ? netPnl / trades.length : null,
        averageR: trades.length && agent !== BASELINE ? trades.reduce((s, t) => s + t.returnOnRisk, 0) / trades.length : null,
        maxDrawdown: maxDrawdown(run.equity), sharpePerBar: sd > 0 ? mean / sd : null,
        feesPaid: run.fees, riskVetoes: run.vetoes, exposure: run.bars ? run.barsInMarket / run.bars : 0,
        exits: trades.reduce((m, t) => ({ ...m, [t.reason]: (m[t.reason] ?? 0) + 1 }), {})
    };
}

function downsample(points, max = 240) {
    if (points.length <= max) return points;
    const step = (points.length - 1) / (max - 1);
    return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}

function runAgentBacktest(candles, input) {
    const o = readOptions(input);
    if (!Array.isArray(candles) || candles.length < WINDOW + 50 || candles.length > 1000) {
        throw new RangeError(`Supply ${WINDOW + 50}–1000 chronological candles`);
    }
    analyzeTechnicals(candles.slice(0, WINDOW)); // validates shape early
    analyzeTechnicals(candles.slice(-WINDOW));
    const timeline = signalTimeline(candles, o);
    const first = timeline[0].index;
    const accounts = [TEAM, ...Object.keys(ANALYSTS)].map(agent => {
        const run = runAccount(agent, candles, timeline, o);
        return { summary: summarize(agent, run, o), run };
    });
    const hold = buyAndHold(candles, first, o);
    const baseline = summarize(BASELINE, hold, o);
    for (const { summary } of accounts) {
        // Risk-adjusted comparison: return per unit of drawdown versus simply holding.
        const score = r => r.returnPct / Math.max(Math.abs(r.maxDrawdown), 0.01);
        summary.beatsBaseline = summary.netPnl > 0 && score(summary) > score(baseline);
    }
    const ranking = accounts.map(a => a.summary).sort((a, b) => b.netPnl - a.netPnl);
    const team = accounts[0];
    return {
        mode: "paper_demo_account",
        basis: "historical_replay",
        period: { from: candles[first + 1].time ?? first + 1, to: candles.at(-1).time ?? candles.length - 1, bars: candles.length - first - 1 },
        options: o,
        team: team.summary,
        baseline,
        ranking,
        equityCurves: Object.fromEntries([...accounts.map(a => [a.summary.agent, downsample(a.run.equity)]), [BASELINE, downsample(hold.equity)]]),
        recentTrades: team.run.trades.slice(-25).reverse(),
        notes: [
            "Paper money on historical candles. Past results do not predict future results.",
            "Signals use closed candles only; orders fill at the next open with slippage and fees.",
            `Verdicts need at least ${MIN_TRADES} trades; smaller samples are labelled insufficient.`
        ]
    };
}

module.exports = { runAgentBacktest, ANALYSTS, TEAM, BASELINE, DEFAULTS };
