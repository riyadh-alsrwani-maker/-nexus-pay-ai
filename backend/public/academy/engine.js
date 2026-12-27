"use strict";

// Market-reading engine for the MIRACLE trading professor. Pure functions, shared by the server, the tests and the page.
// It describes what past candles show. It never forecasts and never says buy or sell.
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.AcademyEngine = factory();
})(typeof self !== "undefined" ? self : this, () => {
    const MIN_CANDLES = 120;
    const HORIZON = 10;

    function random(seed) {
        let a = seed >>> 0;
        return () => {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Simulated training candles: a random walk that switches between trending, ranging and stressed regimes.
    function simulate(count = 400, seed = 7, start = 100) {
        const next = random(seed);
        const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
        const regimes = [{ drift: 0.0022, vol: 0.011 }, { drift: -0.0022, vol: 0.013 }, { drift: 0, vol: 0.008 }, { drift: 0, vol: 0.024 }];
        let regime = regimes[Math.floor(next() * 4)];
        let price = start;
        const candles = [];
        for (let i = 0; i < count; i++) {
            if (next() < 0.03) regime = regimes[Math.floor(next() * 4)];
            const open = price;
            let high = open, low = open;
            for (let step = 0; step < 6; step++) {
                price *= Math.exp(regime.drift / 6 + (regime.vol / Math.sqrt(6)) * normal());
                high = Math.max(high, price);
                low = Math.min(low, price);
            }
            const volume = 1000 * (0.6 + next() * 0.8) * (1 + (30 * Math.abs(price / open - 1)));
            candles.push({ time: i, open, high, low, close: price, volume });
        }
        return candles;
    }

    function checkCandles(candles) {
        if (!Array.isArray(candles) || candles.length < MIN_CANDLES || candles.length > 5000) throw new RangeError("Expected 120–5000 candles");
        for (const c of candles) {
            if (![c?.open, c?.high, c?.low, c?.close].every(v => Number.isFinite(v) && v > 0) || !Number.isFinite(c.volume) || c.volume < 0 ||
                c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close)) throw new RangeError("Invalid candle");
        }
    }

    function ema(values, period) {
        const out = new Array(values.length).fill(null);
        if (values.length < period) return out;
        // Center the seed and update by the difference so flat prices stay exact.
        const anchor = values[0];
        let offset = 0;
        for (let i = 1; i < period; i++) offset += (values[i] - anchor) / period;
        let prev = anchor + offset;
        out[period - 1] = prev;
        const alpha = 2 / (period + 1);
        for (let i = period; i < values.length; i++) out[i] = prev += alpha * (values[i] - prev);
        return out;
    }

    // Wilder smoothing; the first value of each input series is undefined, so averaging starts at index 1.
    function wilder(values, period) {
        const out = new Array(values.length).fill(null);
        if (values.length <= period) return out;
        let prev = 0;
        for (let i = 1; i <= period; i++) prev += values[i] / period;
        out[period] = prev;
        for (let i = period + 1; i < values.length; i++) out[i] = prev = (prev * (period - 1) + values[i]) / period;
        return out;
    }

    function rsi(closes, period = 14) {
        const gain = wilder(closes.map((c, i) => (i ? Math.max(0, c - closes[i - 1]) : 0)), period);
        const loss = wilder(closes.map((c, i) => (i ? Math.max(0, closes[i - 1] - c) : 0)), period);
        return gain.map((g, i) => (g === null ? null : loss[i] === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / loss[i])));
    }

    function atr(candles, period = 14) {
        return wilder(candles.map((c, i) => (i ? Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close),
            Math.abs(c.low - candles[i - 1].close)) : c.high - c.low)), period);
    }

    function macdHistogram(closes) {
        const fast = ema(closes, 12), slow = ema(closes, 26);
        const line = closes.map((_, i) => (slow[i] === null ? null : fast[i] - slow[i]));
        const signal = [...new Array(25).fill(null), ...ema(line.slice(25), 9)];
        return line.map((v, i) => (signal[i] === null ? null : v - signal[i]));
    }

    // A swing is confirmed only once `span` candles exist on both sides of it.
    function swings(candles, span = 4) {
        const highs = [], lows = [];
        for (let i = span; i < candles.length - span; i++) {
            const around = candles.slice(i - span, i + span + 1);
            if (candles[i].high === Math.max(...around.map(c => c.high))) highs.push({ index: i, price: candles[i].high });
            if (candles[i].low === Math.min(...around.map(c => c.low))) lows.push({ index: i, price: candles[i].low });
        }
        return { highs, lows };
    }

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const median = list => { const s = [...list].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

    // What happened after similar moments in this same series. Windows never overlap, so samples are not counted twice.
    function history(closes, state) {
        const now = state[state.length - 1];
        const collect = keep => {
            const found = [];
            for (let i = 0; i + HORIZON < closes.length; i++) {
                if (state[i] === null || !keep(state[i])) continue;
                found.push(closes[i + HORIZON] / closes[i] - 1);
                i += HORIZON - 1;
            }
            return found;
        };
        const describe = list => (list.length ? { samples: list.length, up: list.filter(r => r > 0).length / list.length, median: median(list) } : { samples: 0, up: null, median: null });
        return { horizon: HORIZON, similar: describe(collect(s => s === now)), baseline: describe(collect(() => true)) };
    }

    function readMarket(candles) {
        checkCandles(candles);
        const closes = candles.map(c => c.close);
        const n = closes.length - 1;
        const price = closes[n];
        const e20 = ema(closes, 20), e50 = ema(closes, 50), r = rsi(closes), a = atr(candles), hist = macdHistogram(closes);
        const range = a[n] || price * 1e-6;
        const { highs, lows } = swings(candles);
        const [h1, h2] = highs.slice(-2), [l1, l2] = lows.slice(-2);
        const risingHighs = h2 ? Math.sign(h2.price - h1.price) : 0, risingLows = l2 ? Math.sign(l2.price - l1.price) : 0;
        const above = highs.map(h => h.price).filter(p => p > price), below = lows.map(l => l.price).filter(p => p < price);
        const resistance = above.length ? Math.min(...above) : null, support = below.length ? Math.max(...below) : null;
        const relative = a.map((v, i) => (v === null ? null : v / closes[i])).filter(v => v !== null);
        const rank = relative.filter(v => v <= relative[relative.length - 1]).length / relative.length;
        let up = 0, down = 0;
        for (let i = n - 19; i <= n; i++) {
            if (closes[i] >= closes[i - 1]) up += candles[i].volume; else down += candles[i].volume;
        }
        const flow = up + down ? (up - down) / (up + down) : 0;
        const peak = Math.max(...closes.slice(-120));
        const drawdown = price / peak - 1;

        const trend = Math.round(clamp(((e20[n] - e50[n]) / range) * 30 + ((price - e50[n]) / range) * 12, -100, 100));
        const momentum = Math.round(clamp((r[n] - 50) * 2.4 + (hist[n] / range) * 60, -100, 100));
        const structure = (risingHighs + risingLows) * 50;
        const volume = Math.round(clamp(flow * 160, -100, 100));
        const direction = v => (v >= 25 ? "up" : v <= -25 ? "down" : "flat");
        const votes = [trend, momentum, structure, volume].map(direction);
        const count = side => votes.filter(v => v === side).length;
        const lead = count("up") > count("down") ? "up" : count("down") > count("up") ? "down" : "flat";

        const state = closes.map((_, i) => (e50[i] === null || hist[i] === null ? null : (e20[i] > e50[i] ? 2 : 0) + (hist[i] > 0 ? 1 : 0)));
        return {
            price, atr: a[n], atrPercent: a[n] / price, rsi: r[n], ema20: e20, ema50: e50, support, resistance, volatilityRank: rank, drawdown,
            lobes: [
                { id: "trend", kind: "direction", score: trend, state: direction(trend), facts: { ema20: e20[n], ema50: e50[n] } },
                { id: "momentum", kind: "direction", score: momentum, state: direction(momentum), facts: { rsi: r[n], macd: hist[n] } },
                { id: "structure", kind: "direction", score: structure, state: direction(structure), facts: { support, resistance, risingHighs, risingLows } },
                { id: "volume", kind: "direction", score: volume, state: direction(volume), facts: { upShare: up + down ? up / (up + down) : 0.5 } },
                { id: "volatility", kind: "level", score: Math.round(rank * 100), state: rank >= 0.8 ? "high" : rank <= 0.25 ? "low" : "normal", facts: { atrPercent: a[n] / price, rank } },
                { id: "risk", kind: "level", score: Math.round(clamp(rank * 60 - drawdown * 200, 0, 100)), state: rank >= 0.8 || drawdown <= -0.2 ? "high" : rank <= 0.25 && drawdown > -0.05 ? "low" : "normal", facts: { drawdown } }
            ],
            agreement: { lead, votes: count(lead), of: votes.length },
            history: history(closes, state)
        };
    }

    // Size from the money at risk. `feePercent` is charged on entry and on exit, and there is no leverage.
    function positionSize({ balance, riskPercent, entry, stop, feePercent = 0.1 }) {
        if (![balance, riskPercent, entry, stop, feePercent].every(Number.isFinite) || balance <= 0 || entry <= 0 || stop <= 0 ||
            riskPercent <= 0 || riskPercent > 100 || feePercent < 0 || feePercent > 5 || entry === stop) throw new RangeError("Invalid position inputs");
        const riskMoney = balance * riskPercent / 100;
        const lossPerUnit = Math.abs(entry - stop) + (entry + stop) * feePercent / 100;
        const wanted = riskMoney / lossPerUnit;
        const affordable = balance / (entry * (1 + feePercent / 100));
        const units = Math.min(wanted, affordable);
        return { units, value: units * entry, riskMoney: units * lossPerUnit, capped: wanted > affordable,
            stopPercent: Math.abs(entry - stop) / entry * 100, feeShare: (entry + stop) * feePercent / 100 / lossPerUnit,
            lossesToHalf: Math.ceil(Math.log(0.5) / Math.log(1 - Math.min(riskPercent, 99.9) / 100)) };
    }

    // Time Machine: rebuild the coming candles many times from this market's own past candles, stop checked before target.
    // Break-even is 1 / (1 + R) of the replays that hit a side. Method after the Day Trader skill pack (MIT).
    function timeMachine(candles, { side = 1, entry, stop, target, replays = 10_000, horizon = 40, seed = 19 }) {
        const risk = Math.abs(entry - stop), reward = Math.abs(target - entry) / risk;
        if (candles.length < MIN_CANDLES || ![entry, stop, target].every(v => Number.isFinite(v) && v > 0) || !(risk > 0) ||
            side * (entry - stop) <= 0 || side * (target - entry) <= 0) throw new RangeError("Invalid plan");
        const pool = candles.slice(1).map((c, i) => [c.high, c.low, c.close].map(v => v / candles[i].close));
        const next = random(seed);
        let hit = 0, stopped = 0, total = 0;
        for (let n = 0; n < replays; n++) {
            let price = entry, r = null;
            for (let i = 0; i < horizon && r === null; i++) {
                const [high, low, close] = pool[Math.floor(next() * pool.length)];
                if (side > 0 ? price * low <= stop : price * high >= stop) { r = -1; stopped++; }
                else if (side > 0 ? price * high >= target : price * low <= target) { r = reward; hit++; }
                price *= close;
            }
            total += r ?? side * (price - entry) / risk;
        }
        const decided = hit + stopped, breakeven = 1 / (1 + reward), edge = decided ? hit / decided - breakeven : 0;
        return { replays, horizon, seed, sample: pool.length, target: hit / replays, stop: stopped / replays, neither: 1 - decided / replays, averageR: total / replays,
            breakeven, share: decided ? hit / decided : null, edge, verdict: Math.abs(edge) < 0.05 ? "even" : edge > 0 ? (edge >= 0.15 ? "strong_target" : "lean_target") : edge <= -0.15 ? "strong_stop" : "lean_stop" };
    }

    // Chart setups on closed candles (rules after the Day Trader scanner, MIT). A hit is a chart that matches a rule, not a call to act.
    function scanSetups(candles) {
        const closes = candles.map(c => c.close), n = closes.length - 1, r = rsi(closes), mean = end => closes.slice(end - 19, end + 1).reduce((a, b) => a + b, 0) / 20;
        const flag = closes.slice(-5), before = closes[n - 5] / closes[n - 15] - 1;
        return [
            { id: "breakout_20", hit: closes[n] > Math.max(...closes.slice(-21, -1)) },
            { id: "bull_flag", hit: before > 0.1 && Math.max(...flag) / Math.min(...flag) - 1 <= 0.05 },
            { id: "reclaim_ma20", hit: closes[n - 1] < mean(n - 1) && closes[n] > mean(n) },
            { id: "oversold", hit: r[n] < 30 },
            { id: "oversold_bounce", hit: r[n - 1] < 30 && closes[n] > closes[n - 1] }];
    }

    // Candlestick patterns, read on closed candles only. Each has a written definition, so two readers always agree.
    // `side` is the direction tradition gives it; whether that direction follows is a separate question (see candle-study.js).
    const PATTERNS = { hammer: 1, shooting_star: -1, bullish_engulfing: 1, bearish_engulfing: -1, morning_star: 1, evening_star: -1, strong_up: 1, strong_down: -1, inside: 0, doji: 0 };
    function candlePatterns(candles, i = candles.length - 1) {
        if (i < 15) return [];
        const [a, p, c] = [candles[i - 2], candles[i - 1], candles[i]], body = k => Math.abs(k.close - k.open), range = c.high - c.low;
        if (!(range > 0)) return [];
        const top = Math.max(c.open, c.close), low = Math.min(c.open, c.close), size = body(c), upper = c.high - top, lower = low - c.low, green = c.close > c.open, red = c.close < c.open;
        let usual = 0; for (let k = i - 10; k < i; k++) usual += body(candles[k]) / 10;
        const fell = p.close < candles[i - 6].close, rose = p.close > candles[i - 6].close; // where price came from decides the name
        const found = {
            hammer: fell && size > 0.1 * range && lower >= 2 * size && upper <= 0.15 * range,
            shooting_star: rose && size > 0.1 * range && upper >= 2 * size && lower <= 0.15 * range,
            bullish_engulfing: fell && green && p.close < p.open && c.open <= p.close && c.close >= p.open && size > body(p),
            bearish_engulfing: rose && red && p.close > p.open && c.open >= p.close && c.close <= p.open && size > body(p),
            morning_star: a.close < candles[i - 7].close && a.close < a.open && body(a) > usual && body(p) < 0.4 * body(a) && green && c.close > (a.open + a.close) / 2,
            evening_star: a.close > candles[i - 7].close && a.close > a.open && body(a) > usual && body(p) < 0.4 * body(a) && red && c.close < (a.open + a.close) / 2,
            strong_up: green && size >= 0.85 * range && size > 1.5 * usual, strong_down: red && size >= 0.85 * range && size > 1.5 * usual,
            inside: c.high < p.high && c.low > p.low, doji: size <= 0.1 * range };
        return Object.keys(PATTERNS).filter(id => found[id]).map(id => ({ id, side: PATTERNS[id] }));
    }

    // Entry Timer: only a completed candle that closes above the highest close of the `span` candles before it counts.
    function entrySignal(candles, span = 20) {
        const closes = candles.map(c => c.close), level = Math.max(...closes.slice(-span - 1, -1)), last = closes[closes.length - 1];
        return { level, price: last, triggered: last > level, distance: last / level - 1 };
    }

    // The professor grades the decision, not the outcome.
    function gradePlan({ side, riskPercent, stopAtr, reward, trend, feeShare }) {
        const items = [
            { id: "risk", points: riskPercent <= 1 ? 35 : riskPercent <= 2 ? 20 : 0, max: 35 },
            { id: "stop", points: stopAtr >= 1.5 ? 20 : stopAtr >= 1 ? 12 : 0, max: 20 },
            { id: "reward", points: reward >= 2 ? 20 : reward >= 1.5 ? 14 : reward >= 1 ? 6 : 0, max: 20 },
            { id: "trend", points: (side > 0 && trend === "up") || (side < 0 && trend === "down") ? 15 : trend === "flat" ? 7 : 0, max: 15 },
            { id: "cost", points: feeShare <= 0.1 ? 10 : feeShare <= 0.2 ? 6 : 0, max: 10 }
        ];
        return { items, total: items.reduce((sum, item) => sum + item.points, 0) };
    }

    // Advance one training trade by one candle. When a candle touches both levels the stop counts first.
    function stepTrade(trade, candle) {
        const stopHit = trade.side > 0 ? candle.low <= trade.stop : candle.high >= trade.stop;
        const targetHit = trade.side > 0 ? candle.high >= trade.target : candle.low <= trade.target;
        if (!stopHit && !targetHit) return null;
        // A gap through the stop fills at the open, which is worse than the stop price.
        const gap = trade.side > 0 ? candle.open < trade.stop : candle.open > trade.stop;
        return closeTrade(trade, stopHit ? (gap ? candle.open : trade.stop) : trade.target, stopHit ? "stop" : "target");
    }
    function closeTrade(trade, exit, reason) {
        const pnl = trade.side * (exit - trade.entry) * trade.units - (exit + trade.entry) * trade.units * trade.feePercent / 100;
        return { exit, reason, pnl, r: pnl / trade.riskMoney };
    }

    return { MIN_CANDLES, simulate, ema, rsi, atr, macdHistogram, swings, readMarket, positionSize, timeMachine, entrySignal, scanSetups, candlePatterns, PATTERNS, gradePlan, stepTrade, closeTrade };
});
