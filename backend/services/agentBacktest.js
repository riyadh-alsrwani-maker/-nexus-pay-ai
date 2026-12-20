"use strict";

// Demo-account replay: every trading agent trades its own paper account on the same candles.
// Signals use only candles up to the close of bar i; orders fill at the open of bar i + 1 (no look-ahead).
// Fees, slippage, ATR stops and the risk manager's veto apply to every account.

const { analyzeTechnicals } = require("./indicators");
const { detectRegimes } = require("./regimeHmm");

const ANALYSTS = Object.freeze({
    TECHNICAL_ANALYST: ["ema_trend", "supertrend"],
    MOMENTUM_ANALYST: ["macd", "rsi"],
    VOLATILITY_REGIME_ANALYST: ["adx_direction", "bollinger"],
    VOLUME_LIQUIDITY_ANALYST: ["obv", "vwap"]
});
const TEAM = "TRADING_CHIEF_STRATEGIST";
const REGIME = "REGIME_SWITCHING_STRATEGIST";
const BASELINE = "BUY_AND_HOLD";
const WINDOW = 250;
const MIN_TRADES = 30;

const DEFAULTS = Object.freeze({
    startingBalance: 10_000, riskPerTrade: 0.01, feeRate: 0.001, slippage: 0.0005,
    atrStopMultiple: 2, rewardRisk: 2, maxHoldBars: 48, allowShort: true, maxVolatility: 0.05,
    confidenceThreshold: 0.8, maxKellyRisk: 0.02,
    // Professional execution guards
    costFloorMultiple: 4,   // stop at least 4x the round-trip cost, so costs stay under 25% of 1R
    trendFilter: true,      // analysts and team trade only with the EMA200 trend
    teamAgreement: 0.6,     // chief strategist needs 60% of analyst votes aligned
    breakevenAtR: 1,        // after +1R the stop moves to breakeven plus costs
    trailAtrMultiple: 2.5,  // then a chandelier stop trails 2.5 x ATR from the best price
    cooldownBars: 3         // no new entry for 3 candles after a losing stop-out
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
    check(Number.isFinite(o.confidenceThreshold) && o.confidenceThreshold >= 0.5 && o.confidenceThreshold <= 0.99, "Confidence threshold must be 0.5–0.99");
    check(Number.isFinite(o.maxKellyRisk) && o.maxKellyRisk > 0 && o.maxKellyRisk <= 0.05, "Kelly risk cap must be above 0 and at most 5%");
    check(Number.isFinite(o.costFloorMultiple) && o.costFloorMultiple >= 0 && o.costFloorMultiple <= 20, "Cost floor multiple must be 0–20");
    check(typeof o.trendFilter === "boolean", "trendFilter must be true or false");
    check(Number.isFinite(o.teamAgreement) && o.teamAgreement >= 0.3 && o.teamAgreement <= 1, "Team agreement must be 0.3–1");
    check(Number.isFinite(o.breakevenAtR) && o.breakevenAtR >= 0 && o.breakevenAtR <= 5, "Breakeven trigger must be 0–5R (0 = off)");
    check(Number.isFinite(o.trailAtrMultiple) && o.trailAtrMultiple >= 0 && o.trailAtrMultiple <= 10, "Trailing ATR multiple must be 0–10 (0 = off)");
    check(Number.isInteger(o.cooldownBars) && o.cooldownBars >= 0 && o.cooldownBars <= 100, "Cooldown must be 0–100 candles");
    return o;
}

// Signals per bar for every agent, computed once and shared by all accounts.
// Regime desk: trade only when the HMM is at least `confidenceThreshold` sure of the regime.
function regimeSignal(hmm, a, candle, o) {
    if (!hmm || hmm.confidence < o.confidenceThreshold) return { side: 0, skipped: true };
    const { ema50, donchian20 } = a.indicators;
    if (hmm.regime === "TREND_UP") return { side: candle.close > ema50 ? 1 : 0 };
    if (hmm.regime === "TREND_DOWN") return { side: candle.close < ema50 ? -1 : 0 };
    if (hmm.regime === "SQUEEZE" && donchian20) {
        return { side: candle.close >= donchian20.upper ? 1 : candle.close <= donchian20.lower ? -1 : 0 };
    }
    return { side: 0 }; // CHOP: stand aside
}

// Signals for every agent at the close of candle i (uses candles up to i only).
function signalsAt(candles, i, options, regimes) {
    const a = analyzeTechnicals(candles.slice(i + 1 - WINDOW, i + 1));
    const votes = new Map(a.confluence.votes.map(v => [v.name, v.value]));
    const signals = {};
    for (const [agent, names] of Object.entries(ANALYSTS)) {
        signals[agent] = Math.sign(names.reduce((sum, name) => sum + (votes.get(name) ?? 0), 0));
    }
    const { bias, agreement } = a.confluence;
    signals[TEAM] = agreement >= options.teamAgreement ? (bias === "bullish" ? 1 : bias === "bearish" ? -1 : 0) : 0;
    const ema200 = a.indicators.ema200;
    if (options.trendFilter && ema200 !== null) {
        const trend = candles[i].close > ema200 ? 1 : -1;
        for (const agent of [...Object.keys(ANALYSTS), TEAM]) if (signals[agent] !== 0 && signals[agent] !== trend) signals[agent] = 0;
    }
    const regime = regimeSignal(regimes[i], a, candles[i], options);
    signals[REGIME] = regime.side;
    const veto = a.regime === "high_volatility" || a.indicators.atrPercent > options.maxVolatility;
    return { index: i, signals, veto, atr: a.indicators.atr14, regime: a.regime, hmm: regimes[i], skipped: Boolean(regime.skipped) };
}

function signalTimeline(candles, options) {
    const regimes = detectRegimes(candles);
    const rows = [];
    for (let i = WINDOW - 1; i < candles.length - 1; i++) rows.push(signalsAt(candles, i, options, regimes));
    return rows;
}

function runAccount(name, candles, timeline, o) {
    let cash = o.startingBalance;
    let position = null;
    let pending = null; // signal decided at a close, executed at the next open
    const trades = [];
    const equity = [];
    let fees = 0, vetoes = 0, barsInMarket = 0, skipped = 0, cooldownUntil = -1;
    // Capped half-Kelly from this account's own recent trades (in R multiples); fixed risk until 20 trades exist.
    const riskFraction = () => {
        if (name !== REGIME) return o.riskPerTrade;
        const recent = trades.slice(-50);
        if (recent.length < 20) return Math.min(o.riskPerTrade, o.maxKellyRisk) / 2;
        const wins = recent.filter(t => t.returnOnRisk > 0), losses = recent.filter(t => t.returnOnRisk <= 0);
        if (!wins.length) return 0.0025;
        if (!losses.length) return o.maxKellyRisk;
        const w = wins.length / recent.length;
        const b = (wins.reduce((s, t) => s + t.returnOnRisk, 0) / wins.length) / Math.abs(losses.reduce((s, t) => s + t.returnOnRisk, 0) / losses.length);
        const kelly = w - (1 - w) / b;
        return Math.min(o.maxKellyRisk, Math.max(0.0025, kelly / 2));
    };
    const markToMarket = price => cash + (position ? position.side * position.qty * (price - position.entry) : 0);

    const close = (price, bar, reason) => {
        const fill = price * (1 - position.side * o.slippage);
        const fee = fill * position.qty * o.feeRate;
        const pnl = position.side * position.qty * (fill - position.entry) - fee - position.entryFee;
        cash += position.side * position.qty * (fill - position.entry) - fee;
        fees += fee;
        if (reason === "stop" && pnl < 0) cooldownUntil = bar + o.cooldownBars;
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
                const roundTripCost = entry * 2 * (o.feeRate + o.slippage);
                const stopDistance = Math.max(o.atrStopMultiple * pending.atr, o.costFloorMultiple * roundTripCost);
                const equityNow = cash;
                let qty = (equityNow * riskFraction()) / stopDistance;
                qty = Math.min(qty, equityNow / entry); // no leverage
                if (qty > 0 && stopDistance > 0) {
                    const entryFee = entry * qty * o.feeRate;
                    cash -= entryFee;
                    fees += entryFee;
                    position = { side: pending.side, qty, entry, entryFee, bar, risk: stopDistance * qty, stopDistance, roundTripCost,
                        best: entry, stop: entry - pending.side * stopDistance, target: entry + pending.side * stopDistance * o.rewardRisk };
                }
            }
            pending = null;
        }
        // 2) manage the open position inside this candle (stop checked first: conservative)
        if (position) {
            barsInMarket++;
            const hitStop = position.side > 0 ? c.low <= position.stop : c.high >= position.stop;
            const hitTarget = position.side > 0 ? c.high >= position.target : c.low <= position.target;
            if (hitStop) close(position.stop, bar, position.side * (position.stop - position.entry) > 0 ? "trail" : "stop");
            else if (hitTarget) close(position.target, bar, "target");
            else if (bar - position.bar >= o.maxHoldBars) close(c.close, bar, "time");
        }
        // 2b) after the close: breakeven and chandelier trail, effective from the next candle
        if (position) {
            const p = position;
            p.best = p.side > 0 ? Math.max(p.best, c.high) : Math.min(p.best, c.low);
            const gainR = p.side * (p.best - p.entry) / p.stopDistance;
            if (o.breakevenAtR > 0 && gainR >= o.breakevenAtR) {
                const breakeven = p.entry + p.side * p.roundTripCost;
                p.stop = p.side > 0 ? Math.max(p.stop, breakeven) : Math.min(p.stop, breakeven);
                const atrNow = byIndex.get(bar)?.atr;
                if (o.trailAtrMultiple > 0 && atrNow) {
                    const trail = p.best - p.side * o.trailAtrMultiple * atrNow;
                    p.stop = p.side > 0 ? Math.max(p.stop, trail) : Math.min(p.stop, trail);
                }
            }
        }
        equity.push({ time: c.time ?? bar, equity: markToMarket(c.close) });
        // 3) decide at this close for the next open
        const row = byIndex.get(bar);
        if (row) {
            let side = name === BASELINE ? 1 : row.signals[name];
            if (side < 0 && !o.allowShort) side = 0;
            if (name === REGIME && row.skipped) skipped++;
            if (name !== BASELINE && row.veto && side !== 0) { vetoes++; side = 0; }
            if (name !== BASELINE && !position && side !== 0 && bar < cooldownUntil) side = 0;
            const wantsChange = position ? side !== position.side && side !== 0 : side !== 0;
            if (wantsChange) pending = { side, atr: row.atr };
        }
    }
    if (position) close(candles.at(-1).close, candles.length - 1, "end_of_test");
    equity[equity.length - 1].equity = cash;
    return { trades, equity, fees, vetoes, skipped, barsInMarket, bars: candles.length - first - 1 };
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
        feesPaid: run.fees, riskVetoes: run.vetoes, lowConfidenceSkips: run.skipped ?? 0, exposure: run.bars ? run.barsInMarket / run.bars : 0,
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
    const accounts = [TEAM, REGIME, ...Object.keys(ANALYSTS)].map(agent => {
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
        // Compact per-agent trade log for replay views (galaxy): exit time, P&L, R multiple, side.
        tradeLog: Object.fromEntries(accounts.map(a => [a.summary.agent, a.run.trades.slice(-400).map(t => ({
            time: t.exitTime, pnl: Math.round(t.pnl * 100) / 100, r: Math.round(t.returnOnRisk * 100) / 100, side: t.side === "long" ? 1 : -1
        }))])),
        regimeDesk: {
            current: timeline.at(-1).hmm,
            recentTrades: accounts[1].run.trades.slice(-25).reverse(),
            confidenceThreshold: o.confidenceThreshold
        },
        notes: [
            "Paper money on historical candles. Past results do not predict future results.",
            "Signals use closed candles only; orders fill at the next open with slippage and fees.",
            `Verdicts need at least ${MIN_TRADES} trades; smaller samples are labelled insufficient.`
        ]
    };
}

module.exports = { runAgentBacktest, signalsAt, readOptions, ANALYSTS, TEAM, REGIME, BASELINE, DEFAULTS, WINDOW };
