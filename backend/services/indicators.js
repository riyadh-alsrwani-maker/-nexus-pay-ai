"use strict";

// Pure technical indicators. Every series has the same length as its input and
// holds null until enough observations exist, so results line up with candles.

function assertPeriod(period) {
    if (!Number.isInteger(period) || period < 1 || period > 1000) throw new RangeError("Invalid indicator period");
}

const blank = length => new Array(length).fill(null);

// Applies a series function to the part of a series that starts at its first
// non-null value, then restores the leading nulls.
function onSeries(series, indicator) {
    const first = series.findIndex(value => value !== null);
    if (first === -1) return blank(series.length);
    return [...blank(first), ...indicator(series.slice(first))];
}

function sma(values, period) {
    assertPeriod(period);
    const result = blank(values.length);
    let sum = 0;
    for (let index = 0; index < values.length; index++) {
        sum += values[index];
        if (index >= period) sum -= values[index - period];
        if (index >= period - 1) result[index] = sum / period;
    }
    return result;
}

function ema(values, period) {
    assertPeriod(period);
    const result = blank(values.length);
    if (values.length < period) return result;
    const alpha = 2 / (period + 1);
    let previous = values.slice(0, period).reduce((total, value) => total + value, 0) / period;
    result[period - 1] = previous;
    for (let index = period; index < values.length; index++) {
        previous = alpha * values[index] + (1 - alpha) * previous;
        result[index] = previous;
    }
    return result;
}

function relativeStrength(gain, loss) {
    if (gain + loss === 0) return 50;
    if (loss === 0) return 100;
    return 100 - 100 / (1 + gain / loss);
}

// Wilder's smoothing.
function rsi(closes, period = 14) {
    assertPeriod(period);
    const result = blank(closes.length);
    if (closes.length <= period) return result;
    let gain = 0;
    let loss = 0;
    for (let index = 1; index <= period; index++) {
        const change = closes[index] - closes[index - 1];
        if (change >= 0) gain += change; else loss -= change;
    }
    let averageGain = gain / period;
    let averageLoss = loss / period;
    result[period] = relativeStrength(averageGain, averageLoss);
    for (let index = period + 1; index < closes.length; index++) {
        const change = closes[index] - closes[index - 1];
        averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
        averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
        result[index] = relativeStrength(averageGain, averageLoss);
    }
    return result;
}

function macd(closes, fast = 12, slow = 26, signalPeriod = 9) {
    const fastLine = ema(closes, fast);
    const slowLine = ema(closes, slow);
    const line = closes.map((_, index) => fastLine[index] !== null && slowLine[index] !== null ? fastLine[index] - slowLine[index] : null);
    const signal = onSeries(line, values => ema(values, signalPeriod));
    const histogram = line.map((value, index) => value !== null && signal[index] !== null ? value - signal[index] : null);
    return { line, signal, histogram };
}

function bollinger(closes, period = 20, multiplier = 2) {
    assertPeriod(period);
    const upper = blank(closes.length);
    const lower = blank(closes.length);
    const percentB = blank(closes.length);
    const bandwidth = blank(closes.length);
    const middle = sma(closes, period);
    for (let index = period - 1; index < closes.length; index++) {
        const mean = middle[index];
        let variance = 0;
        for (let offset = index - period + 1; offset <= index; offset++) variance += (closes[offset] - mean) ** 2;
        const deviation = Math.sqrt(variance / period);
        upper[index] = mean + multiplier * deviation;
        lower[index] = mean - multiplier * deviation;
        const width = upper[index] - lower[index];
        percentB[index] = width === 0 ? 0.5 : (closes[index] - lower[index]) / width;
        bandwidth[index] = mean === 0 ? 0 : width / mean;
    }
    return { upper, middle, lower, percentB, bandwidth };
}

function trueRange(candles, index) {
    const { high, low } = candles[index];
    if (index === 0) return high - low;
    const previousClose = candles[index - 1].close;
    return Math.max(high - low, Math.abs(high - previousClose), Math.abs(low - previousClose));
}

// Wilder's average true range.
function atr(candles, period = 14) {
    assertPeriod(period);
    const result = blank(candles.length);
    if (candles.length < period) return result;
    let previous = 0;
    for (let index = 0; index < period; index++) previous += trueRange(candles, index);
    previous /= period;
    result[period - 1] = previous;
    for (let index = period; index < candles.length; index++) {
        previous = (previous * (period - 1) + trueRange(candles, index)) / period;
        result[index] = previous;
    }
    return result;
}

function stochastic(candles, kPeriod = 14, dPeriod = 3) {
    assertPeriod(kPeriod);
    const k = blank(candles.length);
    for (let index = kPeriod - 1; index < candles.length; index++) {
        let highest = -Infinity;
        let lowest = Infinity;
        for (let offset = index - kPeriod + 1; offset <= index; offset++) {
            highest = Math.max(highest, candles[offset].high);
            lowest = Math.min(lowest, candles[offset].low);
        }
        k[index] = highest === lowest ? 50 : 100 * (candles[index].close - lowest) / (highest - lowest);
    }
    return { k, d: onSeries(k, values => sma(values, dPeriod)) };
}

// Largest peak-to-trough fall as a fraction between 0 and 1.
function maxDrawdown(closes) {
    let peak = -Infinity;
    let worst = 0;
    for (const close of closes) {
        peak = Math.max(peak, close);
        worst = Math.max(worst, (peak - close) / peak);
    }
    return worst;
}

function lowest(candles, count) {
    return Math.min(...candles.slice(-count).map(candle => candle.low));
}

function highest(candles, count) {
    return Math.max(...candles.slice(-count).map(candle => candle.high));
}

module.exports = { sma, ema, rsi, macd, bollinger, atr, stochastic, maxDrawdown, lowest, highest };
