"use strict";

// The strategy lab: every contender runs through one loop, on closed candles, with one balance, one cost model and the command room's own risk gate.
// It reads arrays and returns numbers; it fetches nothing and places nothing.
const E = require("../public/academy/engine");
const { riskGate, RULES } = require("./commandRoom");

const HOUR = 3_600_000, WARM = 300, DAY = 24;
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

// Rolling values at i use candles up to and including i, never later ones.
function indicators(candles) {
    const closes = candles.map(c => c.close), n = candles.length, vwap = new Array(n).fill(null), burst = new Array(n).fill(null);
    let pv = 0, vol = 0;
    for (let i = 0; i < n; i++) {
        const c = candles[i], typical = (c.high + c.low + c.close) / 3; pv += typical * c.volume; vol += c.volume;
        if (i >= DAY) { const o = candles[i - DAY]; pv -= (o.high + o.low + o.close) / 3 * o.volume; vol -= o.volume; }
        if (i >= DAY - 1) { vwap[i] = vol > 1e-9 ? pv / vol : c.close; burst[i] = vol > 1e-9 ? c.volume / (vol / DAY) : 0; }
    }
    return { closes, e20: E.ema(closes, 20), e50: E.ema(closes, 50), e200: E.ema(closes, 200), rsi: E.rsi(closes), atr: E.atr(candles), vwap, burst };
}
const highest = (closes, i, span) => { let top = -Infinity; for (let k = i - span; k < i; k++) if (closes[k] > top) top = closes[k]; return top; };
const TRIGGERS = {
    breakout: { name: "اختراق أعلى إغلاق في 48 ساعة", at: (x, i) => x.closes[i] > highest(x.closes, i, 48) },
    cross: { name: "تقاطع متوسط 20 فوق متوسط 50", at: (x, i) => x.e20[i] > x.e50[i] && x.e20[i - 1] <= x.e50[i - 1] },
    bounce: { name: "خروج RSI من تحت 30", at: (x, i) => x.rsi[i] >= 30 && x.rsi[i - 1] < 30 }
};
const FILTERS = {
    trend: { name: "EMA 50 فوق EMA 200", at: (x, i) => x.e50[i] > x.e200[i] },
    rsi: { name: "RSI دون 70", at: (x, i) => x.rsi[i] < 70 },
    vwap: { name: "السعر فوق VWAP 24 ساعة", at: (x, i) => x.closes[i] > x.vwap[i] },
    volume: { name: "حجم يفوق المعتاد 1.5 مرة", at: (x, i) => x.burst[i] >= 1.5 },
    atr: { name: "ATR يكفي لتغطية التكاليف", at: (x, i) => x.atr[i] / x.closes[i] >= 0.004 }
};
const rule = ({ trigger, filters = [], stop, target }) => ({ stop, target, at: (x, i) => TRIGGERS[trigger].at(x, i) && filters.every(f => FILTERS[f].at(x, i)) });

// The rules the live paper room already trades by (desk.js): trend, three of four readings, a 20-candle breakout, calm volatility and the time machine.
function roomRule() {
    return { stop: 2, target: 4, at(x, i, candles) {
        if (!(x.closes[i] > highest(x.closes, i, 20)) || x.atr[i] / x.closes[i] > 0.035) return false;
        const seen = E.readMarket(candles.slice(i - 259, i + 1));
        if (seen.lobes[0].state !== "up" || seen.lobes.slice(0, 4).filter(l => l.state === "up").length < 3 || seen.volatilityRank >= 0.95) return false;
        const entry = x.closes[i]; return !E.timeMachine(candles.slice(i - 599 < 0 ? 0 : i - 599, i + 1), { entry, stop: entry - 2 * x.atr[i], target: entry + 4 * x.atr[i], replays: 1000 }).verdict.endsWith("stop");
    } };
}

// Decide on the close of candle i, pay the open of i+1 with slippage and fees; when one candle touches both levels the stop is counted.
function simulate(candles, x, strategy, { from = 0, to = Infinity, hours = RULES.hours, start = RULES.start, gated = true } = {}) {
    const time = i => candles[i].ms, trades = [], curve = [], blocked = {};
    let cash = start, open = null, signals = 0, refused = 0;
    const first = Math.max(WARM, candles.findIndex(c => c.ms >= from)), history = [];
    const close = (exit, ended, i) => { const got = open.units * exit * (1 - RULES.fee); cash += got; trades.push({ opened: open.time, closed: time(i), pnl: got - open.paid, r: (got - open.paid) / open.risk, ended }); open = null; };
    for (let i = first; i < candles.length - 1 && time(i + 1) < to; i++) {
        const next = candles[i + 1];
        if (!open && next.ms - candles[i].ms === HOUR && candles[i].volume > 0 && strategy.at(x, i, candles)) {
            signals++;
            const ask = next.open, atr = x.atr[i], equity = cash, since = history.length > DAY ? history.at(-DAY - 1) : start;
            const proposal = { symbol: "LAB", entry: ask, stop: ask - strategy.stop * atr, target: ask + strategy.target * atr };
            // Liquidity and freshness belong to the live feed, so they are set to pass here and listed among the assumptions.
            const gate = riskGate({ proposal, quote: { ask, bid: ask, volume: RULES.minVolume, time: 0 }, atr, account: { equity, cash }, open: [], dayStart: since, proposedAt: 0, now: 0 });
            if (gate.pass || !gated) { const { units, paid, loss } = gate.order; if (units > 0) { open = { units, paid, risk: units * loss, stop: proposal.stop, target: proposal.target, time: next.ms }; cash -= paid; } }
            else { refused++; for (const c of gate.checks) if (!c.pass) blocked[c.id] = (blocked[c.id] ?? 0) + 1; }
        }
        if (open) {
            if (next.low <= open.stop) close(Math.min(open.stop, next.open) * (1 - RULES.slip), "stop", i + 1);
            else if (next.high >= open.target) close(open.target, "target", i + 1);
            else if (next.ms - open.time >= hours * HOUR) close(next.close * (1 - RULES.slip), "time", i + 1);
        }
        const equity = cash + (open ? open.units * next.close * (1 - RULES.fee) : 0); history.push(equity); curve.push([next.ms, equity]);
    }
    const unrealized = open ? curve.at(-1)[1] - cash - open.paid : 0;
    return { trades, curve, signals, refused, blocked, unrealized, open: Boolean(open) };
}
// Buy once with the same largest share a trade may take, pay the same costs, and never sell.
function hold(candles, { from = 0, to = Infinity, start = RULES.start, share = RULES.share } = {}) {
    const first = Math.max(WARM, candles.findIndex(c => c.ms >= from)) + 1, paid = start * share, units = paid / (candles[first].open * (1 + RULES.slip) * (1 + RULES.fee)), curve = [];
    for (let i = first; i < candles.length && candles[i].ms < to; i++) curve.push([candles[i].ms, start - paid + units * candles[i].close * (1 - RULES.fee)]);
    return { trades: [], curve, signals: 1, refused: 0, blocked: {}, unrealized: curve.at(-1)[1] - start, open: true };
}

function drawdown(curve) { let peak = -Infinity, worst = 0; for (const [, e] of curve) { peak = Math.max(peak, e); worst = Math.max(worst, 1 - e / peak); } return worst; }
function score(run, start = RULES.start) {
    const r = run.trades.map(t => t.r), n = r.length, avg = n ? mean(r) : null, sd = n > 1 ? Math.sqrt(r.reduce((s, v) => s + (v - avg) ** 2, 0) / (n - 1)) : null, end = run.curve.at(-1)?.[1] ?? start;
    return { net: end / start - 1, realized: run.trades.reduce((s, t) => s + t.pnl, 0), unrealized: run.unrealized, drawdown: drawdown(run.curve), trades: n, winRate: n ? run.trades.filter(t => t.pnl > 0).length / n : null, averageR: avg, t: sd ? avg / (sd / Math.sqrt(n)) : null, signals: run.signals, refused: run.refused, blocked: run.blocked, enough: n >= RULES.judgeAfter };
}
// Months are labelled afterwards, for the report only; no strategy sees the label.
function regimes(candles, run, { from, to, edge }) {
    const month = ms => new Date(ms).toISOString().slice(0, 7), price = {}, worth = {};
    for (const c of candles) if (c.ms >= from && c.ms < to) (price[month(c.ms)] ??= [c.open, 0])[1] = c.close;
    for (const [ms, e] of run.curve) (worth[month(ms)] ??= [e, 0])[1] = e;
    const out = { up: { months: 0, growth: 1 }, down: { months: 0, growth: 1 }, range: { months: 0, growth: 1 } }; let before = RULES.start;
    for (const m of Object.keys(price)) { if (!worth[m]) continue; const move = price[m][1] / price[m][0] - 1, kind = move > edge ? "up" : move < -edge ? "down" : "range"; out[kind].months++; out[kind].growth *= worth[m][1] / before; before = worth[m][1]; }
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { months: v.months, net: v.growth - 1 }]));
}
// The check Freqtrade calls lookahead analysis, written here from the idea: a signal must not change when the future is cut away.
function lookahead(candles, strategy, points) {
    const full = indicators(candles); let changed = 0;
    for (const i of points) { const cut = candles.slice(0, i + 1); if (Boolean(strategy.at(full, i, candles)) !== Boolean(strategy.at(indicators(cut), i, cut))) changed++; }
    return { checked: points.length, changed };
}
// A contender is adopted only when it gained after costs, on enough trades, beyond chance, beyond luck, beyond the simple rule and beyond holding, and had not already lost before.
function verdict({ results, luck }) {
    const s = results.improved.final, tests = { enough: s.enough, gained: s.net > 0, chance: (s.t ?? 0) >= 2, luck: s.net > luck.p95, reference: s.net > results.reference.final.net, current: s.net > results.current.final.net, hold: s.net > results.hold.final.net, before: results.improved.train.net > 0 && results.improved.tune.net > 0 };
    return { adopt: Object.values(tests).every(Boolean), tests };
}
module.exports = { verdict, indicators, simulate, hold, score, regimes, lookahead, rule, roomRule, TRIGGERS, FILTERS, WARM, HOUR };
