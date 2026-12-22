#!/usr/bin/env node
"use strict";

// Tests the TIME MACHINE skill with the agents on real daily candles (CSV: date,open,high,low,close,volume,Name).
// 1. Are its odds true?  2. Do plans it approves end better than plans it refuses?  3. Is the room better with it?
// Usage: node backend/scripts/time-machine-study.js prices.csv [groups]
const fs = require("node:fs");
const E = require("../public/academy/engine");
const D = require("../public/academy/desk");

const [file, groups = "78"] = process.argv.slice(2);
const book = new Map();
for (const line of fs.readFileSync(file, "utf8").split("\n").slice(1)) {
    const [time, o, h, l, c, v, name] = line.trim().split(",");
    const k = { time, open: +o, high: +h, low: +l, close: +c, volume: +v };
    if (!name || ![k.open, k.high, k.low, k.close].every(x => x > 0)) continue;
    k.high = Math.max(k.high, k.open, k.close); k.low = Math.min(k.low, k.open, k.close);
    if (!book.has(name)) book.set(name, []);
    book.get(name).push(k);
}
const longest = Math.max(...[...book.values()].map(c => c.length)), names = [...book.keys()].filter(n => book.get(n).length === longest).sort();
let seed = 20261222; const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
const mean = list => list.reduce((a, b) => a + b, 0) / (list.length || 1);

// Every 7th day of every market gets the room's plan: stop 2 ATR, target 4 ATR, 40 candles.
const plans = [];
for (const [n, name] of names.entries()) for (let at = D.WINDOW + n % 7; at < longest - 41; at += 7) {
    const candles = book.get(name), past = candles.slice(0, at), entry = past.at(-1).close, risk = 2 * E.atr(past.slice(-100)).at(-1);
    if (entry - risk <= 0) continue;
    const odds = E.timeMachine(past, { entry, stop: entry - risk, target: entry + 2 * risk, replays: 2000 });
    let end = "neither", r = (candles[at + 39].close - entry) / risk;
    for (let i = at; i < at + 40; i++) { if (candles[i].low <= entry - risk) { end = "stop"; r = -1; break; } if (candles[i].high >= entry + 2 * risk) { end = "target"; r = 2; break; } }
    plans.push({ at, end, r, odds, breakout: E.entrySignal(past.slice(-60)).triggered });
}
const share = (list, end) => list.filter(p => p.end === end).length / (list.length || 1);
const calibration = ["target", "stop", "neither"].map(k => ({ outcome: k, said: mean(plans.map(p => p.odds[k])), happened: share(plans, k) }));
const sorted = [...plans].sort((a, b) => a.odds.target - b.odds.target), fifths = Array.from({ length: 5 }, (_, i) => sorted.slice(Math.floor(i * plans.length / 5), Math.floor((i + 1) * plans.length / 5)))
    .map(list => ({ plans: list.length, said: mean(list.map(p => p.odds.target)), happened: share(list, "target"), averageR: mean(list.map(p => p.r)) }));
// Dates are shared by all markets, so the error of a difference is measured between 60-day blocks.
function compare(list, test) {
    const yes = list.filter(test), no = list.filter(p => !test(p)), a = mean(yes.map(p => p.r)), b = mean(no.map(p => p.r)), blocks = new Map(), q = yes.length / list.length;
    for (const p of list) { const k = Math.floor(p.at / 60), y = test(p); blocks.set(k, (blocks.get(k) ?? 0) + (y ? (1 - q) * (p.r - a) : -q * (p.r - b))); }
    const pull = [...blocks.values()], error = Math.sqrt(pull.length / (pull.length - 1) * pull.reduce((s, v) => s + v * v, 0)) / (list.length * q * (1 - q));
    return { approved: yes.length, approvedR: a, refused: no.length, refusedR: b, difference: a - b, low: a - b - 1.96 * error, high: a - b + 1.96 * error };
}
const approves = p => !p.odds.verdict.endsWith("stop");

const room = { with: [], without: [] }, trades = { with: [], without: [] }, better = { return: 0, drawdown: 0 };
const flat = { replays: 1, target: 0, stop: 0, share: 1 / 3, breakeven: 1 / 3, verdict: "even" };
let blocked = 0;
for (let g = 0; g < Math.min(+groups, Math.floor(names.length / 6)); g++) {
    const run = {};
    for (const [key, tools] of [["with", {}], ["without", { test: () => flat }]]) {
        const desk = D.createDesk({ markets: names.slice(g * 6, g * 6 + 6).map(name => ({ id: name, name, candles: book.get(name) })), bars: 1, tools });
        for (let pass; (pass = desk.runCycle());) if (key === "with" && pass.steps.find(s => s.agent === "RISK_GATEKEEPER").checks?.[7].pass === false) blocked++;
        const audit = desk.audit(); run[key] = audit; room[key].push([audit.gain, audit.drop]); trades[key].push(...desk.closed.map(t => t.r));
    }
    better.return += run.with.gain > run.without.gain; better.drawdown += run.with.drop > run.without.drop;
}
const line = key => ({ groups: room[key].length, gain: mean(room[key].map(x => x[0])), drawdown: mean(room[key].map(x => x[1])), trades: trades[key].length, averageR: mean(trades[key]) });
process.stdout.write(JSON.stringify({ markets: names.length, plans: plans.length, calibration, fifths, everyDay: compare(plans, approves), breakouts: compare(plans.filter(p => p.breakout), approves),
    verdicts: Object.groupBy ? Object.fromEntries(Object.entries(Object.groupBy(plans, p => p.odds.verdict)).map(([k, v]) => [k, v.length])) : null, room: { with: line("with"), without: line("without"), blocked, better } }, null, 1) + "\n");
