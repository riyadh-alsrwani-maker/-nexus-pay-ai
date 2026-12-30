"use strict";

// The momentum mode of the owner's "MIRACLE BASKET ENGINE" 1.10, on paper only: it never sends an order.
// The file opens ten equal trades at one price, so its result in R is that of a single trade, and one row stands for the ten.
// The bot reports one-minute candles, so the hourly ones are built here and kept in the database. The averages need
// WARM_HOURS of them first, about a week of trading.
//
// Measured on gold, July 2023 to December 2026, after the spread and 5 cents of slippage, with ten trades of 0.01 lot:
//   July 2023 to June 2025:     -946 dollars, -0.006R a trade.
//   July 2025 to December 2026: 11,388 dollars, 0.081R a trade, but -556 dollars without its ten best trades.
// So it is unproven. The grid and the averaging mode of the same file lost money after July 2025 and are not here.
const HOUR = 3600, MINUTE = 60;
const FAST = 20, SLOW = 50, PERIOD = 14, VOLUME_HOURS = 20;
const WARM_HOURS = 150, KEEP_HOURS = 400;
const STOP_ATR = 1.5, BUFFER_ATR = 0.25, REWARD = 2, MAX_SPREAD_ATR = 0.1, MIN_VOLUME = 1.2;
const LATEST_ENTRY = 10 * MINUTE; // after the hour began
const NAME = "basket";

const hourOf = time => Math.floor(time / HOUR) * HOUR;

function average(values, period) {
    const weight = 2 / (period + 1);
    return values.reduce((mean, value) => mean + weight * (value - mean), values[0]);
}

function strength(closes) { // RSI with Wilder's smoothing
    let up = 0, down = 0;
    for (let i = 1; i < closes.length; i++) {
        const change = closes[i] - closes[i - 1], gain = Math.max(change, 0), loss = Math.max(-change, 0);
        up = i <= PERIOD ? up + gain / PERIOD : (up * (PERIOD - 1) + gain) / PERIOD;
        down = i <= PERIOD ? down + loss / PERIOD : (down * (PERIOD - 1) + loss) / PERIOD;
    }
    return down ? 100 - 100 / (1 + up / down) : 100;
}

// The usual range of an hour, up to and including hours[last]. MetaTrader's ATR is a plain mean.
function usualRange(hours, last) {
    if (last < PERIOD) return null;
    let total = 0;
    for (let i = last - PERIOD + 1; i <= last; i++) {
        total += Math.max(hours[i].high, hours[i - 1].close) - Math.min(hours[i].low, hours[i - 1].close);
    }
    return total / PERIOD;
}

// The trade the closed hours ask for, or null.
function basketSignal(hours) {
    if (hours.length < WARM_HOURS) return null;
    const last = hours.at(-1), closes = hours.map(hour => hour.close), atr = usualRange(hours, hours.length - 1);
    const usualVolume = hours.slice(-1 - VOLUME_HOURS, -1).reduce((sum, hour) => sum + hour.volume, 0) / VOLUME_HOURS;
    if (!(atr > 0) || !(usualVolume > 0) || last.volume / usualVolume < MIN_VOLUME) return null;
    const fast = average(closes, FAST), slow = average(closes, SLOW), rsi = strength(closes), move = last.close - closes.at(-2);
    const found = side => ({ side, atr, low: last.low, high: last.high });
    if (fast > slow && last.close > fast && move > atr * 0.5 && rsi > 55 && rsi < 75) return found("buy");
    if (fast < slow && last.close < fast && -move > atr * 0.5 && rsi < 45 && rsi > 25) return found("sell");
    return null;
}

function basketPlan({ side, atr, low, high }, quote) {
    const spread = quote.ask - quote.bid, buy = side === "buy", entry = buy ? quote.ask : quote.bid;
    if (spread > atr * MAX_SPREAD_ATR) return null;
    const stop = buy ? Math.min(low - atr * BUFFER_ATR, quote.bid - atr * STOP_ATR)
        : Math.max(high + atr * BUFFER_ATR + spread, quote.ask + atr * STOP_ATR);
    return { side, referencePrice: entry, stopLoss: stop, takeProfit: entry + REWARD * (entry - stop) };
}

// Carries the paper trade over a closed minute. closed: the hour that ended just before this minute, or null.
// The stop is checked first, so a candle that touches both ends is a loss.
function carryBasket(trade, bar, closed) {
    const direction = trade.side === "buy" ? 1 : -1, add = direction > 0 ? 0 : trade.spread; // candles show the bid; a sell closes at the ask
    const first = bar.open + add, worst = direction > 0 ? bar.low : bar.high + add, best = direction > 0 ? bar.high : bar.low + add;
    const level = closed && (direction > 0 ? closed.low - closed.atr * BUFFER_ATR : closed.high + closed.atr * BUFFER_ATR + trade.spread);
    const better = closed !== null && direction * (level - trade.stop) > 0 && direction * (first - level) > 0;
    const stop = better ? level : trade.stop;
    if (direction * (worst - stop) <= 0) return { exit: direction * (first - stop) <= 0 ? first : stop };
    return direction * (best - trade.target) >= 0 ? { exit: trade.target } : { stop };
}

// memory: { read(), write(hours) } keeps the closed hours over a restart. The minutes of the open hour come again with the next report.
function createBasketPaper(memory = { read: () => null, write() {} }) {
    const saved = memory.read();
    let hours = Array.isArray(saved) ? saved : [], open = null, seen = hours.length ? hours.at(-1).time + HOUR - MINUTE : -Infinity;

    function close() {
        hours = [...hours, open].slice(-KEEP_HOURS);
        open = null;
        memory.write(hours);
    }

    // Every report of gold candles, oldest first; a candle seen before changes nothing. Returns a signal once, as its hour closes.
    function observe(candles) {
        let closedNow = false;
        for (const bar of candles) {
            if (bar.time <= seen) continue;
            const start = hourOf(bar.time);
            closedNow = false;
            if (open && start !== open.time) { close(); closedNow = bar.time - start < LATEST_ENTRY; }
            open = open ? { ...open, high: Math.max(open.high, bar.high), low: Math.min(open.low, bar.low), close: bar.close, volume: open.volume + bar.volume }
                : { time: start, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume };
            seen = bar.time;
            if (bar.time + MINUTE === start + HOUR) { close(); closedNow = true; }
        }
        return closedNow ? basketSignal(hours) : null;
    }

    // The closed hour a stop follows at this minute: only at the first minute seen of a new hour, and not in the trade's first hour.
    function closedBefore(time, trade) {
        if (hourOf(time) <= hourOf(Math.max(trade.seen, trade.opened))) return null;
        const last = hours.findLastIndex(hour => hour.time < hourOf(time)), atr = last < 0 ? null : usualRange(hours, last);
        return atr ? { low: hours[last].low, high: hours[last].high, atr } : null;
    }
    return { observe, closedBefore };
}

module.exports = { NAME, WARM_HOURS, createBasketPaper, basketSignal, basketPlan, carryBasket };
