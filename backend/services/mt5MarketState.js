"use strict";

// How wild gold is: the mean daily range of the last 5 days over that of the 30 days before them.
// Of the 758 Asia breakouts from July 2023 to December 2026, those above 1.5 earned 0.25 of the stop on average and the
// others 0.03, and the wild ones did better in each of the four years. There were only 66 of them, and the line was
// chosen with those years in view, so expect less.
const { brokerTime } = require("./mt5SessionBreakout");
const SEED = require("./goldDays.json"); // [day, high, low] up to 24 December 2026, so that the first weeks are not blind

const RECENT = 5, BEFORE = 30, WILD = 1.5;
const FULL_DAY = 1000;  // minutes that must have been seen, of about 1380
const WINDOW = 56;      // calendar days that may hold the 35 trading days
const DAY = 86_400;
const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;

function createMarketState(db) {
    db.exec("CREATE TABLE IF NOT EXISTS mt5_gold_days (day INTEGER PRIMARY KEY, high REAL NOT NULL, low REAL NOT NULL, minutes INTEGER NOT NULL, last INTEGER NOT NULL) STRICT");
    const plant = db.prepare("INSERT OR IGNORE INTO mt5_gold_days VALUES (?, ?, ?, 1440, 0)");
    for (const [date, high, low] of SEED) plant.run(Date.parse(date) / 1000 / DAY, high, low);
    const add = db.prepare(`INSERT INTO mt5_gold_days VALUES (?, ?, ?, 1, ?) ON CONFLICT (day) DO UPDATE SET
        high = MAX(high, excluded.high), low = MIN(low, excluded.low), minutes = minutes + 1, last = excluded.last`);
    const full = db.prepare("SELECT high, low FROM mt5_gold_days WHERE minutes >= ? AND day < ? AND day >= ? ORDER BY day DESC LIMIT ?");
    let last = db.prepare("SELECT MAX(last) AS last FROM mt5_gold_days").get().last ?? 0;

    // candles: closed one-minute bars, oldest first. Several accounts may report the same ones.
    const observe = db.transaction(candles => {
        for (const { time, high, low } of candles) {
            if (time <= last) continue;
            add.run(Math.floor(brokerTime(time) / DAY), high, low, time);
            last = time;
        }
    });
    // Null while fewer than 35 full days are known.
    function heat(seconds) {
        const today = Math.floor(brokerTime(seconds) / DAY), rows = full.all(FULL_DAY, today, today - WINDOW, RECENT + BEFORE);
        if (rows.length < RECENT + BEFORE) return null;
        const ranges = rows.map(({ high, low }) => (high - low) / high);
        return mean(ranges.slice(0, RECENT)) / mean(ranges.slice(RECENT));
    }
    return { observe, heat };
}

module.exports = { createMarketState, WILD };
