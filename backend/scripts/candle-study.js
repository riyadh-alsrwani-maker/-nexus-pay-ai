#!/usr/bin/env node
"use strict";

// Does a candlestick pattern say anything about the next candles? Real daily candles (CSV: date,open,high,low,close,volume,Name).
// For every pattern: how often price moved its way over the next `horizon` candles, against all other days of the same markets.
// Usage: node backend/scripts/candle-study.js prices.csv [horizon]
const fs = require("node:fs");
const E = require("../public/academy/engine");

const [file, h = "10"] = process.argv.slice(2), horizon = +h, book = new Map();
for (const line of fs.readFileSync(file, "utf8").split("\n").slice(1)) {
    const [time, o, hi, l, c, , name] = line.trim().split(","), k = { time, open: +o, high: +hi, low: +l, close: +c };
    if (!name || ![k.open, k.high, k.low, k.close].every(x => x > 0)) continue;
    k.high = Math.max(k.high, k.open, k.close); k.low = Math.min(k.low, k.open, k.close);
    if (!book.has(name)) book.set(name, []);
    book.get(name).push(k);
}
const everyDay = [];
const longest = Math.max(...[...book.values()].map(c => c.length)), days = everyDay, ids = Object.keys(E.PATTERNS), hits = Object.fromEntries(ids.map(id => [id, []]));
let markets = 0;
for (const candles of book.values()) {
    if (candles.length !== longest) continue;
    markets++;
    // Entry at the next open, so the pattern's own candle is never part of the result.
    for (let i = 20; i + horizon < longest; i++) {
        const patterns = E.candlePatterns(candles, i), before = candles.slice(i - 20, i), row = { block: Math.floor(i / 60), breakout: candles[i].close > Math.max(...before.map(c => c.close)), up: patterns.some(p => p.side > 0), down: patterns.some(p => p.side < 0), move: candles[i + horizon].close / candles[i + 1].open - 1 }; days.push(row);
        for (const { id } of patterns) hits[id].push(row);
    }
}
const mean = (list, f) => list.reduce((s, x) => s + f(x), 0) / list.length;
// Error of the difference measured between 60-day blocks (all markets share the same days); 2.8 allows for ten patterns tried.
function test(rows, f, days = everyDay) {
    const all = mean(days, f), own = mean(rows, f), pull = new Map();
    for (const r of rows) pull.set(r.block, (pull.get(r.block) ?? 0) + f(r) - own);
    const base = new Map(); for (const r of days) { const b = base.get(r.block) ?? { n: 0, s: 0 }; b.n++; b.s += f(r) - all; base.set(r.block, b); }
    const parts = [...base].map(([k, b]) => (pull.get(k) ?? 0) / rows.length - b.s / days.length), error = Math.sqrt(parts.length / (parts.length - 1) * parts.reduce((s, v) => s + v * v, 0));
    return { usual: all, after: own, difference: own - all, low: own - all - 2.8 * error, high: own - all + 2.8 * error };
}
const out = {}, breakouts = days.filter(r => r.breakout), rose = r => +(r.move > 0), move = r => r.move;
// With the entry timer: does a pattern make a breakout better or worse than breakouts in general?
const withEntry = Object.fromEntries(["up", "down"].map(k => { const rows = breakouts.filter(r => r[k]); return [k, { count: rows.length, right: test(rows, rose, breakouts), move: test(rows, move, breakouts) }]; }));
for (const id of ids) { const side = E.PATTERNS[id] || 1; out[id] = { count: hits[id].length, side: E.PATTERNS[id], right: test(hits[id], r => +(side * r.move > 0)), move: test(hits[id], r => side * r.move) }; }
process.stdout.write(JSON.stringify({ markets, days: days.length, horizon, patterns: out, breakouts: breakouts.length, withEntry }) + "\n");
