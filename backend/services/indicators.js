"use strict";

// Technical indicator engine (pure functions, no I/O).
// Every series function returns an array aligned with the input; values are null until enough data exists.
// Output is research context only: it describes what the submitted candles show, not what price will do.

const MIN_CANDLES = 60;
const MAX_CANDLES = 5000;

function validateCandles(candles) {
    if (!Array.isArray(candles) || candles.length < MIN_CANDLES || candles.length > MAX_CANDLES) {
        throw new RangeError(`Expected ${MIN_CANDLES}–${MAX_CANDLES} chronological candles`);
    }
    const hasVolume = candles.every(c => c && c.volume !== undefined);
    for (const c of candles) {
        const prices = [c?.high, c?.low, c?.close, ...(c?.open === undefined ? [] : [c.open])];
        if (!prices.every(v => Number.isFinite(v) && v > 0 && v <= 1e12) || c.high < c.low ||
            c.close > c.high || c.close < c.low || (c.open !== undefined && (c.open > c.high || c.open < c.low))) {
            throw new RangeError("Every candle needs positive high ≥ open/close ≥ low");
        }
        if (hasVolume && (!Number.isFinite(c.volume) || c.volume < 0)) throw new RangeError("Volume must be a non-negative number");
    }
    return hasVolume;
}

function sma(values, period) {
    const out = new Array(values.length).fill(null);
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
        sum += values[i];
        if (i >= period) sum -= values[i - period];
        if (i >= period - 1) out[i] = sum / period;
    }
    return out;
}

// EMA seeded with the SMA of the first `period` defined values.
function ema(values, period) {
    const out = new Array(values.length).fill(null);
    const alpha = 2 / (period + 1);
    let start = values.findIndex(v => v !== null);
    if (start < 0 || values.length - start < period) return out;
    let prev = 0;
    for (let i = start; i < start + period; i++) prev += values[i] / period;
    out[start + period - 1] = prev;
    for (let i = start + period; i < values.length; i++) {
        prev = alpha * values[i] + (1 - alpha) * prev;
        out[i] = prev;
    }
    return out;
}

// Wilder smoothing (RMA), used by RSI, ATR and ADX.
function rma(values, period, from = 0) {
    const out = new Array(values.length).fill(null);
    if (values.length - from < period) return out;
    let prev = 0;
    for (let i = from; i < from + period; i++) prev += values[i] / period;
    out[from + period - 1] = prev;
    for (let i = from + period; i < values.length; i++) {
        prev = (prev * (period - 1) + values[i]) / period;
        out[i] = prev;
    }
    return out;
}

function rsi(closes, period = 14) {
    const gains = closes.map((c, i) => (i === 0 ? 0 : Math.max(0, c - closes[i - 1])));
    const losses = closes.map((c, i) => (i === 0 ? 0 : Math.max(0, closes[i - 1] - c)));
    const g = rma(gains, period, 1);
    const l = rma(losses, period, 1);
    return closes.map((_, i) => {
        if (g[i] === null) return null;
        if (l[i] === 0) return g[i] === 0 ? 50 : 100;
        return 100 - 100 / (1 + g[i] / l[i]);
    });
}

function trueRange(candles) {
    return candles.map((c, i) => i === 0 ? c.high - c.low :
        Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close)));
}

function atr(candles, period = 14) {
    return rma(trueRange(candles), period, 1);
}

function macd(closes, fast = 12, slow = 26, signal = 9) {
    const f = ema(closes, fast);
    const s = ema(closes, slow);
    const line = closes.map((_, i) => (f[i] === null || s[i] === null ? null : f[i] - s[i]));
    const sig = ema(line, signal);
    return { line, signal: sig, histogram: line.map((v, i) => (v === null || sig[i] === null ? null : v - sig[i])) };
}

function bollinger(closes, period = 20, mult = 2) {
    const mid = sma(closes, period);
    const upper = [], lower = [], percentB = [], bandwidth = [];
    for (let i = 0; i < closes.length; i++) {
        if (mid[i] === null) { upper.push(null); lower.push(null); percentB.push(null); bandwidth.push(null); continue; }
        let variance = 0;
        for (let j = i - period + 1; j <= i; j++) variance += (closes[j] - mid[i]) ** 2 / period;
        const sd = Math.sqrt(variance);
        upper.push(mid[i] + mult * sd);
        lower.push(mid[i] - mult * sd);
        percentB.push(sd === 0 ? 0.5 : (closes[i] - lower[i]) / (upper[i] - lower[i]));
        bandwidth.push((upper[i] - lower[i]) / mid[i]);
    }
    return { middle: mid, upper, lower, percentB, bandwidth };
}

function adx(candles, period = 14) {
    const plusDM = [0], minusDM = [0];
    for (let i = 1; i < candles.length; i++) {
        const up = candles[i].high - candles[i - 1].high;
        const down = candles[i - 1].low - candles[i].low;
        plusDM.push(up > down && up > 0 ? up : 0);
        minusDM.push(down > up && down > 0 ? down : 0);
    }
    const tr = rma(trueRange(candles), period, 1);
    const p = rma(plusDM, period, 1);
    const m = rma(minusDM, period, 1);
    const plusDI = tr.map((t, i) => (t ? 100 * p[i] / t : null));
    const minusDI = tr.map((t, i) => (t ? 100 * m[i] / t : null));
    const dx = plusDI.map((pd, i) => {
        if (pd === null) return null;
        const sum = pd + minusDI[i];
        return sum === 0 ? 0 : 100 * Math.abs(pd - minusDI[i]) / sum;
    });
    const first = dx.findIndex(v => v !== null);
    const adxLine = first < 0 ? dx.map(() => null) : rma(dx.map(v => v ?? 0), period, first);
    return { adx: adxLine, plusDI, minusDI };
}

function stochastic(candles, period = 14, smooth = 3) {
    const k = candles.map((c, i) => {
        if (i < period - 1) return null;
        let hi = -Infinity, lo = Infinity;
        for (let j = i - period + 1; j <= i; j++) { hi = Math.max(hi, candles[j].high); lo = Math.min(lo, candles[j].low); }
        return hi === lo ? 50 : 100 * (c.close - lo) / (hi - lo);
    });
    const firstK = k.findIndex(v => v !== null);
    const d = k.map((_, i) => {
        if (i < firstK + smooth - 1) return null;
        let s = 0;
        for (let j = i - smooth + 1; j <= i; j++) s += k[j];
        return s / smooth;
    });
    return { k, d };
}

function supertrend(candles, period = 10, mult = 3) {
    const a = atr(candles, period);
    const line = new Array(candles.length).fill(null);
    const direction = new Array(candles.length).fill(null);
    let upper = null, lower = null;
    for (let i = 0; i < candles.length; i++) {
        if (a[i] === null) continue;
        const mid = (candles[i].high + candles[i].low) / 2;
        const basicUpper = mid + mult * a[i];
        const basicLower = mid - mult * a[i];
        const prevClose = candles[i - 1].close;
        upper = upper === null || basicUpper < upper || prevClose > upper ? basicUpper : upper;
        lower = lower === null || basicLower > lower || prevClose < lower ? basicLower : lower;
        const prevDir = direction[i - 1] ?? 1;
        const dir = prevDir === 1 ? (candles[i].close < lower ? -1 : 1) : (candles[i].close > upper ? 1 : -1);
        direction[i] = dir;
        line[i] = dir === 1 ? lower : upper;
    }
    return { line, direction };
}

function donchian(candles, period = 20) {
    return candles.map((_, i) => {
        if (i < period - 1) return null;
        let hi = -Infinity, lo = Infinity;
        for (let j = i - period + 1; j <= i; j++) { hi = Math.max(hi, candles[j].high); lo = Math.min(lo, candles[j].low); }
        return { upper: hi, lower: lo };
    });
}

function obv(candles) {
    let total = 0;
    return candles.map((c, i) => {
        if (i > 0) total += c.close > candles[i - 1].close ? c.volume : c.close < candles[i - 1].close ? -c.volume : 0;
        return total;
    });
}

// Rolling VWAP over `period` candles (sessions are not known from bare candles).
function rollingVwap(candles, period = 20) {
    return candles.map((_, i) => {
        if (i < period - 1) return null;
        let pv = 0, v = 0;
        for (let j = i - period + 1; j <= i; j++) {
            const typical = (candles[j].high + candles[j].low + candles[j].close) / 3;
            pv += typical * candles[j].volume;
            v += candles[j].volume;
        }
        return v === 0 ? null : pv / v;
    });
}

function percentileRank(series, value) {
    const defined = series.filter(v => v !== null);
    if (defined.length === 0) return null;
    return defined.filter(v => v <= value).length / defined.length;
}

function classifyRegime({ adxValue, plusDI, minusDI, bandwidthRank }) {
    if (bandwidthRank !== null && bandwidthRank >= 0.9) return "high_volatility";
    if (adxValue >= 25) return plusDI >= minusDI ? "trending_up" : "trending_down";
    if (bandwidthRank !== null && bandwidthRank <= 0.2) return "compression";
    return "ranging";
}

// Each vote is +1 (bullish read), -1 (bearish read) or 0, with a plain-language reason.
function confluence(last, regime) {
    const votes = [];
    const vote = (name, value, reason) => votes.push({ name, value, reason });
    vote("ema_trend", last.ema50 === null ? 0 : last.close > last.ema50 && last.ema20 > last.ema50 ? 1 : last.close < last.ema50 && last.ema20 < last.ema50 ? -1 : 0,
        "Close and EMA20 relative to EMA50");
    vote("macd", last.macdHist === null ? 0 : Math.sign(last.macdHist), "MACD histogram sign");
    vote("supertrend", last.supertrendDir ?? 0, "Supertrend(10,3) direction");
    vote("adx_direction", last.adx >= 20 ? (last.plusDI > last.minusDI ? 1 : -1) : 0, "+DI vs -DI when ADX ≥ 20");
    // Oscillators: in a trend, extremes are continuation; in a range, they suggest mean reversion.
    const trending = regime === "trending_up" || regime === "trending_down";
    const rsiVote = last.rsi > 70 ? (trending ? 1 : -1) : last.rsi < 30 ? (trending ? -1 : 1) : 0;
    vote("rsi", rsiVote, trending ? "RSI extreme read as momentum (trending regime)" : "RSI extreme read as mean reversion (non-trending regime)");
    vote("bollinger", trending || last.percentB === null ? 0 : last.percentB < 0 ? 1 : last.percentB > 1 ? -1 : 0, "Close outside Bollinger bands in a non-trending regime");
    if (last.obvSlope !== null) vote("obv", Math.sign(last.obvSlope), "OBV 10-candle slope");
    if (last.vwap !== null) vote("vwap", last.close > last.vwap ? 1 : last.close < last.vwap ? -1 : 0, "Close vs rolling VWAP(20)");
    const total = votes.reduce((s, v) => s + v.value, 0);
    const score = Math.round(100 * total / votes.length);
    const agreement = votes.filter(v => v.value === Math.sign(total) && v.value !== 0).length / votes.length;
    return {
        score, // -100 (all bearish reads) … +100 (all bullish reads)
        bias: score >= 40 ? "bullish" : score <= -40 ? "bearish" : "neutral",
        agreement: Math.round(agreement * 100) / 100,
        votes
    };
}

function analyzeTechnicals(candles) {
    const hasVolume = validateCandles(candles);
    const closes = candles.map(c => c.close);
    const n = candles.length - 1;
    const e20 = ema(closes, 20), e50 = ema(closes, 50), e200 = ema(closes, 200);
    const r = rsi(closes);
    const m = macd(closes);
    const bb = bollinger(closes);
    const a = atr(candles);
    const dmi = adx(candles);
    const st = supertrend(candles);
    const sto = stochastic(candles);
    const dc = donchian(candles);
    const o = hasVolume ? obv(candles) : null;
    const vw = hasVolume ? rollingVwap(candles) : null;

    const last = {
        close: closes[n], ema20: e20[n], ema50: e50[n], ema200: e200[n], rsi: r[n],
        macdHist: m.histogram[n], percentB: bb.percentB[n], adx: dmi.adx[n] ?? 0,
        plusDI: dmi.plusDI[n] ?? 0, minusDI: dmi.minusDI[n] ?? 0, supertrendDir: st.direction[n],
        obvSlope: o ? o[n] - o[Math.max(0, n - 10)] : null, vwap: vw ? vw[n] : null
    };
    const regime = classifyRegime({ adxValue: last.adx, plusDI: last.plusDI, minusDI: last.minusDI,
        bandwidthRank: bb.bandwidth[n] === null ? null : percentileRank(bb.bandwidth, bb.bandwidth[n]) });

    return {
        basis: "submitted_historical_candles",
        mode: "research_only",
        samples: candles.length,
        volumeAvailable: hasVolume,
        price: closes[n],
        indicators: {
            ema20: e20[n], ema50: e50[n], ema200: e200[n],
            rsi14: r[n],
            macd: { line: m.line[n], signal: m.signal[n], histogram: m.histogram[n] },
            bollinger: { upper: bb.upper[n], middle: bb.middle[n], lower: bb.lower[n], percentB: bb.percentB[n], bandwidth: bb.bandwidth[n] },
            atr14: a[n], atrPercent: a[n] / closes[n],
            adx14: { adx: dmi.adx[n], plusDI: dmi.plusDI[n], minusDI: dmi.minusDI[n] },
            stochastic: { k: sto.k[n], d: sto.d[n] },
            supertrend: { line: st.line[n], direction: st.direction[n] === 1 ? "up" : st.direction[n] === -1 ? "down" : null },
            donchian20: dc[n],
            obv: o ? o[n] : null,
            vwap20: vw ? vw[n] : null
        },
        methods: { rsi14: "wilder", atr14: "wilder", adx14: "wilder", vwap20: "rolling_20_candles", ema: "sma_seeded" },
        regime,
        confluence: confluence(last, regime),
        disclaimer: "Describes submitted historical data only. Not a forecast or investment recommendation."
    };
}

module.exports = { analyzeTechnicals, sma, ema, rma, rsi, atr, macd, bollinger, adx, stochastic, supertrend, donchian, obv, rollingVwap };
