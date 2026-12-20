"use strict";

// Track record for the professors. Each directional signal is stored with its
// entry price, invalidation level and horizon. Later candles settle it as a hit
// or a miss, and the results become the weights the consensus uses.
// The ledger is its own SQLite file; it never touches the owner database.

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const { validateTimeline } = require("./marketLab");
const { normalizeSymbol, validateTimeframe } = require("./tradingProfessors");

// Below this many settled signals a professor keeps the neutral weight of 1.
const minimumSettled = 10;
const maximumSettlementCandles = 250;

const round = (value, places) => Number(value.toFixed(places));

function evaluateSignal(signal, futureCandles) {
    if (futureCandles.length < signal.horizonBars) return null;
    const sign = signal.stance === "bullish" ? 1 : -1;
    let exitPrice = futureCandles[signal.horizonBars - 1].close;
    let invalidated = false;
    for (const candle of futureCandles.slice(0, signal.horizonBars)) {
        const touched = signal.invalidation !== null && (sign === 1 ? candle.low <= signal.invalidation : candle.high >= signal.invalidation);
        if (touched) {
            invalidated = true;
            exitPrice = signal.invalidation;
            break;
        }
    }
    const returnFraction = sign * (exitPrice - signal.entryPrice) / signal.entryPrice;
    return { hit: returnFraction > 0, invalidated, returnFraction, exitPrice };
}

function weightFor(settled, hits) {
    return settled < minimumSettled ? 1 : round(0.5 + (hits + 1) / (settled + 2), 3);
}

function validateSettlementCandles(candles) {
    if (!Array.isArray(candles) || candles.length < 1 || candles.length > maximumSettlementCandles || candles.some(candle =>
        !candle || ![candle.high, candle.low, candle.close].every(value => Number.isFinite(value) && value > 0 && value <= 1e12) ||
        candle.high < candle.close || candle.close < candle.low)) {
        throw new RangeError("Expected 1–" + maximumSettlementCandles + " valid, chronological candles");
    }
    if (validateTimeline(candles) !== "explicit_utc") throw new RangeError("Settlement needs a UTC timestamp on every candle");
}

function openSignalLedger(filename) {
    let target = filename;
    if (filename !== ":memory:") {
        target = path.resolve(filename);
        if (!fs.existsSync(path.dirname(target))) throw new Error("Trading ledger directory does not exist");
        fs.closeSync(fs.openSync(target, "a", 0o600));
    }
    const db = new Database(target);
    try {
        db.pragma("busy_timeout = 5000");
        db.exec(`CREATE TABLE IF NOT EXISTS trading_signals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            as_of TEXT NOT NULL,
            recorded_at TEXT NOT NULL,
            symbol TEXT NOT NULL,
            timeframe TEXT NOT NULL,
            professor TEXT NOT NULL,
            stance TEXT NOT NULL CHECK (stance IN ('bullish', 'bearish')),
            confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
            entry_price REAL NOT NULL CHECK (entry_price > 0),
            invalidation REAL,
            horizon_bars INTEGER NOT NULL CHECK (horizon_bars BETWEEN 1 AND 100),
            status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled')),
            settled_at TEXT,
            hit INTEGER CHECK (hit IN (0, 1)),
            return_fraction REAL,
            invalidated INTEGER CHECK (invalidated IN (0, 1)),
            UNIQUE (symbol, timeframe, professor, as_of)
        );
        CREATE INDEX IF NOT EXISTS trading_signals_pending ON trading_signals (status, symbol, timeframe);`);
    } catch (error) {
        db.close();
        throw error;
    }
    const insert = db.prepare(`INSERT OR IGNORE INTO trading_signals
        (as_of, recorded_at, symbol, timeframe, professor, stance, confidence, entry_price, invalidation, horizon_bars)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const pending = db.prepare("SELECT * FROM trading_signals WHERE status = 'pending' AND symbol = ? AND timeframe = ?");
    const settle = db.prepare(`UPDATE trading_signals SET status = 'settled', settled_at = ?, hit = ?, return_fraction = ?, invalidated = ?
        WHERE id = ? AND status = 'pending'`);

    function record(analysis) {
        if (!analysis.asOf) throw new RangeError("Recording signals needs a UTC timestamp on every candle");
        const now = new Date().toISOString();
        let recorded = 0;
        db.transaction(() => {
            for (const signal of analysis.signals) {
                if (signal.stance === "neutral") continue;
                recorded += insert.run(analysis.asOf, now, analysis.symbol, analysis.timeframe, signal.id, signal.stance,
                    signal.confidence, analysis.price, signal.invalidation, signal.horizonBars).changes;
            }
        })();
        return { recorded };
    }

    function settleSignals(input) {
        const symbol = normalizeSymbol(input?.symbol);
        const timeframe = validateTimeframe(input?.timeframe ?? "1d");
        validateSettlementCandles(input?.candles);
        const times = input.candles.map(candle => Date.parse(candle.time));
        const now = new Date().toISOString();
        let settled = 0;
        let waiting = 0;
        db.transaction(() => {
            for (const row of pending.all(symbol, timeframe)) {
                const asOf = Date.parse(row.as_of);
                const outcome = evaluateSignal({ stance: row.stance, entryPrice: row.entry_price, invalidation: row.invalidation, horizonBars: row.horizon_bars },
                    input.candles.filter((_, index) => times[index] > asOf));
                if (!outcome) {
                    waiting++;
                    continue;
                }
                settle.run(now, Number(outcome.hit), outcome.returnFraction, Number(outcome.invalidated), row.id);
                settled++;
            }
        })();
        return { settled, waiting };
    }

    function scorecard() {
        const settledRows = db.prepare(`SELECT professor, COUNT(*) AS settled, SUM(hit) AS hits, AVG(return_fraction) AS average_return,
            AVG(confidence) AS average_confidence FROM trading_signals WHERE status = 'settled' GROUP BY professor`).all();
        const waiting = new Map(db.prepare("SELECT professor, COUNT(*) AS waiting FROM trading_signals WHERE status = 'pending' GROUP BY professor").all()
            .map(row => [row.professor, row.waiting]));
        const professors = new Map(settledRows.map(row => [row.professor, {
            id: row.professor, settled: row.settled, pending: waiting.get(row.professor) ?? 0, hits: row.hits,
            hitRate: round(row.hits / row.settled, 3), averageReturn: round(row.average_return, 6),
            averageConfidence: round(row.average_confidence, 3), weight: weightFor(row.settled, row.hits)
        }]));
        for (const [id, count] of waiting) {
            if (!professors.has(id)) professors.set(id, { id, settled: 0, pending: count, hits: 0, hitRate: null, averageReturn: null, averageConfidence: null, weight: 1 });
        }
        return { minimumSettled, professors: [...professors.values()].sort((a, b) => a.id.localeCompare(b.id)) };
    }

    function weights() {
        return Object.fromEntries(scorecard().professors.map(({ id, weight }) => [id, weight]));
    }

    return { record, settle: settleSignals, scorecard, weights, close: () => db.close() };
}

module.exports = { openSignalLedger, evaluateSignal, weightFor, minimumSettled };
