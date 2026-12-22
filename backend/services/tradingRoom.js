"use strict";

// The 24-hour paper room on real candles: every closed hour is stored, so the record survives restarts and starts from the
// moment the room opened, never from hand-picked history. It reads public prices only and has no way to place an order.
const E = require("../public/academy/engine");
const D = require("../public/academy/desk");

const SYMBOLS = Object.freeze({ "BTC-USDT": "بيتكوين", "ETH-USDT": "إيثيريوم", "SOL-USDT": "سولانا", "XRP-USDT": "ريبل", "DOGE-USDT": "دوجكوين", "LTC-USDT": "لايتكوين" });
const HOUR = 3_600_000;
const SEASON = 60 * 24; // candles; then a new account starts and the old season stays in the table

function createTradingRoom(db, { fetchCandles, enabled = () => false, onHour, clock = Date.now, pollMs = 5 * 60_000 } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS academy_room_candles (symbol TEXT NOT NULL, time TEXT NOT NULL, open REAL NOT NULL, high REAL NOT NULL,
            low REAL NOT NULL, close REAL NOT NULL, volume REAL NOT NULL, PRIMARY KEY(symbol, time));
        CREATE TABLE IF NOT EXISTS academy_room_seasons (id INTEGER PRIMARY KEY, opened TEXT NOT NULL);`);
    const ids = Object.keys(SYMBOLS);
    const insert = db.prepare("INSERT OR IGNORE INTO academy_room_candles VALUES (?,?,?,?,?,?,?)");
    const latest = db.prepare("SELECT MAX(time) AS time FROM academy_room_candles WHERE symbol=?");
    const season = () => db.prepare("SELECT opened FROM academy_room_seasons ORDER BY id DESC LIMIT 1").get()?.opened;
    let snapshot = null, result = null, busy = false, failure = null, forming = {}, fresh = false;

    // Only hours every market has, oldest first: the warm-up window, then the season.
    function build() {
        const opened = season();
        if (!opened) return null;
        const from = new Date(Date.parse(opened) - (D.WINDOW + 48) * HOUR).toISOString();
        const rows = ids.map(id => db.prepare("SELECT time,open,high,low,close,volume FROM academy_room_candles WHERE symbol=? AND time>=? ORDER BY time").all(id, from));
        const shared = rows.slice(1).map(list => new Set(list.map(c => c.time)));
        const times = new Set(rows[0].map(c => c.time).filter(t => shared.every(set => set.has(t))));
        const lists = rows.map(list => list.filter(c => times.has(c.time)));
        const start = lists[0].findIndex(c => c.time > opened);
        const at = start < 0 ? lists[0].length : start;
        if (at < D.WINDOW) return null;
        return { opened, start: D.WINDOW, markets: ids.map((id, i) => ({ id, name: SYMBOLS[id], candles: lists[i].slice(at - D.WINDOW) })) };
    }
    // One replay of the season gives the record and, when the candle now forming is known, what the team holds at this moment.
    // Only that candle's open is used, so a decision can be acted on at once instead of an hour late, never where it has moved since.
    // A season is up to 1,440 passes, so the replay gives way to other requests as it goes.
    async function replay({ opened, markets, start }) {
        const end = markets[0].candles.at(-1).time, live = ids.every(id => forming[id] && Date.parse(forming[id].time) - Date.parse(end) === HOUR);
        const desk = D.createDesk({ markets: live ? markets.map(m => { const { time, open } = forming[m.id]; return { ...m, candles: [...m.candles, { time, open, high: open, low: open, close: open, volume: 0 }] }; }) : markets, start, bars: 1 });
        for (let i = start; i < markets[0].candles.length; i++) { desk.runCycle(); if (i % 15 === 0) await new Promise(setImmediate); }
        result = { end, opened, ...desk.view(), audit: desk.audit(), log: desk.log.slice(0, 5) };
        if (!live) return null;
        desk.runCycle();
        const now = forming[ids[0]].time, total = desk.view().equity;
        return { now, proof: desk.proof(), open: desk.open.map(p => { const time = p.market.candles[p.opened].time; return { key: p.market.id + "@" + time, symbol: p.market.id, time, isNew: time === now, share: p.units * p.entry / total, entry: p.entry, stop: p.stop, target: p.target }; }) };
    }
    async function refresh() {
        if (busy || !enabled()) return;
        busy = true;
        try {
            const hour = Math.floor(clock() / HOUR) * HOUR - HOUR; // open time of the last closed hour
            if (ids.some(id => !(Date.parse(latest.get(id).time) >= hour))) {
                const data = await Promise.all(ids.map(symbol => fetchCandles({ symbol, interval: "1h", limit: 600 })));
                forming = Object.fromEntries(data.map((d, i) => [ids[i], d.forming ?? null])); fresh = true;
                db.transaction(() => data.forEach((d, i) => { for (const c of d.candles) insert.run(ids[i], c.time, c.open, c.high, c.low, c.close, c.volume); })).immediate();
            }
            const opened = season(), newest = ids.map(id => latest.get(id).time).sort()[0];
            if (newest && (!opened || Date.parse(newest) - Date.parse(opened) > SEASON * HOUR)) db.prepare("INSERT INTO academy_room_seasons(opened) VALUES (?)").run(newest);
            const next = build(), end = next?.markets[0].candles.at(-1).time;
            const decision = next && (fresh || end !== result?.end || next.opened !== result.opened) ? await replay(next) : null;
            snapshot = next;
            failure = null;
            if (fresh && snapshot && onHour) { fresh = false; await onHour(decision); }
        } catch { failure = new Date(clock()).toISOString(); }
        finally { busy = false; }
    }
    const timer = enabled() ? setInterval(refresh, pollMs) : null;
    timer?.unref();
    if (enabled()) setImmediate(refresh);
    return {
        refresh, SYMBOLS,
        view: () => (snapshot ? { ...snapshot, bars: 1, lastError: failure } : null),
        // The same replay the page does, for the owner's summary, the auditor and the tests.
        summary: () => (snapshot ? result : null),
        close: () => clearInterval(timer)
    };
}
module.exports = { createTradingRoom, SYMBOLS };
