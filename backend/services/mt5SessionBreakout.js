"use strict";

// The Asia range breakout for gold: the high and low from 2:00 to 9:00 broker time, then one trade a day in the direction
// of the first quarter-hour candle that closes beyond them, until 18:00. The stop is one range away, the target 0.35 of that.
// Broker time is New York time plus seven hours, as at Tickmill.
//
// How it was chosen: 21 common bot rules, 2,965 settings, on one-minute gold from July 2023 to December 2026 after the
// spread and 5 cents of slippage. This family was the strongest: 98% of 6,912 nearby settings gained over the whole time.
// The setting used here won 77.7% of 758 trades and gained every year, 1,248 dollars at 0.01 lot, with a largest fall of
// 441. It was picked with all of those years in view, so expect less. A loss is about three times a win.
const RANGE_FROM = 2, RANGE_TO = 9, LAST_HOUR = 18, QUARTER = 900;
// Inflation, jobs and most other American figures come out at 8:30 in New York, 15:30 here, when spreads and slippage jump.
// The 52 breaks of that hour earned about nothing in the test (55 dollars together), so leaving them out costs little.
const NEWS_FROM = 15, NEWS_TO = 16;
// A break against the move of the last twelve closed hours is not traded. From July 2023 to December 2026 those 167 breaks
// lost 239 dollars together, and the average of the others was better both before and after July 2025. Five such filters
// were tried, so part of this can be luck. With fewer closed hours seen, the move is unknown and the break is traded.
const MOVE_HOURS = 12;
const NEEDED = 0.9 * (RANGE_TO - RANGE_FROM) * 60;  // minutes of the range that must have been seen
const TARGET = 0.35, ATR_BARS = 14, BROKER_AHEAD = 7 * 3600;
const RULE_NAME = "asiaBreakout";
const newYork = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });

function brokerTime(time) {
    const part = Object.fromEntries(newYork.formatToParts(new Date(time * 1000)).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) / 1000 + BROKER_AHEAD;
}
const cents = value => Number(value.toFixed(2));
const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;
const newDay = day => ({ day, high: -Infinity, low: Infinity, minutes: 0, done: false });

// store: { read(), write(state) } keeps the day over a restart of the server. When MT5 was off for part of the range, or for
// so long afterwards that a break may have been missed, there is no trade that day.
function createSessionBreakout(store = { read: () => null, write() {} }) {
    const saved = store.read();
    let today = saved?.today ?? newDay(null), last = saved?.last ?? 0, hours = saved?.hours ?? []; // hours: { hour, close }, the running one included

    function againstMove(bar, side) {
        const closed = hours.filter(({ hour }) => hour < Math.floor((bar.time + 60) / 3600));
        return closed.length > MOVE_HOURS && (closed.at(-1).close - closed.at(-1 - MOVE_HOURS).close) * side < 0;
    }

    // The side on which this candle completes the day's first quarter-hour close beyond the range, or 0.
    function take(bar) {
        const local = brokerTime(bar.time), day = Math.floor(local / 86_400), hour = (local % 86_400) / 3600;
        const missed = bar.time - last > QUARTER;
        last = bar.time;
        const clockHour = Math.floor(bar.time / 3600);
        hours = [...hours.filter(item => item.hour !== clockHour), { hour: clockHour, close: bar.close }].slice(-MOVE_HOURS - 2);
        if (day !== today.day) today = newDay(day);
        if (hour >= RANGE_FROM && hour < RANGE_TO) {
            today = { ...today, high: Math.max(today.high, bar.high), low: Math.min(today.low, bar.low), minutes: today.minutes + 1 };
            return 0;
        }
        if (missed && hour >= RANGE_TO) today = { ...today, done: true };
        const startHour = hour - (QUARTER - 60) / 3600;
        if ((local + 60) % QUARTER || startHour < RANGE_TO || startHour >= LAST_HOUR || today.done || today.minutes < NEEDED) return 0;
        const side = bar.close > today.high ? 1 : bar.close < today.low ? -1 : 0;
        if (side) today = { ...today, done: true };
        const entry = hour + 1 / 60;
        return (entry >= NEWS_FROM && entry < NEWS_TO) || (side && againstMove(bar, side)) ? 0 : side;
    }

    // candles: closed one-minute bars, oldest first. Returns null, or a signal in the shape the desk uses.
    // Only the newest candle can give one: a break seen late is not traded.
    function observe(candles) {
        const sides = candles.filter(bar => bar.time > last).map(take), side = sides.at(-1);
        if (sides.length && today.minutes) store.write({ today, last, hours }); // before the first minute of the range there is nothing to keep
        if (!side) return null;
        const bars = candles.slice(-ATR_BARS), atr = mean(bars.map(bar => bar.high - bar.low)), range = today.high - today.low;
        const usual = mean(candles.map(bar => bar.volume)), level = side > 0 ? today.high : today.low, { close } = candles.at(-1);
        if (!(atr > 0) || !(range > 0)) return null;
        return { rule: RULE_NAME, side: side > 0 ? "buy" : "sell", atr, level, moveAtr: Math.abs(close - level) / atr,
            volumeRatio: usual > 0 ? mean(bars.map(bar => bar.volume)) / usual : 0, fixed: { stop: cents(range), target: cents(TARGET * range) } };
    }
    return { observe };
}

module.exports = { createSessionBreakout, brokerTime, RULE_NAME };
