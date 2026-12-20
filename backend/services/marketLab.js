"use strict";

const { analyzeCandles } = require("./quantAnalysis");
const { evaluatePaperCopy } = require("./paperCopy");

const utcTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const minimumClose = 1e-8;

function validateTimeline(candles) {
    if (!candles.some(candle => candle.time !== undefined)) return "submitted_order";
    let previous = -Infinity;
    for (const candle of candles) {
        if (typeof candle.time !== "string" || !utcTimestamp.test(candle.time)) {
            throw new RangeError("Use an ISO UTC timestamp on every candle or leave all timestamps omitted");
        }
        const time = Date.parse(candle.time);
        const canonical = candle.time.length === 20 ? candle.time.slice(0, -1) + ".000Z" : candle.time;
        if (!Number.isFinite(time) || time <= previous || new Date(time).toISOString() !== canonical) {
            throw new RangeError("Candle timestamps must be valid and strictly increasing");
        }
        previous = time;
    }
    return "explicit_utc";
}

function describeScenario(prices, horizon) {
    const ratios = prices.slice(horizon).map((price, start) => price / prices[start]).sort((a, b) => a - b);
    const percentile = value => {
        const index = (ratios.length - 1) * value;
        const lower = Math.floor(index);
        const upper = Math.ceil(index);
        return ratios[lower] + (ratios[upper] - ratios[lower]) * (index - lower);
    };
    const latest = prices.at(-1);
    const observations = [0.1, 0.5, 0.9].map(level => {
        const ratio = percentile(level);
        return { percentile: level, historicalChange: ratio - 1, illustrativePrice: latest * ratio };
    });
    return { method: "historical_replay", horizon, windows: ratios.length, observations };
}

function runMarketLab(input) {
    const { series, horizon = 1, scenario, paper } = input ?? {};
    if (!Array.isArray(series) || series.length < 1 || series.length > 6 ||
        !Number.isInteger(horizon) || horizon < 1 || horizon > 10) {
        throw new RangeError("Supply 1–6 market series and a horizon of 1–10 observations");
    }
    const symbols = new Set();
    let risk = null;
    const markets = [];
    for (const { symbol: rawSymbol, candles } of series.map(entry => entry ?? {})) {
        const symbol = typeof rawSymbol === "string" ? rawSymbol.trim().toUpperCase() : "";
        if (!/^[A-Z0-9][A-Z0-9._/-]{0,15}$/.test(symbol) || symbols.has(symbol)) {
            throw new RangeError("Use distinct market symbols of at most 16 letters, digits or separators");
        }
        symbols.add(symbol);
        const { simulatedRisk, ...analysis } = analyzeCandles(candles, markets.length === 0 ? scenario : undefined);
        if (simulatedRisk) risk = simulatedRisk;
        const timeline = validateTimeline(candles);
        const prices = candles.map(candle => candle.close);
        if (prices.some(price => price < minimumClose)) throw new RangeError("Closing prices below 0.00000001 are outside this lab's supported range");
        const { ema12, ema26, atr14 } = analysis.indicators;
        markets.push({ symbol, analysis: { ...analysis, timeline }, scenario: describeScenario(prices, horizon),
            scanner: {
                emaRelation: ema12 > ema26 ? "above" : ema12 < ema26 ? "below" : "equal",
                historicalAtrFraction: atr14 / analysis.price,
                latestCloseChange: analysis.price / prices.at(-2) - 1
            }
        });
    }
    return { basis: "submitted_historical_candles", mode: "research_only", observationsPerScenario: horizon,
        markets, risk, paper: paper === undefined ? null : evaluatePaperCopy(paper) };
}

module.exports = { runMarketLab, validateTimeline };
