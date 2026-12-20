"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { detectRegimes, currentRegime, fitHmm, labelStates, LABELS } = require("../services/regimeHmm");

function regimePath(seed = 5) {
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
    const kinds = { TREND_UP: [0.002, 0.006], TREND_DOWN: [-0.002, 0.006], CHOP: [0, 0.012], SQUEEZE: [0, 0.002] };
    const names = Object.keys(kinds);
    const candles = [], truth = [];
    let price = 2650;
    while (candles.length < 999) {
        const kind = names[Math.floor(rand() * 4)];
        const n = Math.min(40 + Math.floor(rand() * 60), 999 - candles.length);
        for (let i = 0; i < n; i++) {
            const [mu, sd] = kinds[kind];
            const open = price;
            price *= Math.exp(mu + sd * gauss());
            const w = sd * (0.6 + rand() * 0.8);
            candles.push({ open, high: Math.max(open, price) * (1 + w / 2), low: Math.min(open, price) * (1 - w / 2), close: price });
            truth.push(kind);
        }
    }
    return { candles, truth };
}

test("labels four distinct regimes", () => {
    const obs = Array.from({ length: 400 }, (_, i) => [Math.sin(i / 7), (i % 50) / 50]);
    const labels = labelStates(fitHmm(obs));
    assert.deepEqual(new Set(labels), new Set(LABELS));
});

test("walk-forward detection beats chance by a wide margin on known regimes", () => {
    const { candles, truth } = regimePath();
    const result = detectRegimes(candles);
    let hits = 0, n = 0;
    result.forEach((r, i) => { if (r && i > 250) { n++; if (r.regime === truth[i]) hits++; } });
    assert.ok(hits / n > 0.5, "accuracy " + hits / n);
    for (const r of result.filter(Boolean)) {
        const total = Object.values(r.probabilities).reduce((s, v) => s + v, 0);
        assert.ok(Math.abs(total - 1) < 1e-9);
        assert.ok(r.confidence >= 0.25 && r.confidence <= 1);
    }
});

test("no look-ahead: adding future candles never changes past readings", () => {
    const { candles } = regimePath(9);
    const early = detectRegimes(candles.slice(0, 600));
    const late = detectRegimes(candles);
    for (let i = 0; i < 600; i++) assert.deepEqual(early[i], late[i]);
});

test("current regime needs enough history", () => {
    assert.equal(currentRegime(regimePath().candles.slice(0, 100)), null);
    assert.ok(LABELS.includes(currentRegime(regimePath().candles.slice(0, 300)).regime));
});
