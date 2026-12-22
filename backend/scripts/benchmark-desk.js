#!/usr/bin/env node
"use strict";

// Honest benchmark of the paper room on real daily candles (CSV: date,open,high,low,close,volume,Name).
// Compares it with buying and holding the same markets, and with random entries that use the same stop, target and fees.
// Usage: node backend/scripts/benchmark-desk.js prices.csv [groups] [offset]
const fs = require("node:fs");
const E = require("../public/academy/engine");
const D = require("../public/academy/desk");

const [file, groups = "20", offset = "0"] = process.argv.slice(2);
const book = new Map();
for (const line of fs.readFileSync(file, "utf8").split("\n").slice(1)) {
    const [time, o, h, l, c, v, name] = line.trim().split(",");
    const candle = { time, open: +o, high: +h, low: +l, close: +c, volume: +v };
    if (!name || ![candle.open, candle.high, candle.low, candle.close].every(x => x > 0)) continue;
    candle.high = Math.max(candle.high, candle.open, candle.close); candle.low = Math.min(candle.low, candle.open, candle.close);
    if (!book.has(name)) book.set(name, []);
    book.get(name).push(candle);
}
const longest = Math.max(...[...book.values()].map(c => c.length));
const names = [...book.keys()].filter(n => book.get(n).length === longest).sort();
let seed = 20261222; const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }

function stats(values) {
    const years = (values.length - 1) / 252, returns = values.slice(1).map((v, i) => v / values[i] - 1), mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const sd = Math.sqrt(returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1)); let peak = 0, drawdown = 0;
    for (const v of values) { peak = Math.max(peak, v); drawdown = Math.min(drawdown, v / peak - 1); }
    return { yearly: (values.at(-1) / values[0]) ** (1 / years) - 1, drawdown, sharpe: sd ? mean / sd * Math.sqrt(252) : 0 };
}
const room = [], hold = [], trades = [], random = [], verdicts = { PASS: 0, BLOCK: 0, WAIT: 0 };
for (let g = +offset; g < +offset + +groups; g++) {
    const markets = names.slice(g * 6, g * 6 + 6).map(name => ({ id: name, name, candles: book.get(name) }));
    if (markets.length < 6) break;
    const desk = D.createDesk({ markets, bars: 1 });
    for (let pass; (pass = desk.runCycle());) verdicts[pass.verdict]++;
    room.push(stats(desk.curve.map(c => c.equity))); hold.push(stats(desk.curve.map(c => c.benchmark)));
    trades.push(...desk.closed.map(t => t.r));
    for (let i = 0; i < desk.closed.length * 5; i++) { // five random entries for each real one
        const { candles } = markets[Math.floor(next() * 6)], at = D.WINDOW + Math.floor(next() * (longest - D.WINDOW - 2)), range = E.atr(candles.slice(at - 100, at)).at(-1), entry = candles[at].open;
        const risk = 2 * range, trade = { side: 1, entry, stop: entry - risk, target: entry + 2 * risk, units: 1, feePercent: D.RULES.fee };
        if (trade.stop <= 0) continue;
        trade.riskMoney = risk + (entry + trade.stop) * D.RULES.fee / 100;
        for (let k = at; k < longest; k++) { const done = E.stepTrade(trade, candles[k]); if (done) { random.push(done.r); break; } }
    }
}
process.stdout.write(JSON.stringify({ candles: longest, groups: room.length, room, hold, trades, random, verdicts }));
