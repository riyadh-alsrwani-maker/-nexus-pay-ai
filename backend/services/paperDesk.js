"use strict";

// The subscriber's screen: a paper account that follows the command room from the day the subscriber joined, an optional broker account
// number kept for a later official link, and an optional public Solana address that is only read.
const { AcademyError } = require("./academy");
const { encryptSecret } = require("../security/mfa");
const { validSolana } = require("./solanaReader");

// NEXUS_SUPPORTED_BROKERS="id:Name,id2:Name 2". Empty until the owner has an agreement with a broker.
function supportedBrokers(env = process.env) {
    return (env.NEXUS_SUPPORTED_BROKERS ?? "").split(",").map(part => /^\s*([a-z0-9-]{2,30}):([^:<>]{2,60})\s*$/.exec(part)).filter(Boolean).map(([, id, name]) => ({ id, name: name.trim() }));
}
function createPaperDesk(db, { room, solana, brokers = supportedBrokers(), licensed = () => false, seal = encryptSecret, clock = Date.now } = {}) {
    db.exec("CREATE TABLE IF NOT EXISTS paper_setups (code_id INTEGER PRIMARY KEY, joined INTEGER, base TEXT, broker_id TEXT, account TEXT, account_hint TEXT, wallet TEXT, updated INTEGER NOT NULL)");
    const row = student => db.prepare("SELECT * FROM paper_setups WHERE code_id=?").get(student.id);
    const need = student => { if (!student) throw new AcademyError(402, "لوحة التداول الورقي ضمن الاشتراك."); };
    function save(student, { mode, brokerId, accountId, walletAddress } = {}) {
        need(student); const now = clock();
        const put = (fields, values) => db.prepare(`INSERT INTO paper_setups(code_id,updated,${fields.join()}) VALUES (?,?,${fields.map(() => "?").join()}) ON CONFLICT(code_id) DO UPDATE SET updated=excluded.updated,${fields.map(f => f + "=" + (["joined", "base"].includes(f) ? `COALESCE(${f},excluded.${f})` : "excluded." + f)).join()}`).run(student.id, now, ...values);
        if (mode === "paper") {
            // What the room is worth now, and what each open position has already made, belong to the time before this subscriber.
            const v = room.view(); put(["joined", "base"], [now, JSON.stringify({ equity: v.account.equity, pnl: Object.fromEntries(v.open.map(t => [t.id, t.pnl])) })]);
        }
        else if (mode === "broker") {
            const account = typeof accountId === "string" ? accountId.trim() : "";
            if (!brokers.some(b => b.id === brokerId)) throw new AcademyError(400, "اختر وسيطًا من القائمة المدعومة.");
            if (!/^[A-Za-z0-9-]{3,64}$/.test(account)) throw new AcademyError(400, "اكتب رقم الحساب بالحروف الإنجليزية والأرقام فقط.");
            let sealed; try { sealed = seal(account); } catch { throw new AcademyError(503, "حفظ حساب الوسيط غير متاح الآن."); }
            put(["broker_id", "account", "account_hint"], [brokerId, sealed, account.slice(-Math.min(4, Math.floor(account.length / 2)))]);
        } else if (mode === "solana") {
            const wallet = typeof walletAddress === "string" ? walletAddress.trim() : "";
            if (!validSolana(wallet)) throw new AcademyError(400, "عنوان Solana غير صحيح. الصق العنوان العام كاملًا.");
            put(["wallet"], [wallet]);
        } else throw new AcademyError(400, "اختر طريقة البدء.");
    }
    function remove(student, part) {
        need(student); const fields = { broker: "broker_id=NULL,account=NULL,account_hint=NULL", solana: "wallet=NULL" }[part];
        if (!fields) throw new AcademyError(404, "إجراء غير معروف.");
        db.prepare(`UPDATE paper_setups SET ${fields},updated=? WHERE code_id=?`).run(clock(), student.id);
    }
    // The room's result since joining, applied to a fresh paper balance: the subscriber never inherits earlier gains or losses.
    function board({ joined, base: saved }) {
        if (!licensed()) return { state: "unlicensed" };
        const v = room.view(), base = JSON.parse(saved), scale = v.rules.start / base.equity, own = t => ({ ...t, pnl: (t.pnl - (base.pnl[t.id] ?? 0)) * scale, fees: t.fees * scale, before: t.id in base.pnl }), closed = room.closedSince(joined).map(own), won = closed.filter(t => t.pnl > 0).length;
        return { state: "ready", now: v.now, names: v.names, feed: v.feed, joined, rules: v.rules, account: { start: v.rules.start, equity: v.account.equity * scale, realized: closed.reduce((s, t) => s + t.pnl, 0), closed: closed.length, winRate: closed.length ? won / closed.length : null },
            curve: [{ time: joined, equity: v.rules.start }, ...v.curve.filter(p => p.time > joined).map(p => ({ time: p.time, equity: p.equity * scale }))],
            decisions: v.decisions.filter(c => c.proposal && c.finished >= joined).slice(0, 8), open: v.open.map(t => ({ ...own(t), paid: t.paid * scale })), closed: closed.slice(0, 20) };
    }
    async function view(student) {
        need(student); const saved = row(student), broker = saved?.broker_id && brokers.find(b => b.id === saved.broker_id);
        return { brokers, joined: saved?.joined ?? null, board: saved?.joined ? board(saved) : null,
            broker: saved?.broker_id ? { name: broker?.name ?? saved.broker_id, hint: saved.account_hint, status: "awaiting_authorization" } : null,
            wallet: saved?.wallet ? { address: saved.wallet, ...(await solana.read(saved.wallet)) } : null };
    }
    return { save, remove, view };
}
module.exports = { createPaperDesk, supportedBrokers };
