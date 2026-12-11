"use strict";

function ema(prices, period) {
    const alpha = 2 / (period + 1);
    const initial = prices.slice(0, period).reduce((mean, value) => mean + value / period, 0);
    return prices.slice(period).reduce((average, value) => (1 - alpha) * average + alpha * value, initial);
}

function analyzeCandles(candles, scenario) {
    if (!Array.isArray(candles) || candles.length < 50 || candles.length > 250 || candles.some(candle =>
        !candle || ![candle.high, candle.low, candle.close].every(value => Number.isFinite(value) && value > 0 && value <= 1e12) ||
        candle.high < candle.close || candle.close < candle.low)) throw new RangeError("Expected 50–250 valid, chronological candles");
    const prices = candles.map(candle => candle.close);
    const fast = ema(prices, 12);
    const slow = ema(prices, 26);
    let gain = 0;
    let loss = 0;
    let range = 0;
    for (let index = candles.length - 14; index < candles.length; index++) {
        const { high, low, close } = candles[index];
        const previous = prices[index - 1];
        gain += Math.max(0, close - previous);
        loss += Math.max(0, previous - close);
        range += Math.max(high - low, Math.abs(high - previous), Math.abs(low - previous));
    }
    const rsi = gain + loss === 0 ? 50 : 100 * gain / (gain + loss);
    const result = { basis: "submitted_historical_candles", price: prices.at(-1), samples: prices.length,
        methods: { rsi14: "simple_rolling", atr14: "simple_rolling" },
        indicators: { ema12: fast, ema26: slow, rsi14: rsi, atr14: range / 14 } };
    if (scenario !== undefined) result.simulatedRisk = simulateRisk(scenario);
    return result;
}

function simulateRisk(scenario) {
    const { startingCapital, dailyLoss, riskFraction, dailyLossLimit } = scenario ?? {};
    if (!Number.isFinite(startingCapital) || startingCapital <= 0 || startingCapital > 1e12 ||
        !Number.isFinite(dailyLoss) || dailyLoss < 0 || dailyLoss > 1e12 ||
        !Number.isFinite(riskFraction) || riskFraction <= 0 || riskFraction > 0.02 ||
        !Number.isFinite(dailyLossLimit) || dailyLossLimit <= 0 || dailyLossLimit > 0.1) {
        throw new RangeError("Invalid hypothetical risk scenario");
    }
    const dailyLossFraction = dailyLoss / startingCapital;
    if (!Number.isFinite(dailyLossFraction)) throw new RangeError("Risk ratio out of range");
    return { hypotheticalRiskAmount: startingCapital * riskFraction, dailyLossFraction,
        lossLimitReached: dailyLossFraction >= dailyLossLimit };
}

module.exports = { analyzeCandles };
