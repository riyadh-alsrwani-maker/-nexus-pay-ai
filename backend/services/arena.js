"use strict";

// The owner's arena: seven players, each with 1,000 imaginary USDT, trade live public prices by their own written rule.
// "Luck" buys at random and "Patient" only holds Bitcoin: a player who cannot beat both has shown no skill.
// The module reads prices and keeps a ledger; it knows no key and has no way to send an order anywhere.
const E = require("../public/academy/engine");
const { createDiary } = require("./arenaDiary");

const HOUR = 3_600_000, DAY = 24 * HOUR, START = 1000, FEE = 0.001, MAX_OPEN = 4, ASK_EVERY = 6 * HOUR, YOUNG = 45;
const last = list => list.at(-1), mean = list => list.reduce((a, b) => a + b, 0) / list.length;
// Each rule sees closed candles only and answers with a reason, or null.
const PLAYERS = [
    { id: "hunter", name: "صائد الجديد", rule: "عملات عمرها أقل من 45 يومًا، حين تكسر قمة يومها بحجم مضاعف", young: true, stop: 2.5, target: 5, hours: 72,
        see: ({ c }) => { const n = c.length - 1, day = c.slice(n - 24, n), burst = c[n].volume / mean(day.map(x => x.volume)); return c[n].close > Math.max(...day.map(x => x.high)) && burst >= 2 ? { score: burst, why: `كسرت قمة يومها، والحجم ${burst.toFixed(1)} ضعف المعتاد` } : null; } },
    { id: "wave", name: "راكب الموجة", rule: "عملات كبيرة في اتجاه صاعد واضح، دون تشبع", stop: 2.5, target: 5, hours: 120,
        see: ({ c, e20, e50, rsi, change }) => (last(e20) > last(e50) && last(c).close > last(e20) && last(e50) > e50.at(-13) && last(rsi) > 50 && last(rsi) < 68 ? { score: change, why: `اتجاه صاعد، وRSI عند ${Math.round(last(rsi))}` } : null) },
    { id: "bounce", name: "صائد الارتداد", rule: "هبوط مبالغ فيه، ثم أول شمعة صاعدة", stop: 2, target: 2, hours: 48,
        see: ({ c, rsi }) => (rsi.at(-2) < 28 && last(c).close > last(c).open ? { score: -rsi.at(-2), why: `RSI نزل إلى ${Math.round(rsi.at(-2))} ثم صعدت أول شمعة` } : null) },
    { id: "breaker", name: "المقتحم", rule: "إغلاق فوق أعلى سعر في يومين، بحجم أعلى من المعتاد", stop: 2, target: 4, hours: 96,
        see: ({ c }) => { const n = c.length - 1, two = c.slice(n - 48, n), burst = c[n].volume / mean(two.map(x => x.volume)); return c[n].close > Math.max(...two.map(x => x.high)) && burst >= 1.5 ? { score: burst, why: "أغلق فوق أعلى سعر في 48 ساعة" } : null; } },
    { id: "mind", name: "العقل", rule: "نموذج الذكاء الاصطناعي يقرأ جدول السوق كل ست ساعات ويختار، أو يمتنع", asks: true, stop: 2.5, target: 4, hours: 96 },
    { id: "patient", name: "الصبور", rule: "اشترى بيتكوين في اليوم الأول ولا يبيع", holds: "BTC-USDT" },
    { id: "luck", name: "الحظ", rule: "يختار عملة بالقرعة. من لا يهزمه فلا خبرة لديه", lucky: true, stop: 2.5, target: 4, hours: 96 }
];

function createArena(db, { market, runtime, enabled = () => false, random = Math.random, clock = Date.now, pollMs = 5 * 60_000 } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS arena_trades (id INTEGER PRIMARY KEY, player TEXT NOT NULL, symbol TEXT NOT NULL, young INTEGER NOT NULL, units REAL NOT NULL, paid REAL NOT NULL, entry REAL NOT NULL,
            stop REAL, target REAL, why TEXT NOT NULL, opened INTEGER NOT NULL, checked INTEGER NOT NULL, exit REAL, got REAL, ended TEXT, closed INTEGER);
        CREATE TABLE IF NOT EXISTS arena_equity (player TEXT NOT NULL, time INTEGER NOT NULL, equity REAL NOT NULL, PRIMARY KEY(player, time));
        CREATE TABLE IF NOT EXISTS arena_state (id INTEGER PRIMARY KEY CHECK(id=1), started INTEGER, hour INTEGER NOT NULL, task TEXT, asked INTEGER NOT NULL, note TEXT);
        CREATE TABLE IF NOT EXISTS arena_prices (symbol TEXT PRIMARY KEY, price REAL NOT NULL, time INTEGER NOT NULL);
        INSERT OR IGNORE INTO arena_state VALUES (1,NULL,0,NULL,0,NULL)`);
    const state = () => db.prepare("SELECT * FROM arena_state").get(), openOf = id => db.prepare("SELECT * FROM arena_trades WHERE player=? AND closed IS NULL ORDER BY id").all(id);
    const cashOf = id => START + db.prepare("SELECT COALESCE(SUM(COALESCE(got,0)-paid),0) AS n FROM arena_trades WHERE player=?").get(id).n;
    const priceOf = symbol => db.prepare("SELECT price FROM arena_prices WHERE symbol=?").get(symbol)?.price;
    const equityOf = id => cashOf(id) + openOf(id).reduce((sum, t) => sum + t.units * (priceOf(t.symbol) ?? t.entry) * (1 - FEE), 0);
    const slip = young => (young ? 0.003 : 0.0005); // a thin new market costs more to enter and leave
    let busy = false, failure = null;
    const diary = createDiary(db, { clock });
    const equityAt = (id, time) => db.prepare("SELECT equity FROM arena_equity WHERE player=? AND time<=? ORDER BY time DESC LIMIT 1").get(id, time)?.equity ?? START;

    function close(trade, price, ended, at) { db.prepare("UPDATE arena_trades SET exit=?,got=?,ended=?,closed=? WHERE id=?").run(price, trade.units * price * (1 - FEE), ended, at, trade.id); }
    // Hour by hour since the last look, the stop is counted first; a gap below the stop is paid in full.
    function settle(trade, candles, coin, rules, now) {
        for (const c of candles.filter(x => Date.parse(x.time) >= trade.checked)) {
            if (c.low <= trade.stop) return close(trade, Math.min(trade.stop, c.open) * (1 - slip(trade.young)), "stop", now);
            if (c.high >= trade.target) return close(trade, trade.target, "target", now);
        }
        if (now - trade.opened >= rules.hours * HOUR && coin) return close(trade, coin.bid * (1 - slip(trade.young)), "time", now);
        db.prepare("UPDATE arena_trades SET checked=? WHERE id=?").run(Math.floor(now / HOUR) * HOUR, trade.id);
    }
    function open(player, coin, atr, why, now) {
        const held = openOf(player.id), young = now - coin.listed < YOUNG * DAY;
        if (held.length >= MAX_OPEN || held.some(t => t.symbol === coin.id)) return;
        const share = player.holds ? 0.99 : young ? 0.1 : 0.2, spend = Math.min(equityOf(player.id) * share, cashOf(player.id)), entry = coin.ask * (1 + slip(young));
        if (![spend, entry, coin.bid].every(n => Number.isFinite(n) && n > 0)) return; // an incomplete quote opens nothing
        if (spend < 10 || (!player.holds && (!(atr > 0) || atr * player.stop >= entry * 0.6))) return;
        db.prepare("INSERT INTO arena_trades(player,symbol,young,units,paid,entry,stop,target,why,opened,checked) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
            .run(player.id, coin.id, Number(young), spend * (1 - FEE) / entry, spend, entry, player.holds ? null : entry - atr * player.stop, player.holds ? null : entry + atr * player.target, why, now, Math.floor(now / HOUR) * HOUR);
    }
    // The model sees numbers only and answers with ids from the table; anything else is ignored.
    function think(facts, now) {
        const owner = runtime?.activeOwnerId(), s = state(), mind = PLAYERS.find(p => p.asks);
        if (!owner || !runtime.ready()) { db.prepare("UPDATE arena_state SET task=NULL,note='النموذج غير مربوط، فالعقل ينتظر.'").run(); return []; }
        let picks = [];
        if (s.task) {
            const result = runtime.result(owner, s.task);
            if (result?.status === "completed") {
                try { const list = JSON.parse(/\{[\s\S]*\}/.exec(result.text)[0]).buy; picks = (Array.isArray(list) ? list : []).slice(0, 2).filter(x => facts.some(f => f.coin.id === x?.id) && typeof x.why === "string").map(x => ({ id: x.id, why: x.why.replace(/\s+/g, " ").slice(0, 160) })); db.prepare("UPDATE arena_state SET note=?").run(picks.length ? null : "قرأ الجدول وفضّل ألا يشتري."); }
                catch { db.prepare("UPDATE arena_state SET note='لم يُفهم جوابه الأخير، فلم يشترِ.'").run(); }
            }
            if (!result || ["completed", "failed"].includes(result.status) || now - s.asked > 2 * HOUR) db.prepare("UPDATE arena_state SET task=NULL").run();
        }
        if (!state().task && now - s.asked >= ASK_EVERY && openOf(mind.id).length < MAX_OPEN) {
            const rows = facts.map(f => [f.coin.id, (f.change * 100).toFixed(1), last(f.rsi).toFixed(0), ((last(f.c).close / last(f.e50) - 1) * 100).toFixed(1), (last(f.atr) / last(f.c).close * 100).toFixed(2), Math.round(f.coin.volume / 1e6), Math.min(999, Math.floor((now - f.coin.listed) / DAY))].join(","));
            const task = runtime.submit(owner, ["Paper contest with imaginary money. You are one of seven players judged on net result after costs, against a player who buys at random. Doing nothing is a valid move, and usually right when the evidence is mixed.",
                `Each position risks ${mind.stop} ATR to gain ${mind.target} ATR within ${mind.hours} hours. You hold: ${openOf(mind.id).map(t => t.symbol).join(", ") || "nothing"}.`,
                "Columns: id, 24h change %, hourly RSI14, distance from EMA50 %, hourly ATR %, 24h volume (million USD), days since listing.", ...rows,
                'Choose at most two ids from the table. Reply with JSON only: {"buy":[{"id":"XXX-USDT","why":"one short Arabic sentence naming the numbers you relied on"}]} or {"buy":[]}.'].join("\n"));
            if (task) db.prepare("UPDATE arena_state SET task=?,asked=?").run(task, now);
        }
        return picks;
    }
    async function round() {
        const now = clock(), hour = Math.floor(now / HOUR);
        if (busy || !enabled() || state().hour >= hour) return;
        busy = true;
        try {
            const coins = await market.fetchCoins(), byId = new Map(coins.map(c => [c.id, c])), age = c => now - c.listed;
            const big = [...coins].sort((a, b) => b.volume - a.volume), young = big.filter(c => age(c) < YOUNG * DAY && age(c) > 3 * DAY && c.volume >= 500_000).slice(0, 12), field = new Map([...big.filter(c => age(c) >= YOUNG * DAY).slice(0, 24), ...young].map(c => [c.id, c]));
            const held = db.prepare("SELECT DISTINCT symbol FROM arena_trades WHERE closed IS NULL").all().map(r => r.symbol), wanted = [...new Set([...field.keys(), ...held])], charts = new Map();
            for (let i = 0; i < wanted.length; i += 5) await Promise.all(wanted.slice(i, i + 5).map(async symbol => { try { charts.set(symbol, (await market.fetchCandles({ symbol, interval: "1h", limit: 200 })).candles); } catch { /* this coin waits for the next hour */ } }));
            const facts = [...field.values()].map(coin => { const c = charts.get(coin.id); if (!c || c.length < 72 || Date.parse(last(c).time) < (hour - 1) * HOUR) return null; const closes = c.map(x => x.close); return { coin, c, e20: E.ema(closes, 20), e50: E.ema(closes, 50), rsi: E.rsi(closes), atr: E.atr(c), change: coin.change }; }).filter(Boolean);
            if (facts.length < 5) throw new Error("Too few markets answered");
            db.transaction(() => {
                if (state().hour >= hour) return; // checked again under the write lock: a second server process may have played this hour
                if (!state().started) db.prepare("UPDATE arena_state SET started=?").run(now);
                const keep = db.prepare("INSERT INTO arena_prices VALUES (?,?,?) ON CONFLICT(symbol) DO UPDATE SET price=excluded.price,time=excluded.time");
                for (const id of new Set([...held, ...field.keys(), "BTC-USDT"])) if (byId.has(id)) keep.run(id, byId.get(id).bid, now);
                const picks = think(facts, now), fact = id => facts.find(f => f.coin.id === id);
                for (const player of PLAYERS) {
                    for (const t of openOf(player.id)) {
                        if (!byId.has(t.symbol) && now - (db.prepare("SELECT time FROM arena_prices WHERE symbol=?").get(t.symbol)?.time ?? t.opened) > 2 * DAY) close(t, 0, "gone", now); // delisted: counted as a full loss
                        else if (!player.holds && charts.has(t.symbol)) settle(t, charts.get(t.symbol), byId.get(t.symbol), player, now);
                    }
                    if (player.holds) { if (!openOf(player.id).length && byId.has(player.holds)) open(player, byId.get(player.holds), 0, "شراء واحد في البداية", now); }
                    else if (player.asks) for (const p of picks) open(player, fact(p.id).coin, last(fact(p.id).atr), p.why, now);
                    else if (player.lucky) { if (random() < 0.12) { const f = facts[Math.floor(random() * facts.length)]; open(player, f.coin, last(f.atr), "خرجت في القرعة", now); } }
                    else {
                        const found = facts.filter(f => Boolean(player.young) === age(f.coin) < YOUNG * DAY).map(f => ({ f, seen: player.see(f) })).filter(x => x.seen).sort((a, b) => b.seen.score - a.seen.score);
                        for (const { f, seen } of found.slice(0, 2)) if (!db.prepare("SELECT 1 FROM arena_trades WHERE player=? AND symbol=? AND closed>?").get(player.id, f.coin.id, now - 12 * HOUR)) open(player, f.coin, last(f.atr), seen.why, now);
                    }
                    db.prepare("INSERT OR REPLACE INTO arena_equity VALUES (?,?,?)").run(player.id, hour * HOUR, equityOf(player.id));
                }
                db.prepare("UPDATE arena_state SET hour=?").run(hour);
            }).immediate();
            failure = null;
        } catch (error) { failure = String(error.message).slice(0, 120); }
        finally { busy = false; }
    }
    function view() {
        const s = state(), days = s.started ? Math.floor((clock() - s.started) / DAY) : 0;
        const players = PLAYERS.map(p => {
            const curve = db.prepare("SELECT equity FROM arena_equity WHERE player=? ORDER BY time").all(p.id).map(r => r.equity), step = Math.max(1, Math.ceil(curve.length / 60)), done = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(got>paid),0) AS won FROM arena_trades WHERE player=? AND closed IS NOT NULL").get(p.id);
            let peak = START, drop = 0; for (const e of curve) { peak = Math.max(peak, e); drop = Math.max(drop, 1 - e / peak); }
            return { id: p.id, name: p.name, rule: p.rule, control: Boolean(p.holds || p.lucky), equity: equityOf(p.id), curve: [START, ...curve.filter((_, i) => (curve.length - 1 - i) % step === 0)], drop, closed: done.n, won: done.won, note: p.asks ? s.note : null,
                open: openOf(p.id).map(t => ({ symbol: t.symbol, young: Boolean(t.young), why: t.why, gain: (priceOf(t.symbol) ?? t.entry) / t.entry - 1 })) };
        }).sort((a, b) => b.equity - a.equity);
        const luck = players.find(p => p.id === "luck").equity, patient = players.find(p => p.id === "patient").equity;
        for (const p of players) p.judged = p.control ? null : days < 60 || p.closed < 50 ? "early" : p.equity > Math.max(luck, patient, START) ? "ahead" : "behind";
        return { enabled: enabled(), started: s.started, days, start: START, lastHour: s.hour * HOUR || null, failure, players, diary: diary.view(players, equityAt),
            trades: db.prepare("SELECT player,symbol,young,why,ended,got/paid-1 AS gain,closed FROM arena_trades WHERE closed IS NOT NULL ORDER BY closed DESC, id DESC LIMIT 15").all().map(t => ({ ...t, young: Boolean(t.young) })) };
    }
    const timer = setInterval(round, pollMs); timer.unref(); const first = setTimeout(round, 20_000); first.unref();
    return { round, view, diary, close: () => { clearInterval(timer); clearTimeout(first); } };
}
module.exports = { createArena, PLAYERS };
