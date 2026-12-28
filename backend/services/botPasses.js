"use strict";

// Timed passes for the gold bot, sold as codes. The clock starts when the customer activates the code and the pass
// ends by itself: whether it is running is worked out from the time on every request, so nothing has to switch it off.
// Demo accounts only. Running a bot on other people's real accounts for a fee needs a licence from the Saudi Capital
// Market Authority, so the servers below are the brokers' demo servers and no setting adds a real one.
const { createHmac, randomBytes } = require("node:crypto");
const { newCode, normalizeCode, digest } = require("./accessCode");
const { openPassDesk, LIMITS, SYMBOL } = require("./botPassDesk");

const HOUR = 3_600_000;
const PASS_PLANS = Object.freeze([
    Object.freeze({ id: "day", hours: 24, price: 100 }),
    Object.freeze({ id: "week", hours: 7 * 24, price: 500 })
]);
const SERVERS = Object.freeze(["Tickmill-Demo", "GTCGlobalTrade-Demo"]);
const CAPACITY = 20;             // passes running at the same time
const RESULTS_MS = 7 * 24 * HOUR; // the terminal reports trades closed in the last seven days
const LISTED = 100;             // ended and revoked passes in the owner's list; the others are always there

class PassError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

// desk: the main bot (createDemoDesk). ledgerPath: (key) => the file that holds one pass's orders.
function createBotPasses(db, { secret, desk, env = process.env, clock = Date.now, ledgerPath = key => db.name + ".mt5-pass-" + key + ".sqlite" }) {
    if (!desk.limits.has(SYMBOL)) throw new RangeError("Bot passes need the gold spread and drift limits");
    db.exec(`CREATE TABLE IF NOT EXISTS bot_passes (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL,
        salt TEXT NOT NULL, plan TEXT NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL, started_at INTEGER, expires_at INTEGER,
        login TEXT, server TEXT, connected_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0) STRICT`);
    const byId = db.prepare("SELECT * FROM bot_passes WHERE id=?");
    // The pass that runs on an account, or else the last one that did.
    const latestOf = db.prepare("SELECT * FROM bot_passes WHERE login=? AND server=? ORDER BY (revoked=0 AND expires_at>?) DESC, started_at DESC, id DESC LIMIT 1");
    const markConnected = db.prepare("UPDATE bot_passes SET connected_at=? WHERE id=? AND connected_at IS NULL");
    const running = db.prepare("SELECT * FROM bot_passes WHERE revoked=0 AND expires_at>?");
    const open = new Map(); // pass id -> its desk, opened when its terminal first calls

    const stateOf = row => row.revoked ? "revoked" : row.expires_at === null ? "unused" : row.expires_at > clock() ? "active" : "expired";
    const isActive = row => row !== undefined && stateOf(row) === "active";
    // Worked out from the server's key, so a copy of the database opens no terminal.
    const terminalKey = row => createHmac("sha256", secret).update("miracle-bot-pass\n" + row.salt).digest("hex");

    function shut(id) {
        open.get(id)?.close();
        open.delete(id);
    }
    function deskOf(row) {
        const known = open.get(row.id);
        if (known) return known;
        const { id } = row, made = openPassDesk({
            account: { mode: "demo", login: row.login, server: row.server }, secret: terminalKey(row), ledger: ledgerPath(String(row.id)), env, clock, limits: desk.limits,
            running: () => desk.allowed(SYMBOL) && isActive(byId.get(id)), ended: () => !isActive(byId.get(id)),
            onReport: () => markConnected.run(clock(), id)
        });
        open.set(id, made);
        return made;
    }
    const stopFollowing = desk.onEnter(entry => {
        for (const [id, item] of open) try { item.follow(entry); } catch (error) { console.error("Bot pass", id, "could not follow:", error.message); }
    });

    function rowOf(code) {
        const text = normalizeCode(code), row = text && db.prepare("SELECT * FROM bot_passes WHERE hash=?").get(digest(text));
        if (!row) throw new PassError(401, "الرمز غير صحيح. راجعه كما وصلك.");
        return row;
    }
    function view(row) {
        const state = stateOf(row), base = { state, plan: row.plan, now: new Date(clock()).toISOString() };
        if (state === "unused" || row.expires_at === null) return base;
        const wasOpen = open.has(row.id), item = deskOf(row), shown = { ...base, expiresAt: new Date(row.expires_at).toISOString(), login: row.login, server: row.server, ...item.trades() };
        if (state === "active") return { ...shown, secret: terminalKey(row), terminal: item.feed.view(SYMBOL).status, source: desk.deciding(SYMBOL), stuck: item.stuck() };
        if (!wasOpen) shut(row.id); // opened only to read its trades
        return shown;
    }

    function issue(ownerId, { plan, count, note = "" } = {}) {
        if (!PASS_PLANS.some(item => item.id === plan) || !Number.isInteger(count) || count < 1 || count > 100 || typeof note !== "string" || note.length > 120) {
            throw new PassError(400, "اختر يومًا أو أسبوعًا، وعددًا من 1 إلى 100.");
        }
        const insert = db.prepare("INSERT INTO bot_passes(owner_id,hash,hint,salt,plan,note,created_at) VALUES (?,?,?,?,?,?,?)");
        return db.transaction(() => Array.from({ length: count }, () => {
            const code = newCode("BOT");
            insert.run(ownerId, digest(code), code.slice(-5), randomBytes(16).toString("hex"), plan, note.trim(), clock());
            return code;
        })).immediate();
    }

    function requireFreeAccount(id, { login, server }) {
        const same = item => item.login === login && item.server === server;
        if (desk.desks.some(item => same(item.account))) throw new PassError(409, "هذا الحساب غير متاح للاشتراك. استخدم حسابًا تجريبيًا آخر.");
        if (running.all(clock()).some(row => row.id !== id && same(row))) throw new PassError(409, "على هذا الحساب اشتراك يعمل الآن. فعّل الرمز الجديد بعد انتهائه.");
    }
    // Closes the desks this activation replaces, and those whose last results are no longer awaited.
    function sweep({ login, server }) {
        for (const [id, item] of open) {
            const other = byId.get(id), replaced = item.account.login === login && item.account.server === server && !isActive(other);
            if (replaced || other.expires_at + RESULTS_MS <= clock()) shut(id);
        }
    }
    function begin(row, account) {
        if (!desk.deciding(SYMBOL)) throw new PassError(503, "البوت الرئيسي متوقف الآن. لم تبدأ مدتك، فجرّب لاحقًا.");
        if (running.all(clock()).length >= CAPACITY) throw new PassError(503, "كل الأماكن مشغولة الآن. لم تبدأ مدتك، فجرّب لاحقًا.");
        const { hours } = PASS_PLANS.find(plan => plan.id === row.plan);
        db.prepare("UPDATE bot_passes SET started_at=?,expires_at=?,login=?,server=? WHERE id=?").run(clock(), clock() + hours * HOUR, account.login, account.server, row.id);
        sweep(account);
    }
    // A mistyped account can be corrected until its terminal has connected. The time goes on.
    function move(row, account) {
        if (row.login === account.login && row.server === account.server) return;
        if (row.connected_at !== null) throw new PassError(409, "هذا الرمز مرتبط بحساب آخر. كل رمز لحساب واحد.");
        db.prepare("UPDATE bot_passes SET login=?,server=? WHERE id=?").run(account.login, account.server, row.id);
        shut(row.id);
        sweep(account);
    }
    function activate({ code, login, server, accepted } = {}) {
        const { id } = rowOf(code);
        if (typeof login !== "string" || !/^[1-9][0-9]{0,18}$/.test(login)) throw new PassError(400, "اكتب رقم حساب MT5 التجريبي بالأرقام فقط.");
        if (!SERVERS.includes(server)) throw new PassError(400, "اختر خادمًا تجريبيًا من القائمة. الحساب الحقيقي غير متاح.");
        if (accepted !== true) throw new PassError(400, "اقرأ تنبيه المخاطرة ووافق عليه أولًا.");
        db.transaction(() => {
            const row = byId.get(id), state = stateOf(row), account = { login, server };
            if (state === "revoked") throw new PassError(403, "أُلغي هذا الرمز. تواصل مع المتجر.");
            if (state === "expired") throw new PassError(410, "انتهت مدة هذا الرمز.");
            requireFreeAccount(id, account);
            if (state === "unused") begin(row, account); else move(row, account);
        }).immediate();
        return view(byId.get(id));
    }

    // The entry for a terminal's first line, ["demo", login, server]. The caller still checks its signature.
    function find(line) {
        let named;
        try { named = JSON.parse(line); } catch { return null; }
        if (!Array.isArray(named) || named[0] !== "demo" || typeof named[1] !== "string" || typeof named[2] !== "string") return null;
        const row = latestOf.get(named[1], named[2], clock());
        if (!row) return null;
        if (row.expires_at + RESULTS_MS > clock()) return deskOf(row);
        shut(row.id);
        return null;
    }

    function ownerView(ownerId) {
        const rows = db.prepare("SELECT * FROM bot_passes WHERE owner_id=? ORDER BY id DESC").all(ownerId), counts = { unused: 0, active: 0, expired: 0, revoked: 0 };
        for (const row of rows) counts[stateOf(row)]++;
        const listed = state => rows.filter(row => stateOf(row) === state), over = rows.filter(row => ["expired", "revoked"].includes(stateOf(row)));
        return { plans: PASS_PLANS, capacity: CAPACITY, now: new Date(clock()).toISOString(), source: desk.deciding(SYMBOL), counts,
            passes: [...listed("active"), ...listed("unused"), ...over.slice(0, LISTED)].map(row => ({ id: row.id, hint: row.hint, plan: row.plan, note: row.note, state: stateOf(row),
                expiresAt: row.expires_at && new Date(row.expires_at).toISOString(), login: row.login, connected: row.connected_at !== null, stuck: isActive(row) && deskOf(row).stuck() })) };
    }

    // The owner declares that an order MT5 never confirmed was not filled, so the pass can receive new ones.
    function settle(ownerId, id) {
        const row = byId.get(Number(id) || 0);
        return row?.owner_id === ownerId && isActive(row) && deskOf(row).settle();
    }

    return {
        issue, activate, find, ownerView, settle,
        status: code => view(rowOf(code)),
        revoke: (ownerId, id) => db.prepare("UPDATE bot_passes SET revoked=1 WHERE id=? AND owner_id=? AND revoked=0").run(Number(id) || 0, ownerId).changes === 1,
        overview: () => ({ plans: PASS_PLANS, servers: SERVERS, limits: LIMITS, source: desk.deciding(SYMBOL), full: running.all(clock()).length >= CAPACITY }),
        close() { stopFollowing(); for (const id of [...open.keys()]) shut(id); }
    };
}

module.exports = { createBotPasses, PassError, PASS_PLANS, CAPACITY };
