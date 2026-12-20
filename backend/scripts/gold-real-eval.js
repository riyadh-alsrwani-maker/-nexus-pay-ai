"use strict";
// Real-data evaluation: replays the agents on the latest PAXG/USDT candles, with and without the execution guards.
// Usage: node scripts/gold-real-eval.js [interval ...]   (needs network access to data-api.binance.vision)
const { fetchKlines } = require("../services/binanceMarketData");
const { runAgentBacktest } = require("../services/agentBacktest");

const LEGACY = { costFloorMultiple: 0, trendFilter: false, teamAgreement: 0.5, breakevenAtR: 0, trailAtrMultiple: 0, cooldownBars: 0 };
const pct = v => (v * 100).toFixed(1).padStart(6) + "%";

(async () => {
    const intervals = process.argv.slice(2).length ? process.argv.slice(2) : ["1h", "4h", "1d"];
    for (const interval of intervals) {
        const { candles } = await fetchKlines({ symbol: "PAXGUSDT", interval, limit: 999 });
        console.log(`\n=== PAXGUSDT ${interval}: ${candles.length} candles, ${candles[0].time} -> ${candles.at(-1).time}`);
        for (const [label, options] of [["legacy", LEGACY], ["guarded", {}]]) {
            const r = runAgentBacktest(candles, options);
            console.log(`-- ${label} (buy & hold ${pct(r.baseline.returnPct)}, dd ${pct(r.baseline.maxDrawdown)})`);
            for (const a of r.ranking) {
                console.log(`${a.agent.padEnd(28)} ${pct(a.returnPct)} trades ${String(a.trades).padStart(3)} win ${a.winRate === null ? "  -  " : pct(a.winRate)}` +
                    ` PF ${a.profitFactor === null ? " inf" : a.profitFactor.toFixed(2)} dd ${pct(a.maxDrawdown)} avgR ${a.averageR === null ? "-" : a.averageR.toFixed(2)}` +
                    ` fees ${a.feesPaid.toFixed(0)} ${a.verdict}${a.beatsBaseline ? " beats-baseline" : ""}`);
            }
        }
    }
})().catch(error => { console.error(error.message); process.exit(1); });
