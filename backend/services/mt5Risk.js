"use strict";

const { createHash, randomBytes } = require("node:crypto");

function reject(code) {
    throw Object.assign(new Error(code), { code });
}

// First authenticated sample of each UTC day, not broker midnight or realized P&L.
// The caller checks heartbeat freshness against the server clock before recording.
function createMt5Risk(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS mt5_risk (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        salt TEXT NOT NULL, identity TEXT NOT NULL,
        sent_at INTEGER NOT NULL, day TEXT NOT NULL,
        opening_equity REAL NOT NULL, halted INTEGER NOT NULL CHECK (halted IN (0,1))
    ) STRICT`);
    const read = db.prepare("SELECT * FROM mt5_risk WHERE id = 1");
    const save = db.prepare(`INSERT INTO mt5_risk
        (id, salt, identity, sent_at, day, opening_equity, halted) VALUES (1, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET sent_at=excluded.sent_at, day=excluded.day,
            opening_equity=excluded.opening_equity, halted=excluded.halted`);

    return db.transaction(({ server, accountId, accountMode, equity, sentAt, terminalConnected = true } = {}) => {
        if (typeof server !== "string" || !/^[A-Za-z0-9][A-Za-z0-9 ._#-]{0,95}$/i.test(server) ||
            typeof accountId !== "string" || !/^[1-9]\d{0,18}$/.test(accountId) ||
            !["real", "demo", "contest"].includes(accountMode) ||
            !Number.isSafeInteger(sentAt) || sentAt <= 0 || sentAt > 253402300799 ||
            !Number.isFinite(equity)) reject("MT5_INVALID");

        const previous = read.get();
        const salt = previous?.salt ?? randomBytes(16).toString("hex");
        const identity = createHash("sha256").update(salt)
            .update(JSON.stringify([server, accountId, accountMode])).digest("hex");
        if (previous && previous.identity !== identity) reject("MT5_ACCOUNT_MISMATCH");
        if (previous && sentAt <= previous.sent_at) reject("MT5_REPLAY");

        if (!terminalConnected) {
            if (!previous) reject("MT5_INVALID");
            db.prepare("UPDATE mt5_risk SET sent_at=? WHERE id=1").run(sentAt);
            return { halted: true, day: previous.day };
        }
        const day = new Date(sentAt * 1000).toISOString().slice(0, 10);
        const sameDay = previous?.day === day;
        // An account that has held nothing today has lost nothing; its first deposit sets the baseline.
        const opening = sameDay && previous.opening_equity !== 0 ? previous.opening_equity : equity;
        const empty = opening === 0 && equity === 0;
        const lossPct = empty ? 0 : opening > 0 ? Math.max(0, (opening - equity) / opening * 100) : 100;
        if (!Number.isFinite(lossPct)) reject("MT5_INVALID");
        const halted = (sameDay && previous.halted === 1) ||
            (!empty && (opening <= 0 || equity <= opening * (0.98 + Number.EPSILON)));
        save.run(salt, identity, sentAt, day, opening, Number(halted));
        return { halted, lossPct, day };
    }).immediate;
}

module.exports = { createMt5Risk };
