"use strict";

// The owner's own trades, typed in after they were made by hand elsewhere. A diary: no key, no account, no order.
const START = 20, FLOOR = 0.7;
class DiaryError extends Error { constructor(status, message) { super(message); this.status = status; } }
const money = value => { const n = typeof value === "number" ? value : NaN; return Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n * 100) / 100 : null; };

function createDiary(db, { clock = Date.now } = {}) {
    db.exec("CREATE TABLE IF NOT EXISTS arena_diary (id INTEGER PRIMARY KEY, coin TEXT NOT NULL, spent REAL NOT NULL, got REAL, opened INTEGER NOT NULL, closed INTEGER)");
    const rows = () => db.prepare("SELECT * FROM arena_diary ORDER BY id DESC").all();
    const cash = () => START + rows().reduce((sum, r) => sum + (r.got ?? 0) - r.spent, 0);
    function buy({ coin, spent } = {}) {
        const name = typeof coin === "string" ? coin.trim().toUpperCase() : "", paid = money(spent);
        if (!/^[\p{L}\p{N}$._-]{1,20}$/u.test(name) || !paid) throw new DiaryError(400, "اكتب اسم العملة والمبلغ الذي دفعته مع الرسوم.");
        if (paid > cash() + 0.005) throw new DiaryError(400, `الباقي نقدًا ${cash().toFixed(2)} دولار فقط.`);
        db.prepare("INSERT INTO arena_diary(coin,spent,opened) VALUES (?,?,?)").run(name, paid, clock());
    }
    function sell(id, { got } = {}) {
        const back = money(got);
        if (back === null) throw new DiaryError(400, "اكتب المبلغ الذي وصلك بعد الرسوم. اكتب 0 إن ضاعت كلها.");
        if (!db.prepare("UPDATE arena_diary SET got=?,closed=? WHERE id=? AND closed IS NULL").run(back, clock(), Number(id)).changes) throw new DiaryError(404, "الصفقة غير موجودة أو أُغلقت من قبل.");
    }
    function remove(id) {
        const gone = db.prepare("SELECT * FROM arena_diary WHERE id=?").get(Number(id)); if (!gone) throw new DiaryError(404, "الصفقة غير موجودة.");
        if (cash() - (gone.got ?? 0) + gone.spent < -0.005) throw new DiaryError(409, "لا يمكن حذفها، لأن صفقات بعدها بُنيت على مالها.");
        db.prepare("DELETE FROM arena_diary WHERE id=?").run(gone.id);
    }
    // Open trades count at what was paid for them: the diary does not guess a price it was not given.
    function view(players, equityAt) {
        const list = rows(), total = cash() + list.filter(r => r.closed === null).reduce((s, r) => s + r.spent, 0), began = list.at(-1)?.opened ?? null;
        return { start: START, floor: START * FLOOR, cash: cash(), total, stop: total <= START * FLOOR + 0.005, began, day: began ? Math.floor((clock() - began) / 86_400_000) + 1 : 0, trades: list.slice(0, 40),
            rivals: began ? players.map(p => ({ id: p.id, name: p.name, total: START * p.equity / equityAt(p.id, began) })).sort((a, b) => b.total - a.total) : [] };
    }
    return { buy, sell, remove, view };
}
module.exports = { createDiary, DiaryError };
