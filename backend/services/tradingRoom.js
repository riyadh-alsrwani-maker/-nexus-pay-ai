"use strict";

// The 24-hour paper room on real candles: every closed hour is stored, so the record survives restarts and starts from the
// moment the room opened, never from hand-picked history. It reads public prices only and has no way to place an order.
const E = require("../public/academy/engine");
const D = require("../public/academy/desk");

const SYMBOLS = Object.freeze({ PAXGUSDT: "الذهب (رمز PAXG)", BTCUSDT: "بيتكوين", ETHUSDT: "إيثيريوم" });
const HOUR = 3_600_000;
const SEASON = 60 * 24; // candles; then a new account starts and the old season stays in the table

function createTradingRoom(db, { fetchCandles, enabled = () => false, clock = Date.now, pollMs = 5 * 60_000 } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS academy_room_candles (symbol TEXT NOT NULL, time TEXT NOT NULL, open REAL NOT NULL, high REAL NOT NULL,
            low REAL NOT NULL, close REAL NOT NULL, volume REAL NOT NULL, PRIMARY KEY(symbol, time));
        CREATE TABLE IF NOT EXISTS academy_room_seasons (id INTEGER PRIMARY KEY, opened TEXT NOT NULL);`);
    const ids = Object.keys(SYMBOLS);
    const insert = db.prepare("INSERT OR IGNORE INTO academy_room_candles VALUES (?,?,?,?,?,?,?)");
    const latest = db.prepare("SELECT MAX(time) AS time FROM academy_room_candles WHERE symbol=?");
    const season = () => db.prepare("SELECT opened FROM academy_room_seasons ORDER BY id DESC LIMIT 1").get()?.opened;
    let snapshot = null, busy = false, failure = null;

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
    async function refresh() {
        if (busy || !enabled()) return;
        busy = true;
        try {
            const hour = Math.floor(clock() / HOUR) * HOUR - HOUR; // open time of the last closed hour
            if (ids.some(id => !(Date.parse(latest.get(id).time) >= hour))) {
                const data = await Promise.all(ids.map(symbol => fetchCandles({ symbol, interval: "1h", limit: 999 })));
                db.transaction(() => data.forEach((d, i) => { for (const c of d.candles) insert.run(ids[i], c.time, c.open, c.high, c.low, c.close, c.volume); })).immediate();
            }
            const opened = season(), newest = ids.map(id => latest.get(id).time).sort()[0];
            if (newest && (!opened || Date.parse(newest) - Date.parse(opened) > SEASON * HOUR)) db.prepare("INSERT INTO academy_room_seasons(opened) VALUES (?)").run(newest);
            snapshot = build();
            failure = null;
        } catch { failure = new Date(clock()).toISOString(); }
        finally { busy = false; }
    }
    const timer = enabled() ? setInterval(refresh, pollMs) : null;
    timer?.unref();
    if (enabled()) setImmediate(refresh);
    return {
        refresh, SYMBOLS,
        view: () => (snapshot ? { ...snapshot, bars: 1, lastError: failure } : null),
        // The same replay the page does, for the owner's summary and the tests.
        summary() {
            if (!snapshot) return null;
            const desk = D.createDesk({ markets: snapshot.markets, start: snapshot.start, bars: 1 });
            while (desk.runCycle());
            return { opened: snapshot.opened, ...desk.view(), log: desk.log.slice(0, 5) };
        },
        close: () => clearInterval(timer)
    };
}
module.exports = { createTradingRoom, SYMBOLS };
