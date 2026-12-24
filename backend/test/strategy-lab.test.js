"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const E = require("../public/academy/engine");
const L = require("../services/strategyLab");
const { RULES } = require("../services/commandRoom");
const zero = Date.parse("2027-01-01T00:00:00Z"), series = (n, seed) => E.simulate(n, seed).map((c, i) => ({ ...c, ms: zero + i * L.HOUR })), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const RULE = L.rule({ trigger: "breakout", filters: ["trend"], stop: 3, target: 9 });

test("no contender sees the future, and the check catches one that does", () => {
    const c = series(1500, 3), points = Array.from({ length: 80 }, (_, i) => 700 + i * 9);
    for (const trigger of Object.keys(L.TRIGGERS)) assert.equal(L.lookahead(c, L.rule({ trigger, filters: Object.keys(L.FILTERS), stop: 2, target: 6 }), points).changed, 0);
    assert.equal(L.lookahead(c, L.roomRule(), points.slice(0, 25)).changed, 0);
    assert.ok(L.lookahead(c, { at: (x, i) => (x.closes[i + 1] ?? 0) > x.closes[i] }, points).changed > 10);
    const more = [...c, ...series(300, 9).map((b, i) => ({ ...b, ms: c.at(-1).ms + (i + 1) * L.HOUR }))], to = c.at(-1).ms, cut = L.simulate(c, L.indicators(c), RULE, { to }), full = L.simulate(more, L.indicators(more), RULE, { to }); assert.deepEqual(full.trades, cut.trades);
});

test("the ledger adds up, orders fill at the next open with costs, and the stop is counted before the target", () => {
    const c = series(2500, 5), x = L.indicators(c), run = L.simulate(c, x, RULE), s = L.score(run); assert.ok(run.trades.length > 5); near(run.curve.at(-1)[1], RULES.start + s.realized + s.unrealized); assert.equal(s.trades, run.trades.length);
    for (const [low, high, ended] of [[50, 200, "stop"], [99.9, 200, "target"]]) {
        const flat = Array.from({ length: 330 }, (_, i) => ({ ms: zero + i * L.HOUR, open: 100, high: 100.5, low: 99.5, close: 100, volume: 5 })); flat[321] = { ...flat[321], low, high }; const got = L.simulate(flat, L.indicators(flat), { stop: 2, target: 6, at: (_x, i) => i === 320 }); assert.equal(got.trades[0].ended, ended); assert.ok(ended === "stop" ? got.trades[0].pnl < 0 : got.trades[0].pnl > 0);
        assert.equal(got.trades[0].opened, flat[321].ms);
    }
});

test("the shared gate stops plans whose reward does not cover the costs, and gaps in the feed open nothing", () => {
    const calm = Array.from({ length: 400 }, (_, i) => ({ ms: zero + i * L.HOUR, open: 100, high: 100.05, low: 99.95, close: 100, volume: 5 })), always = { stop: 2, target: 4, at: () => true }, run = L.simulate(calm, L.indicators(calm), always); assert.equal(run.trades.length, 0); assert.equal(run.refused, run.signals); assert.ok(run.blocked.reward > 0);
    const holes = calm.map((c, i) => ({ ...c, ms: zero + i * 2 * L.HOUR, high: 101, low: 99 })); assert.equal(L.simulate(holes, L.indicators(holes), { stop: 2, target: 8, at: () => true }).signals, 0);
});

test("a result is adopted only when every condition holds, and the published study says none did", () => {
    const f = (net, t, enough = true) => ({ net, t, enough }), good = { results: { improved: { train: f(0.2), tune: f(0.1), final: f(0.3, 2.5) }, current: { final: f(0) }, reference: { final: f(0.1) }, hold: { final: f(0.2) } }, luck: { p95: 0.1 } }; assert.equal(L.verdict(good).adopt, true);
    for (const change of [r => { r.results.improved.final = f(0.3, 2.5, false); }, r => { r.results.improved.final = f(0.3, 1); }, r => { r.results.hold.final.net = 0.4; }, r => { r.results.improved.tune.net = -0.1; }, r => { r.luck.p95 = 0.5; }]) { const r = structuredClone(good); change(r); assert.equal(L.verdict(r).adopt, false); }
    const data = require("../data/strategyLab.json"); assert.deepEqual(data.assets.map(a => [a.id, a.verdict.adopt]), [["BTC", false], ["XAU", false]]); assert.ok(data.untested.includes("XAUT-USDT"));
    for (const a of data.assets) { const p = a.periods; assert.ok(p.train[1] <= p.tune[0] && p.tune[1] <= p.final[0]); assert.ok(Object.values(a.lookahead).every(v => v.changed === 0)); assert.deepEqual(L.verdict(a), a.verdict); }
});
