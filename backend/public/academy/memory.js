"use strict";

// The room's memory: agents learn from closed paper trades. Before a trade each agent notes the situation it saw; when the trade
// closes, a ridge regression shares the result (in R) between those situations. Small samples stay near zero, so one lucky or
// unlucky trade changes little. Nothing is learned from a trade before it has closed.
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./i18n").t);
    else root.AcademyMemory = factory(root.AcademyText.t);
})(typeof self !== "undefined" ? self : this, t => {
    const bucket = (value, edges) => { let i = 0; while (i < edges.length && value >= edges[i]) i++; return i; };
    // One note per agent: [agent, number of situations, how to read the situation]
    const NOTES = [
        ["MARKET_SCREENER", 6, s => { const i = s.setups.findIndex(x => x.hit); return i < 0 ? 5 : i; }],
        ["TRADE_ANALYST", 5, s => s.reading.lobes.slice(0, 4).filter(l => l.state === "up").length],
        ["ENTRY_TIMER", 5, s => bucket((s.reading.price - s.reading.ema20[s.reading.ema20.length - 1]) / s.reading.atr, [-1.5, -0.5, 0.5, 1.5])],
        ["MARKET_WATCHER", 5, s => bucket(s.reading.rsi, [30, 45, 55, 70])],
        ["BUDGET_PLANNER", 4, s => bucket(s.reading.atrPercent, [0.012, 0.02, 0.035])],
        ["RISK_GATEKEEPER", 4, s => bucket(s.reading.volatilityRank, [0.25, 0.6, 0.9])],
        ["TIME_MACHINE", 4, s => bucket(s.reading.drawdown, [-0.2, -0.1, -0.03])]
    ];
    const LABELS = [
        [t("إغلاق فوق أعلى 20 شمعة"), t("علم صاعد"), t("عودة فوق متوسط 20"), t("تشبع بيعي"), t("ارتداد من التشبع"), t("لا إعداد واضح")],
        [t("لا قراءة صاعدة"), t("قراءة صاعدة من أربع"), t("قراءتان صاعدتان من أربع"), t("ثلاث قراءات صاعدة من أربع"), t("أربع قراءات صاعدة من أربع")],
        [t("السعر بعيد تحت متوسط 20"), t("السعر تحت متوسط 20"), t("السعر عند متوسط 20"), t("السعر فوق متوسط 20"), t("السعر بعيد فوق متوسط 20")],
        [t("RSI تحت 30"), t("RSI بين 30 و45"), t("RSI بين 45 و55"), t("RSI بين 55 و70"), t("RSI فوق 70")],
        [t("حركة ضيقة جدًا"), t("حركة ضيقة"), t("حركة متوسطة"), t("حركة واسعة")],
        [t("تقلب منخفض"), t("تقلب معتاد"), t("تقلب مرتفع"), t("تقلب استثنائي")],
        [t("بعد هبوط يتجاوز 20٪"), t("بعد هبوط بين 10 و20٪"), t("بعد هبوط بين 3 و10٪"), t("قرب أعلى سعر")]
    ];
    const OFFSETS = []; let SIZE = 1; for (const [, n] of NOTES) { OFFSETS.push(SIZE); SIZE += n; }

    function createMemory({ caution = 200, state } = {}) {
        // Inverse of (caution·I + XᵀX), kept up to date one trade at a time; the shared average itself is barely held back.
        const P = state?.P?.map(r => [...r]) ?? Array.from({ length: SIZE }, (_, i) => Array.from({ length: SIZE }, (_, j) => (i === j ? (i ? 1 / caution : 0.1) : 0)));
        const w = state?.w ? [...state.w] : new Array(SIZE).fill(0);
        let trades = state?.trades ?? 0;
        // The memory first proves itself on paper: do ideas it likes really end better than ideas it dislikes?
        const trial = { liked: { n: 0, sum: 0, squares: 0 }, disliked: { n: 0, sum: 0, squares: 0 } };
        const note = situation => [0, ...NOTES.map(([, , read], i) => OFFSETS[i] + read(situation))];
        const expect = active => active.reduce((sum, i) => sum + w[i], 0);
        const likes = active => expect(active) >= w[0];
        function trusted() {
            const { liked: a, disliked: b } = trial;
            if (a.n < 100 || b.n < 100) return false;
            const mean = g => g.sum / g.n, spread = g => (g.squares / g.n - mean(g) ** 2) / g.n;
            return mean(a) - mean(b) > 3 * Math.sqrt(spread(a) + spread(b)); // strict, because ideas overlap in time
        }
        // `liked` is the opinion the memory had when the idea opened, before its result was known.
        function learn(active, r, liked) {
            if (typeof liked === "boolean") { const g = trial[liked ? "liked" : "disliked"]; g.n++; g.sum += r; g.squares += r * r; }
            const result = Math.max(-3, Math.min(3, r)), Px = P.map(row => active.reduce((s, i) => s + row[i], 0)), k = 1 + active.reduce((s, i) => s + Px[i], 0), miss = result - expect(active);
            for (let i = 0; i < SIZE; i++) { w[i] += Px[i] / k * miss; for (let j = 0; j < SIZE; j++) P[i][j] -= Px[i] * Px[j] / k; }
            trades++;
        }
        // The agent whose situation pulled the expectation down the most.
        const worst = active => active.slice(1).map((i, n) => ({ agent: NOTES[n][0], situation: LABELS[n][i - OFFSETS[n]], effect: w[i] })).sort((a, b) => a.effect - b.effect)[0];
        const lessons = () => NOTES.flatMap(([agent, n], a) => Array.from({ length: n }, (_, i) => ({ agent, situation: LABELS[a][i], effect: w[OFFSETS[a] + i] })))
            .sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
        return { lessons, likes, trusted, note, expect, learn, worst, get trades() { return trades; }, get average() { return w[0]; }, save: () => ({ w: [...w], P: P.map(r => [...r]), trades }) };
    }
    // Strength is a claim that needs evidence: at least 100 closed trades and an average result clearly above zero (95% interval).
    function proof(results, needed = 100) {
        const n = results.length, mean = n ? results.reduce((a, b) => a + b, 0) / n : 0;
        const spread = n > 1 ? 1.96 * Math.sqrt(results.reduce((s, r) => s + (r - mean) ** 2, 0) / (n - 1) / n) : Infinity;
        return { trades: n, needed, average: mean, low: mean - spread, high: mean + spread, state: n < needed ? "collecting" : mean - spread > 0 ? "proven" : "unproven" };
    }
    return { createMemory, proof, NOTES };
});
