"use strict";

// Pure shadow study. No bridge, account balance, network, or model credentials.
const { indicators } = require("./strategyLab");
const HOUR = 3600, COST = 0.001, MIN_SAMPLE = 12;
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const names = {
    structure: "كسر هيكل السعر", sweep: "اختراق كاذب وعودة", weighted: "عودة للمتوسط المرجّح بالتكات",
    expansion: "اختراق مع توسع النطاق", frames: "توافق الساعة وأربع ساعات",
    adaptive: "اختراق بفترة متغيرة", ensemble: "تصويت مرجّح بالأداء السابق", policy: "سياسة تجريبية حسب حالة السوق"
};
function features(bars, x, i) {
    const b = bars[i], prior = bars.slice(i - 20, i);
    const high = Math.max(...prior.map(c => c.high)), low = Math.min(...prior.map(c => c.low));
    const atr = x.atr[i - 1], eps = b.close * 1e-10;
    const sign = n => Math.abs(n) <= eps ? 0 : Math.sign(n);
    const anomaly = atr <= eps || b.high - b.low > 4 * atr || Math.abs(b.open - bars[i-1].close) > 3 * atr;
    const trend = sign(x.e20[i] - x.e50[i]);
    const regime = anomaly ? "blocked" : Math.abs(x.e20[i] - x.e50[i]) < 0.6 * atr ? "range" : trend > 0 ? "up" : "down";
    // Compare the short trend with the last two completed UTC H4 closes.
    const end = i - ((b.time / HOUR + 1) % 4);
    const slow = sign(bars[end].close - bars[end-4].close);
    const fast = sign(b.close - bars[i-1].close);
    const structure = b.close > high + eps ? 1 : b.close < low - eps ? -1 : 0;
    const inside = b.close > low && b.close < high;
    const sweep = inside ? Number(b.low < low) - Number(b.high > high) : 0;
    const hasVolume = bars.slice(i-23, i+1).some(c => c.volume > 0);
    const deviation = x.vwap[i] - b.close;
    const signals = {
        structure, sweep,
        weighted: !hasVolume ? null : regime === "range" && Math.abs(deviation) > atr && fast === sign(deviation) ? fast : 0,
        expansion: b.high - b.low > 1.5 * atr ? structure : 0,
        frames: slow === fast && fast === trend ? fast : 0
    };
    return { regime, signals, atr, anomaly };
}

// Resample contiguous blocks of observed paper P&L, not live profit forecasts.
function stress(returns) {
    if (returns.length < 20) return null;
    let seed = 13579;
    const paths = [];
    for (let p = 0; p < 500; p++) {
        let equity = 1, peak = 1, dd = 0;
        for (let j = 0; j < returns.length; j += 4) {
            seed = (1664525 * seed + 1013904223) >>> 0;
            const start = Math.floor(seed / 4294967296 * (returns.length - 3));
            for (let k = 0; k < 4 && j+k < returns.length; k++) {
                equity *= 1 + returns[start+k];
                peak = Math.max(peak, equity);
                dd = Math.max(dd, 1 - equity / peak);
            }
        }
        paths.push(dd);
    }
    return paths.sort((a,b) => a-b)[474];
}

// Optional timestamped observations from the authenticated sender. Never infer
// aggressor volume, open interest or sentiment from a price candle.
function context(snapshot, symbol, now) {
    const values = {};
    if (snapshot && snapshot.symbol === symbol && Number.isSafeInteger(snapshot.time) &&
        snapshot.time <= now && snapshot.time >= now - 90) {
        const positive = v => Number.isFinite(v) && v >= 0 && v < 1e30;
        const { buyVolume, sellVolume, openInterest, bidDepth, askDepth, newsScore, previousCvd } = snapshot;
        if (positive(buyVolume) && positive(sellVolume) && buyVolume + sellVolume > 0) {
            values.delta = buyVolume - sellVolume;
            if (Number.isFinite(previousCvd) && Math.abs(previousCvd) < 1e30) values.CVD = previousCvd + values.delta;
        }
        if (positive(openInterest)) values["Open Interest"] = openInterest;
        if (positive(bidDepth) && positive(askDepth) && bidDepth + askDepth > 0)
            values["Depth Imbalance"] = (bidDepth - askDepth) / (bidDepth + askDepth);
        if (Number.isFinite(newsScore) && Math.abs(newsScore) <= 1) values.News = newsScore;
    }
    return { values, unavailable: ["CVD","Open Interest","Depth Imbalance","News"].filter(k => !(k in values)) };
}

function study(candles, quote) {
    // Input OHLC validated by analyzeMt5. Never bridge a session gap with synthetic prices.
    let first = candles.length - 1;
    while (first > 0 && candles[first].time - candles[first-1].time === HOUR) first--;
    const bars = candles.slice(first), n = bars.length;
    if (n < 80 || bars[0].time % HOUR) return { mode: "research", blocked: "history", bars: n };
    const x = indicators(bars);
    const ledger = Object.fromEntries(Object.keys(names).map(id => [id, []]));
    const states = new Map();
    // Select among prespecified channel periods with a smoothed posterior.
    const periods = [10,20,40].map(span => ({ span, wins:0, count:0, net:0 }));
    let last;
    for (let i = 59; i < n; i++) {
        const { regime, signals, atr, anomaly } = features(bars, x, i);
        const b = bars[i];
        for (const arm of periods) {
            const window = bars.slice(i-arm.span, i);
            arm.side = b.close > Math.max(...window.map(c => c.high)) ? 1 :
                b.close < Math.min(...window.map(c => c.low)) ? -1 : 0;
        }
        const posterior = a => (a.wins + 1) / (a.count + 2);
        const best = periods.filter(a => a.count >= MIN_SAMPLE && a.net > 0 && posterior(a) > 0.5)
            .sort((a,b) => posterior(b) - posterior(a))[0];
        signals.adaptive = best?.side ?? 0;
        // Collapse correlated breakout votes. Beta(1,1) posterior over net wins.
        const votes = [];
        for (const id of ["structure", "sweep", "weighted", "frames"]) {
            const r = ledger[id];
            if (!signals[id] || r.length < MIN_SAMPLE || mean(r) <= 0) continue;
            const weight = (1 + r.filter(v => v > 0).length) / (2 + r.length);
            if (weight > 0.5) votes.push(signals[id] * weight);
        }
        signals.ensemble = votes.length >= 2 && Math.abs(mean(votes)) >= 0.55 && votes.every(v => Math.sign(v) === Math.sign(votes[0]))
            ? Math.sign(mean(votes)) : 0;
        // Full-information contextual bandit, using only already settled one-bar rewards.
        if (!states.has(regime)) states.set(regime, { count: 0, long: 0, short: 0 });
        const state = states.get(regime);
        signals.policy = state.count < 24 || Math.max(state.long, state.short) <= 0 ? 0 : state.long > state.short ? 1 : -1;
        const distance = 1.5 * atr;
        // Single simulated asset. Exposure is a fraction of virtual equity, never broker lots.
        const fraction = anomaly ? 0 : Math.min(0.2, 0.005 / (distance / b.close + COST));
        if (i === n - 1) {
            const spread = (quote.ask - quote.bid) / quote.bid;
            const blocked = anomaly ? "anomaly" : spread > COST ? "spread" : null;
            last = { selectedPeriod: best?.span ?? null, regime, signals, spread, blocked, fraction: blocked ? 0 : fraction,
                distance: blocked ? null : distance, decision: blocked ? 0 : signals.ensemble };
            break;
        }
        if (anomaly) continue;
        const next = bars[i+1];
        if (Math.abs(next.open - b.close) > 3 * atr) continue;
        // Signal at close, simulated entry at next open. Stop or exit at next close.
        const reward = side => {
            const worst = side > 0 ? next.low - next.open : next.open - next.high;
            const change = worst <= -distance ? -distance : side * (next.close - next.open);
            return fraction * (change / next.open - COST);
        };
        for (const arm of periods) if (arm.side) {
            const pnl = reward(arm.side);
            arm.count++;
            arm.net += pnl;
            if (pnl > 0) arm.wins++;
        }
        state.count++;
        state.long += reward(1);
        state.short += reward(-1);
        for (const [id, side] of Object.entries(signals)) if (side) ledger[id].push(reward(side));
    }
    const ranking = Object.entries(ledger).map(([id, r]) => ({
        id, name: names[id], sample: r.length, signal: last.signals[id],
        average: r.length >= MIN_SAMPLE ? mean(r) : null
    })).sort((a,b) => (b.average ?? -Infinity) - (a.average ?? -Infinity));
    const { signals, ...summary } = last;
    const result = { mode: "research", bars: n, ...summary, ranking, cost: COST,
        drawdown95: stress(ledger.ensemble) };
    JSON.stringify(result, (_, v) => {
        if (typeof v === "number" && !Number.isFinite(v)) throw new RangeError("Non-finite research metric");
        return v;
    });
    return result;
}
module.exports = { study, stress, context };
