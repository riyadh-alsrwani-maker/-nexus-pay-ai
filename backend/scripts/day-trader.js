#!/usr/bin/env node
"use strict";

// Command line for the miracle-day-trader skill. Reads candles from a file, prints JSON, writes nothing and sends nothing.
const fs = require("node:fs");
const E = require("../public/academy/engine");

function readCandles(file) {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const candles = Array.isArray(data) ? data : data.candles;
    if (!Array.isArray(candles)) throw new RangeError("Expected an array of candles or { candles: [...] }");
    return candles;
}
const round = value => JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "number" ? Number(v.toPrecision(8)) : v)));

function run([command, file, ...rest]) {
    const flags = {};
    for (let i = 0; i < rest.length; i += 2) {
        const name = /^--([a-z-]+)$/.exec(rest[i] ?? "")?.[1];
        if (!name || rest[i + 1] === undefined) throw new RangeError("Flags are written as --name value");
        flags[name] = rest[i + 1];
    }
    const number = (name, fallback) => { const v = flags[name] === undefined ? fallback : Number(flags[name]); if (!Number.isFinite(v)) throw new RangeError("Missing or invalid --" + name); return v; };
    if (!["read", "scan", "candles", "entry", "plan"].includes(command) || !file) throw new RangeError("Usage: day-trader.js read|scan|candles|entry|plan <candles.json> [--flag value]");
    const candles = readCandles(file), reading = E.readMarket(candles); // validates every candle
    if (command === "read") { const { ema20, ema50, ...rest2 } = reading; return round({ candles: candles.length, ...rest2 }); }
    if (command === "scan") return round({ candles: candles.length, setups: E.scanSetups(candles) });
    if (command === "candles") return round({ candles: candles.length, found: candles.map((c, i) => ({ at: i, time: c.time, patterns: E.candlePatterns(candles, i).map(p => p.id) })).slice(-number("last", 20)).filter(x => x.patterns.length), note: "A pattern describes what happened. Our study found no reliable effect on what follows." });
    if (command === "entry") return round(E.entrySignal(candles, number("span", 20)));
    // plan: stop and target first, then the replay, then the size, then the gate
    const side = flags.side === "short" ? -1 : 1, entry = number("entry", reading.price), stop = number("stop", entry - side * 2 * reading.atr), target = number("target", entry + side * 2 * Math.abs(entry - stop));
    const replay = E.timeMachine(candles, { side, entry, stop, target, seed: number("seed", 19) });
    const riskPercent = number("risk", 1), size = E.positionSize({ balance: number("balance"), riskPercent, entry, stop, feePercent: number("fee", 0.1) });
    const checks = [
        ["risk per trade is 1% or less", riskPercent <= 1], ["reward is at least the risk", Math.abs(target - entry) >= Math.abs(entry - stop)],
        ["stop is at least one ATR away", Math.abs(entry - stop) >= reading.atr * 0.999], ["the replay does not lean to the stop", !replay.verdict.endsWith("stop")],
        ["no leverage needed", !size.capped]].map(([rule, pass]) => ({ rule, pass }));
    return round({ side: side > 0 ? "long" : "short", entry, stop, target, replay, size, checks, verdict: checks.every(c => c.pass) ? "PASS" : "BLOCK", note: "Paper research. Not a recommendation." });
}
if (require.main === module) {
    try { console.log(JSON.stringify(run(process.argv.slice(2)), null, 2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { run };
