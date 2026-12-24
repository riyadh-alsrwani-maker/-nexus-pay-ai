"use strict";

// Rebuilds backend/data/strategyLab.json. Usage: node scripts/strategy-lab.js <bitstamp historical .csv.gz> <bitstamp updates .csv> <XAUUSDh1.csv>
// Sources and licences are in docs/STRATEGY-LAB.md; the price files are not kept in this repository.
const fs = require("node:fs"), path = require("node:path"), zlib = require("node:zlib"), readline = require("node:readline"), { createHash } = require("node:crypto");
const L = require("../services/strategyLab"), { RULES } = require("../services/commandRoom");
const [oldFile, newFile, goldFile] = process.argv.slice(2), at = s => Date.parse(s + "T00:00:00Z");
const hash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16);

async function bitcoin() {
    const hours = new Map();
    for (const file of [oldFile, newFile]) {
        const raw = fs.createReadStream(file), lines = readline.createInterface({ input: file.endsWith(".gz") ? raw.pipe(zlib.createGunzip()) : raw });
        for await (const line of lines) {
            const [t, o, h, l, c, v] = line.split(",").map(Number); if (!(t > 1_400_000_000) || !(c > 0)) continue;
            const ms = Math.floor(t / 3600) * 3_600_000, bar = hours.get(ms);
            if (!bar) hours.set(ms, { ms, open: o, high: h, low: l, close: c, volume: v, last: t }); else if (t > bar.last) { bar.high = Math.max(bar.high, h); bar.low = Math.min(bar.low, l); bar.close = c; bar.volume += v; bar.last = t; }
        }
    }
    const list = [...hours.values()].sort((a, b) => a.ms - b.ms); if (list.at(-1).last % 3600 !== 3540) list.pop(); // the last hour may be unfinished
    return list;
}
const gold = () => fs.readFileSync(goldFile, "utf8").trim().split(/\r?\n/).slice(1).map(line => { const [d, o, h, l, c, v] = line.split(","); return { ms: Date.parse(d.replace(" ", "T") + "Z"), open: o / 100, high: h / 100, low: l / 100, close: c / 100, volume: Number(v) }; }).filter(c => Number.isFinite(c.ms) && c.close > 0).sort((a, b) => a.ms - b.ms);

const thin = curve => { const step = Math.ceil(curve.length / 90); return curve.filter((_, i) => i % step === 0 || i === curve.length - 1).map(([t, e]) => [t, Math.round(e)]); };
const GRID = []; for (const trigger of Object.keys(L.TRIGGERS)) for (let bits = 0; bits < 32; bits++) for (const [stop, target] of [[2, 4], [2, 6], [3, 6], [3, 9], [2, 9], [4, 12]]) GRID.push({ trigger, filters: Object.keys(L.FILTERS).filter((_, i) => bits >> i & 1), stop, target });
const REFERENCE = { trigger: "cross", filters: [], stop: 2, target: 6 };
let seed = 7; const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;

function study(id, candles, { train, tune, final, end, edge, about }) {
    const x = L.indicators(candles), span = { train: { from: at(train), to: at(tune) }, tune: { from: at(tune), to: at(final) }, final: { from: at(final), to: end } };
    const run = (r, part) => L.simulate(candles, x, r, span[part]);
    // Learn on the first period, choose among the survivors on the second, and look at the third once.
    const ranked = GRID.map(g => ({ g, s: L.score(run(L.rule(g), "train")) })).filter(v => v.s.trades >= 60 && v.s.t !== null).sort((a, b) => b.s.t - a.s.t), short = ranked.slice(0, 20).map(v => ({ ...v, tuned: L.score(run(L.rule(v.g), "tune")) })).filter(v => v.tuned.trades >= 20).sort((a, b) => (b.tuned.t ?? -9) - (a.tuned.t ?? -9)), best = short[0].g;
    const contenders = { current: L.roomRule(), improved: L.rule(best), reference: L.rule(REFERENCE) }, results = {};
    for (const [name, r] of Object.entries(contenders)) { results[name] = {}; for (const part of ["train", "tune", "final"]) { const got = run(r, part); results[name][part] = L.score(got); if (part === "final") { results[name].regimes = L.regimes(candles, got, { ...span.final, edge }); results[name].curve = thin(got.curve); } } }
    const ungated = L.score(L.simulate(candles, x, contenders.current, { ...span.final, gated: false }));
    const keep = L.hold(candles, span.final); results.hold = { curve: thin(keep.curve), final: L.score(keep), regimes: L.regimes(candles, keep, { ...span.final, edge }) };
    // Entries drawn by lot with the improved exits and about the same number of trades: what luck alone reaches.
    const wanted = results.improved.final.signals / candles.filter(c => c.ms >= span.final.from && c.ms < span.final.to).length, luck = Array.from({ length: 300 }, () => L.score(L.simulate(candles, x, { stop: best.stop, target: best.target, at: () => random() < wanted }, span.final)).net).sort((a, b) => a - b);
    const lab = Object.keys(L.FILTERS).map(f => { const on = best.filters.includes(f), other = { ...best, filters: on ? best.filters.filter(v => v !== f) : [...best.filters, f] }, pick = s => ({ net: s.net, trades: s.trades, averageR: s.averageR, drawdown: s.drawdown }), parts = {}; for (const part of ["train", "tune", "final"]) { const a = pick(results.improved[part]), b = pick(L.score(run(L.rule(other), part))); parts[part] = on ? { on: a, off: b } : { on: b, off: a }; } return { id: f, name: L.FILTERS[f].name, used: on, ...parts }; });
    const points = Array.from({ length: 60 }, (_, k) => L.WARM + 400 + Math.floor(k * (candles.length - L.WARM - 500) / 60)), signalPoints = []; for (let i = candles.length - 2; i > candles.length / 2 && signalPoints.length < 40; i--) if (contenders.improved.at(x, i, candles)) signalPoints.push(i);
    const cut = Object.fromEntries(Object.entries(contenders).map(([k, r]) => [k, L.lookahead(candles, r, [...points, ...signalPoints])]));
    const gaps = candles.slice(1).filter((c, i) => c.ms - candles[i].ms !== L.HOUR).length;
    const luckView = { runs: luck.length, median: luck[150], p95: luck[285], beaten: luck.filter(v => v < results.improved.final.net).length / luck.length };
    return { id, verdict: L.verdict({ results, luck: luckView }), ...about, candles: candles.length, first: candles[0].ms, last: candles.at(-1).ms, gaps, quiet: candles.filter(c => !(c.volume > 0)).length, periods: Object.fromEntries(Object.entries(span).map(([k, v]) => [k, [v.from, v.to]])), edge, tried: GRID.length, survived: ranked.length, chosen: { trigger: L.TRIGGERS[best.trigger].name, filters: best.filters.map(f => L.FILTERS[f].name), ...best, filterIds: best.filters }, results, ungated, luck: luckView, lab, lookahead: cut };
}
(async () => {
    const btc = await bitcoin(), xau = gold(), out = { made: new Date().toISOString(), rules: { start: RULES.start, fee: RULES.fee, slip: RULES.slip, risk: RULES.risk, share: RULES.share, hours: RULES.hours, minReward: RULES.minReward, judgeAfter: RULES.judgeAfter }, files: { btc: [hash(oldFile), hash(newFile)], xau: [hash(goldFile)] }, assets: [
        study("BTC", btc.filter(c => c.ms >= at("2015-12-01")), { train: "2016-01-01", tune: "2021-01-01", final: "2023-01-01", end: btc.at(-1).ms + 1, edge: 0.1, about: { name: "بيتكوين", venue: "Bitstamp", kind: "فوري BTC/USD", group: "crypto" } }),
        study("XAU", xau, { train: "2012-06-01", tune: "2018-01-01", final: "2020-01-01", end: xau.at(-1).ms + 1, edge: 0.03, about: { name: "الذهب", venue: "وسيط فوركس غير مسمّى في المصدر", kind: "فوري XAU/USD، وليس الذهب المرمّز", group: "metal" } })],
        untested: ["ETH-USDT", "SOL-USDT", "XRP-USDT", "DOGE-USDT", "LTC-USDT", "XAUT-USDT", "PAXG-USDT"] };
    fs.writeFileSync(path.join(__dirname, "../data/strategyLab.json"), JSON.stringify(out, (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v)) + "\n");
    for (const a of out.assets) { console.log(`\n${a.id} ${new Date(a.first).toISOString().slice(0, 10)}..${new Date(a.last).toISOString().slice(0, 10)} bars ${a.candles} gaps ${a.gaps} quiet ${a.quiet} | tried ${a.tried} survived ${a.survived}\nchosen`, a.chosen.trigger, a.chosen.filterIds, a.chosen.stop, a.chosen.target); for (const [k, r] of Object.entries(a.results)) for (const p of ["train", "tune", "final"]) if (r[p]) { const s = r[p]; console.log(k.padEnd(10), p.padEnd(6), "net", (s.net * 100).toFixed(2) + "%", "dd", (s.drawdown * 100).toFixed(2) + "%", "n", s.trades, "win", s.winRate?.toFixed(2), "avgR", s.averageR?.toFixed(3), "t", s.t?.toFixed(2), "sig", s.signals, "ref", s.refused, JSON.stringify(s.blocked)); } console.log("regimes", JSON.stringify(Object.fromEntries(Object.entries(a.results).map(([k, r]) => [k, r.regimes])))); console.log("ungated current", a.ungated.net, a.ungated.trades, a.ungated.averageR, a.ungated.t, "luck", JSON.stringify(a.luck), "look", JSON.stringify(a.lookahead)); for (const l of a.lab) console.log(" ", l.id, l.used ? "ON" : "off", ["train", "tune", "final"].map(p => `${p}: on ${(l[p].on.net * 100).toFixed(2)}%/${l[p].on.trades} off ${(l[p].off.net * 100).toFixed(2)}%/${l[p].off.trades}`).join(" | ")); }
})();
