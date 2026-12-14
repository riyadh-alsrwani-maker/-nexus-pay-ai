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

function benchmarkReplay(prices, horizon) {
    const warmup = 30;
    const minimumSamples = 3;
    let baselineError = 0;
    let replayError = 0;
    let samples = 0;
    for (let origin = warmup; origin + horizon < prices.length; origin += horizon) {
        const priorReturns = prices.slice(horizon, origin + 1)
            .map((close, start) => close / prices[start] - 1)
            .sort((a, b) => a - b);
        const middle = Math.floor(priorReturns.length / 2);
        const median = (priorReturns[middle] + priorReturns[Math.floor((priorReturns.length - 1) / 2)]) / 2;
        const actual = prices[origin + horizon] / prices[origin] - 1;
        baselineError += Math.abs(actual);
        replayError += Math.abs(actual - median);
        samples++;
    }
    if (samples < minimumSamples) return { status: "insufficient_observations", samples };
    return {
        status: "measured",
        samples,
        horizon,
        medianReplayMeanAbsoluteReturnError: replayError / samples,
        noChangeMeanAbsoluteReturnError: baselineError / samples
    };
}

function williamsPercentRange(candles) {
    const recent = candles.slice(-14);
    const highest = Math.max(...recent.map(candle => candle.high));
    const lowest = Math.min(...recent.map(candle => candle.low));
    if (highest === lowest) return null;
    return -100 * (highest - recent.at(-1).close) / (highest - lowest) || 0;
}

const paperLevelsUsd = Object.freeze([100, 1000, 5000, 10000, 20000, 50000, 100000, 150000, 300000, 600000, 1000000]);

function assessPaperProgress(points) {
    if (!Array.isArray(points) || points.length < 2 || points.length > 250 ||
        points[0]?.equityUsd !== paperLevelsUsd[0] || points.some(point =>
            !point || !Number.isFinite(point.equityUsd) || point.equityUsd < 0 || point.equityUsd > 1e12)) {
        throw new RangeError("Supply 2–250 paper equity observations in USD starting at 100");
    }
    if (validateTimeline(points) !== "explicit_utc") throw new RangeError("Paper equity observations require UTC timestamps");
    const stages = paperLevelsUsd.slice(1).map((targetUsd, index) => ({
        fromUsd: paperLevelsUsd[index], targetUsd, firstHit: null
    }));
    let peakUsd = points[0].equityUsd;
    let maxDrawdown = 0;
    let next = 0;
    for (const [index, { time, equityUsd }] of points.entries()) {
        peakUsd = Math.max(peakUsd, equityUsd);
        maxDrawdown = Math.max(maxDrawdown, (peakUsd - equityUsd) / peakUsd);
        const previous = next;
        while (next < stages.length && equityUsd >= stages[next].targetUsd) {
            stages[next].firstHit = {
                time, equityUsd, observationsElapsed: index,
                elapsedMs: Date.parse(time) - Date.parse(points[0].time),
                overshootUsd: equityUsd - stages[next].targetUsd,
                crossedWithPreviousStage: previous !== next
            };
            next++;
        }
    }
    return {
        basis: "submitted_paper_equity_usd",
        stages,
        observations: points.length,
        endingEquityUsd: points.at(-1).equityUsd,
        peakUsd,
        maxDrawdown,
        nextTargetUsd: stages[next]?.targetUsd ?? null
    };
}

function runMarketLab(input) {
    const { series, horizon = 1, scenario, paper, paperEquity } = input ?? {};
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
        markets.push({ symbol, analysis: { ...analysis, timeline }, scenario: describeScenario(prices, horizon), benchmark: benchmarkReplay(prices, horizon),
            scanner: {
                williamsR14: williamsPercentRange(candles),
                emaRelation: ema12 > ema26 ? "above" : ema12 < ema26 ? "below" : "equal",
                historicalAtrFraction: atr14 / analysis.price,
                latestCloseChange: analysis.price / prices.at(-2) - 1
            }
        });
    }
    return { basis: "submitted_historical_candles", mode: "research_only", observationsPerScenario: horizon,
        markets, risk, paper: paper === undefined ? null : evaluatePaperCopy(paper),
        paperProgress: paperEquity === undefined ? null : assessPaperProgress(paperEquity) };
}

module.exports = { runMarketLab, assessPaperProgress };
