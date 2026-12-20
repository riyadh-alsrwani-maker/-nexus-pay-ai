"use strict";

// Live candles pushed by the MT5 Expert Advisor. They come from the same terminal
// and broker that will execute the orders, so analysis sees the prices it trades on.
// Only CLOSED candles are accepted: a forming bar would change under the indicators.

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const { normalizeSymbol, validateTimeframe } = require("./tradingProfessors");

const barMilliseconds = { "1m": 60000, "5m": 300000, "15m": 900000, "1h": 3600000, "4h": 14400000, "1d": 86400000, "1w": 604800000 };
const maximumPerPush = 250;
const keepPerSeries = 1000;
const clockToleranceMs = 60000;
const staleAfterBars = 2;
const maximumSeries = 60;

const priceOk = value => Number.isFinite(value) && value > 0 && value <= 1e12;

function validateCandles(candles, timeframe, nowMs) {
    if (!Array.isArray(candles) || candles.length < 1 || candles.length > maximumPerPush) {
        throw new RangeError("Send 1–" + maximumPerPush + " candles per push");
    }
    const bar = barMilliseconds[timeframe];
    let previous = -Infinity;
    for (const candle of candles) {
        const { time, open, high, low, close, volume } = candle ?? {};
        if (!Number.isSafeInteger(time) || time <= previous) throw new RangeError("Candle times must be increasing UTC milliseconds");
        if (![open, high, low, close].every(priceOk) || high < Math.max(open, close, low) || low > Math.min(open, close)) {
            throw new RangeError("Invalid prices in the candle at " + new Date(time).toISOString());
        }
        if (!Number.isFinite(volume) || volume < 0 || volume > 1e15) throw new RangeError("Invalid volume");
        if (time + bar > nowMs + clockToleranceMs) throw new RangeError("Only closed candles are accepted (" + new Date(time).toISOString() + " is still forming or in the future)");
        previous = time;
    }
}

function openMarketStore(filename, { now = Date.now } = {}) {
    let target = filename;
    if (filename !== ":memory:") {
        target = path.resolve(filename);
        if (!fs.existsSync(path.dirname(target))) throw new Error("Market data directory does not exist");
        fs.closeSync(fs.openSync(target, "a", 0o600));
    }
    const db = new Database(target);
    try {
        db.pragma("busy_timeout = 5000");
        db.exec(`CREATE TABLE IF NOT EXISTS market_candles (
            symbol TEXT NOT NULL,
            timeframe TEXT NOT NULL,
            time INTEGER NOT NULL,
            open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
            volume REAL NOT NULL,
            PRIMARY KEY (symbol, timeframe, time)
        ) WITHOUT ROWID;`);
    } catch (error) {
        db.close();
        throw error;
    }
    const upsert = db.prepare(`INSERT INTO market_candles (symbol, timeframe, time, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (symbol, timeframe, time) DO UPDATE SET open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume`);
    const prune = db.prepare(`DELETE FROM market_candles WHERE symbol = ? AND timeframe = ? AND time <
        (SELECT MIN(time) FROM (SELECT time FROM market_candles WHERE symbol = ? AND timeframe = ? ORDER BY time DESC LIMIT ?))`);
    const knownSeries = db.prepare("SELECT 1 FROM market_candles WHERE symbol = ? AND timeframe = ? LIMIT 1");
    const seriesCount = db.prepare("SELECT COUNT(*) AS count FROM (SELECT DISTINCT symbol, timeframe FROM market_candles)");

    function ingest(input) {
        const symbol = normalizeSymbol(input?.symbol);
        const timeframe = validateTimeframe(input?.timeframe);
        validateCandles(input?.candles, timeframe, now());
        return db.transaction(() => {
            if (!knownSeries.get(symbol, timeframe) && seriesCount.get().count >= maximumSeries) {
                throw new RangeError("Too many symbol and timeframe series (limit " + maximumSeries + ")");
            }
            for (const c of input.candles) upsert.run(symbol, timeframe, c.time, c.open, c.high, c.low, c.close, c.volume);
            prune.run(symbol, timeframe, symbol, timeframe, keepPerSeries);
            return { symbol, timeframe, stored: input.candles.length, lastTime: new Date(input.candles.at(-1).time).toISOString() };
        })();
    }

    function candles({ symbol, timeframe, limit = maximumPerPush }) {
        const name = normalizeSymbol(symbol);
        const frame = validateTimeframe(timeframe);
        if (!Number.isInteger(limit) || limit < 1 || limit > maximumPerPush) throw new RangeError("limit must be 1–" + maximumPerPush);
        const rows = db.prepare("SELECT time, open, high, low, close, volume FROM market_candles WHERE symbol = ? AND timeframe = ? ORDER BY time DESC LIMIT ?")
            .all(name, frame, limit).reverse();
        const last = rows.at(-1);
        const ageMs = last ? now() - (last.time + barMilliseconds[frame]) : null;
        return {
            symbol: name, timeframe: frame, count: rows.length,
            ageMinutes: ageMs === null ? null : Math.max(0, Math.round(ageMs / 60000)),
            stale: ageMs === null || ageMs > staleAfterBars * barMilliseconds[frame],
            candles: rows.map(row => ({ ...row, time: new Date(row.time).toISOString() }))
        };
    }

    function symbols() {
        const rows = db.prepare("SELECT symbol, timeframe, COUNT(*) AS count, MAX(time) AS last FROM market_candles GROUP BY symbol, timeframe ORDER BY symbol, timeframe").all();
        return rows.map(row => {
            const ageMs = now() - (row.last + barMilliseconds[row.timeframe]);
            return { symbol: row.symbol, timeframe: row.timeframe, count: row.count, lastTime: new Date(row.last).toISOString(),
                ageMinutes: Math.max(0, Math.round(ageMs / 60000)), stale: ageMs > staleAfterBars * barMilliseconds[row.timeframe] };
        });
    }

    return { ingest, candles, symbols, close: () => db.close() };
}

module.exports = { openMarketStore, maximumPerPush, keepPerSeries };
