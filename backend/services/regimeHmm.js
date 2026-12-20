"use strict";

// Four-state Gaussian hidden Markov model for market regimes (Hamilton-style regime switching).
// Features per candle: 10-candle log momentum and log(high/low), standardized on the training window only.
// States are named after fitting: SQUEEZE = calmest, TREND_UP / TREND_DOWN = highest / lowest mean return,
// CHOP = the remaining state. Posteriors are filtered (forward pass only), so no future data is used.

const LABELS = Object.freeze(["TREND_UP", "TREND_DOWN", "CHOP", "SQUEEZE"]);
const K = 4;
const VAR_FLOOR = 1e-3;
const LOG_2PI = Math.log(2 * Math.PI);

// [10-candle momentum, log(high/low)]: momentum separates trends from chop, range separates squeeze from chop.
const MOMENTUM = 10;
function features(candles) {
    const out = [];
    for (let i = 1; i < candles.length; i++) {
        const back = candles[Math.max(0, i - MOMENTUM)].close;
        out.push([Math.log(candles[i].close / back), Math.log(candles[i].high / candles[i].low)]);
    }
    return out;
}

function standardizer(rows) {
    const d = rows[0].length;
    const mean = Array.from({ length: d }, (_, j) => rows.reduce((s, r) => s + r[j], 0) / rows.length);
    const sd = mean.map((m, j) => Math.sqrt(rows.reduce((s, r) => s + (r[j] - m) ** 2, 0) / rows.length) || 1);
    return row => row.map((v, j) => (v - mean[j]) / sd[j]);
}

function logDensity(x, mean, variance) {
    let sum = 0;
    for (let j = 0; j < x.length; j++) sum -= 0.5 * (LOG_2PI + Math.log(variance[j]) + (x[j] - mean[j]) ** 2 / variance[j]);
    return sum;
}

function emissions(model, obs) {
    return obs.map(x => {
        const logs = model.means.map((m, k) => logDensity(x, m, model.vars[k]));
        const top = Math.max(...logs);
        return { scale: top, p: logs.map(l => Math.exp(l - top)) };
    });
}

function quantile(values, q) {
    const s = [...values].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

function initialModel(obs) {
    const r = obs.map(x => x[0]), v = obs.map(x => x[1]);
    const mid = quantile(v, 0.5);
    return {
        pi: Array(K).fill(1 / K),
        A: Array.from({ length: K }, (_, i) => Array.from({ length: K }, (_, j) => (i === j ? 0.9 : 0.1 / (K - 1)))),
        means: [[quantile(r, 0.85), mid], [quantile(r, 0.15), mid], [0, quantile(v, 0.8)], [0, quantile(v, 0.1)]],
        vars: Array.from({ length: K }, () => [1, 1])
    };
}

// Baum–Welch with per-step scaling.
function fitHmm(obs, { iterations = 60, tolerance = 1e-5 } = {}) {
    if (obs.length < 50) throw new RangeError("HMM needs at least 50 observations");
    let model = initialModel(obs);
    let previous = -Infinity;
    const T = obs.length, d = obs[0].length;
    for (let iter = 0; iter < iterations; iter++) {
        const e = emissions(model, obs);
        const alpha = [], c = [];
        let ll = 0;
        for (let t = 0; t < T; t++) {
            const a = Array(K).fill(0);
            for (let j = 0; j < K; j++) {
                let s = 0;
                if (t === 0) s = model.pi[j];
                else for (let i = 0; i < K; i++) s += alpha[t - 1][i] * model.A[i][j];
                a[j] = s * e[t].p[j];
            }
            const norm = a.reduce((s, v) => s + v, 0) || 1e-300;
            alpha.push(a.map(v => v / norm));
            c.push(norm);
            ll += Math.log(norm) + e[t].scale;
        }
        const beta = Array(T);
        beta[T - 1] = Array(K).fill(1);
        for (let t = T - 2; t >= 0; t--) {
            const b = Array(K).fill(0);
            for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) b[i] += model.A[i][j] * e[t + 1].p[j] * beta[t + 1][j];
            beta[t] = b.map(v => v / c[t + 1]);
        }
        const gamma = alpha.map((a, t) => {
            const g = a.map((v, k) => v * beta[t][k]);
            const s = g.reduce((x, y) => x + y, 0) || 1e-300;
            return g.map(v => v / s);
        });
        const xiSum = Array.from({ length: K }, () => Array(K).fill(0));
        for (let t = 0; t < T - 1; t++) {
            let total = 0;
            const xi = Array.from({ length: K }, () => Array(K).fill(0));
            for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) {
                xi[i][j] = alpha[t][i] * model.A[i][j] * e[t + 1].p[j] * beta[t + 1][j];
                total += xi[i][j];
            }
            for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) xiSum[i][j] += xi[i][j] / (total || 1e-300);
        }
        const weights = Array.from({ length: K }, (_, k) => gamma.reduce((s, g) => s + g[k], 0) || 1e-12);
        const means = Array.from({ length: K }, (_, k) => Array.from({ length: d }, (_, j) =>
            gamma.reduce((s, g, t) => s + g[k] * obs[t][j], 0) / weights[k]));
        const vars = Array.from({ length: K }, (_, k) => Array.from({ length: d }, (_, j) =>
            Math.max(VAR_FLOOR, gamma.reduce((s, g, t) => s + g[k] * (obs[t][j] - means[k][j]) ** 2, 0) / weights[k])));
        const A = xiSum.map(row => {
            const s = row.reduce((x, y) => x + y, 0) || 1;
            return row.map(v => Math.max(v / s, 1e-6));
        });
        model = { pi: gamma[0], A, means, vars, logLikelihood: ll };
        if (Math.abs(ll - previous) < tolerance * Math.abs(ll)) break;
        previous = ll;
    }
    return model;
}

function labelStates(model) {
    const order = model.means.map((m, k) => ({ k, ret: m[0], vol: m[1] }));
    const squeeze = order.reduce((a, b) => (b.vol < a.vol ? b : a));
    const rest = order.filter(s => s !== squeeze).sort((a, b) => b.ret - a.ret);
    const labels = Array(K);
    labels[squeeze.k] = "SQUEEZE";
    labels[rest[0].k] = "TREND_UP";
    labels[rest[2].k] = "TREND_DOWN";
    labels[rest[1].k] = "CHOP";
    return labels;
}

// Walk-forward regimes: refit on the past `trainWindow` observations every `refitEvery` bars,
// then filter forward. Result[i] describes candle i using candles 0..i only.
function detectRegimes(candles, { trainWindow = 400, refitEvery = 100, minTrain = 150 } = {}) {
    const raw = features(candles);
    const result = new Array(candles.length).fill(null);
    let model = null, labels = null, scale = null, posterior = null;
    for (let t = 0; t < raw.length; t++) {
        const candleIndex = t + 1;
        if (t >= minTrain && (model === null || (t - minTrain) % refitEvery === 0)) {
            const train = raw.slice(Math.max(0, t - trainWindow), t);
            scale = standardizer(train);
            model = fitHmm(train.map(scale));
            labels = labelStates(model);
            posterior = Array(K).fill(1 / K);
        }
        if (!model) continue;
        const x = scale(raw[t]);
        const logs = model.means.map((m, k) => logDensity(x, m, model.vars[k]));
        const top = Math.max(...logs);
        const next = Array(K).fill(0);
        for (let j = 0; j < K; j++) {
            let prior = 0;
            for (let i = 0; i < K; i++) prior += posterior[i] * model.A[i][j];
            next[j] = prior * Math.exp(logs[j] - top);
        }
        const s = next.reduce((a, b) => a + b, 0) || 1e-300;
        posterior = next.map(v => v / s);
        const best = posterior.indexOf(Math.max(...posterior));
        result[candleIndex] = {
            regime: labels[best], confidence: posterior[best],
            probabilities: Object.fromEntries(labels.map((label, k) => [label, posterior[k]]))
        };
    }
    return result;
}

function currentRegime(candles, options) {
    if (!Array.isArray(candles) || candles.length < 200) return null;
    return detectRegimes(candles, options).at(-1);
}

module.exports = { fitHmm, labelStates, detectRegimes, currentRegime, features, LABELS };
