"use strict";

// The command room, one line of work: public OKX prices -> the chief executive's structured proposal -> the server's risk gate -> a paper
// ledger. Every step is stored, so a restart or a feed outage resumes where it stopped. It knows no key and has no way to send an order.
const E = require("../public/academy/engine");
const coins = require("./tradingRoom").SYMBOLS;
// Gold reaches this market only as a token: its issuer says metal stands behind it, but the holder owns a token, not a bar.
const METALS = Object.freeze({ "XAUT-USDT": "ذهب مرمّز XAUT", "PAXG-USDT": "ذهب مرمّز PAXG" });
const SYMBOLS = Object.freeze({ ...coins, ...METALS });

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const RULES = Object.freeze({ start: 10_000, fee: 0.001, slip: 0.0005, risk: 0.01, share: 0.2, exposure: 0.6, cashBuffer: 0.1, maxOpen: 3, minOrder: 10, stale: 2 * MINUTE,
    proposalAge: 30 * MINUTE, moved: 0.01, minVolume: 5_000_000, maxSpread: 0.0015, minStopAtr: 1, maxStopAtr: 4, minReward: 1.5, dayLoss: 0.03, hours: 72, judgeAfter: 50 });
// The trading skills already kept in agents/playbooks, each with the cell that applies it. `ask` is the short form the chief executive receives;
// skills without it are applied by code. The whole request must stay under the agents' 4,000 characters.
const SKILLS = Object.freeze([
    { id: "trader-screener-rules", cell: "liquidity", name: "المصفّي", use: "يقيس كل أصل بقواعد مكتوبة مسبقًا", ask: "Screener: judge every row by the same rules; never loosen one for a favourite." },
    { id: "day-candle-reader", cell: "analysis", name: "قارئ الشموع", use: "يسمّي شكل آخر شمعة مكتملة بتعريف مكتوب. الاسم وصف، وليس سببًا للشراء", ask: "Candle reader and chart scanner: the last column names what closed candles match. No pattern beat chance in our study, so a name alone is never a reason to buy." },
    { id: "day-chart-scanner", cell: "analysis", name: "ماسح الشارت", use: "يبحث عن خمسة أشكال بقواعد ثابتة، مثل كسر أعلى 20 إغلاقًا" },
    { id: "day-time-machine", cell: "strategy", name: "آلة الزمن", use: "تعيد شموع الأصل السابقة 10,000 مرة لترى: الهدف أولًا أم الوقف" },
    { id: "day-entry-timer", cell: "analysis", name: "مؤقّت الدخول", use: "شموع مكتملة فقط، وفتيل فوق المستوى لا يكفي", ask: "Entry timer: only completed candles count; chasing a move that already ran is a different trade." },
    { id: "day-exit-planner", cell: "strategy", name: "مخطّط الخروج", use: "الوقف حيث تفشل الفكرة، ويُكتب قبل الدخول", ask: "Exit planner: put the stop where the idea has failed, in ATR, before the entry; the target is a multiple of that risk." },
    { id: "trader-budget-sizing", cell: "risk", name: "مدير الميزانية", use: "يحدد الحجم والنقد الباقي، ويعدّ الذهب تعرّضًا واحدًا", ask: "Budget: XAUT and PAXG are one gold exposure; the server sets the size." },
    { id: "trader-risk-gate", cell: "risk", name: "مدير المخاطر", use: "رفضه نهائي، ولا يغيّر حدًا بنفسه" },
    { id: "day-risk-limits", cell: "risk", name: "حدود اليوم", use: "وقف إلزامي، وحد لخسارة اليوم" },
    { id: "trader-broker-approval", cell: "ledger", name: "منفّذ الأوامر", use: "يسجّل ورقيًا فقط بعد اجتياز الفحوص" },
    { id: "00-honest-auditor", cell: "monitor", name: "المراجع الصادق", use: "لا حكم قبل عينة كافية، ويقارن بالحظ والاحتفاظ", ask: "Honest auditor: in the 2023-2026 lab no tuned rule beat holding after costs, so demand clear evidence or wait." }
]);
const PULSE = MINUTE - 5_000, MARK_EVERY = 5 * MINUTE, WAIT_MODEL = 2 * HOUR, RETRY = 10 * MINUTE;
const ids = Object.keys(SYMBOLS), last = list => list.at(-1);
const clean = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const pct = (value, digits = 2) => (value * 100).toFixed(digits) + "%";
const show = value => String(Number(value.toPrecision(6)));

function cycleHours(env = process.env) {
    const hours = Number(env.NEXUS_COMMAND_CYCLE_HOURS ?? 4);
    return Number.isInteger(hours) && hours >= 1 && hours <= 24 ? hours : 4;
}

// Anything that is not exactly a proposal or a decision to wait is refused; nothing is guessed on the model's behalf.
function inspectProposal(text) {
    const raw = typeof text === "string" ? text.trim() : "";
    if (!raw) return { error: "لم يتضمن الرد نصًا." };
    const fence = /^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i.exec(raw);
    let data;
    try { data = JSON.parse(fence ? fence[1] : raw); }
    catch { return { error: "تعذّر قراءة الرد كقرار JSON واحد." }; }
    if (!["buy", "wait"].includes(data?.action)) return { error: "حقل action مفقود أو لا يساوي buy أو wait." };
    const why = clean(data.why, 240), against = clean(data.against, 240);
    if (!why) return { error: "سبب القرار مفقود في حقل why." };
    if (data.action === "wait") return { proposal: { action: "wait", why, against } };
    if (!ids.includes(data.symbol)) return { error: "رمز الأصل غير موجود في قائمة التداول الورقي." };
    for (const key of ["entry", "stop", "target"]) {
        if (!Number.isFinite(data[key]) || data[key] <= 0) return { error: "يلزم رقم موجب في حقل " + key + "." };
    }
    return { proposal: { action: "buy", symbol: data.symbol, entry: data.entry, stop: data.stop, target: data.target, why, against } };
}

function parseProposal(text) {
    return inspectProposal(text).proposal ?? null;
}

// What a fill really costs: the ask plus slippage on the way in, the stop less slippage on the way out, and a fee on each side.
function sizeOrder(proposal, quote, account) {
    const fill = quote.ask * (1 + RULES.slip), stopOut = proposal.stop * (1 - RULES.slip);
    const loss = fill * (1 + RULES.fee) - stopOut * (1 - RULES.fee), gain = proposal.target * (1 - RULES.fee) - fill * (1 + RULES.fee);
    const units = loss > 0 ? Math.min(account.equity * RULES.risk / loss, account.equity * RULES.share / (fill * (1 + RULES.fee))) : 0;
    return { fill, units, paid: units * fill * (1 + RULES.fee), loss, gain, reward: loss > 0 ? gain / loss : 0 };
}

function riskGate({ proposal, quote, atr, account, open, dayStart, proposedAt, now }) {
    // A missing number is a refusal, not a crash and not a pass.
    const whole = [proposal?.entry, proposal?.stop, proposal?.target, quote?.ask, quote?.bid, quote?.volume, quote?.time, atr, account?.equity, account?.cash, dayStart, proposedAt, now].every(Number.isFinite)
        && dayStart > 0 && Array.isArray(open) && open.every(t => [t.paid, t.units, t.stop].every(Number.isFinite));
    if (!whole) return { order: null, pass: false, checks: [{ id: "completeData", name: "بيانات الفحص مكتملة", fail: "بيانات الفحص ناقصة", pass: false, detail: "—" }] };
    const order = sizeOrder(proposal, quote, account), spread = quote.ask / quote.bid - 1, age = now - quote.time, stopAtr = atr > 0 ? (quote.ask - proposal.stop) / atr : 0;
    const exposed = open.reduce((sum, t) => sum + t.paid, 0), drop = 1 - account.equity / dayStart;
    // What would be left if every open position and this one hit their stops: the day's limit must survive that too, not only today's drop so far.
    const worst = account.cash + open.reduce((sum, t) => sum + t.units * t.stop * (1 - RULES.slip) * (1 - RULES.fee), 0) - order.units * order.loss, worstDrop = 1 - worst / dayStart;
    const checks = [
        ["fresh", "السعر حديث", "السعر قديم", age >= -RULES.stale && age <= RULES.stale, `${Math.max(0, Math.round(age / 1000))}s / ${RULES.stale / 1000}s`],
        ["prompt", "الاقتراح لم يتقادم", "الاقتراح تقادم قبل فحصه", now - proposedAt <= RULES.proposalAge, `${Math.round((now - proposedAt) / MINUTE)}m / ${RULES.proposalAge / MINUTE}m`],
        ["plan", "الوقف تحت الدخول والهدف فوقه", "ترتيب الدخول والوقف والهدف غير صحيح", proposal.stop < quote.ask && proposal.target > quote.ask && proposal.stop < proposal.entry && proposal.target > proposal.entry, `${show(proposal.stop)} < ${show(quote.ask)} < ${show(proposal.target)}`],
        ["moved", "السعر لم يبتعد عن الدخول المقترح", "السعر ابتعد عن الدخول المقترح", Math.abs(quote.ask / proposal.entry - 1) <= RULES.moved, `${pct(Math.abs(quote.ask / proposal.entry - 1))} / ${pct(RULES.moved)}`],
        ["liquidity", "السيولة كافية والفارق ضيق", "السيولة ضعيفة أو الفارق واسع", quote.volume >= RULES.minVolume && spread <= RULES.maxSpread, `$${Math.round(quote.volume / 1e6)}M, ${pct(spread, 3)}`],
        ["duplicate", "لا مركز مفتوح على العملة نفسها", "يوجد مركز مفتوح على العملة نفسها", !open.some(t => t.symbol === proposal.symbol || (METALS[t.symbol] && METALS[proposal.symbol])), proposal.symbol],
        ["slots", "يوجد مكان لمركز جديد", "بلغنا أقصى عدد للمراكز", open.length < RULES.maxOpen, `${open.length} / ${RULES.maxOpen}`],
        ["distance", "بُعد الوقف مناسب لتقلب السوق", "بُعد الوقف لا يناسب تقلب السوق", stopAtr >= RULES.minStopAtr - 1e-6 && stopAtr <= RULES.maxStopAtr + 1e-6, `${stopAtr.toFixed(1)} ATR`],
        ["reward", "العائد بعد التكاليف يستحق المخاطرة", "العائد بعد التكاليف لا يستحق المخاطرة", order.reward >= RULES.minReward, `${order.reward.toFixed(2)} / ${RULES.minReward}`],
        ["size", "الحجم ممكن مع الاحتفاظ بنقد", "النقد لا يكفي للحجم المطلوب", order.paid >= RULES.minOrder && account.cash - order.paid >= account.equity * RULES.cashBuffer, `$${order.paid.toFixed(0)}`],
        ["exposure", "التعرّض الكلي ضمن الحد", "التعرّض الكلي يتجاوز الحد", exposed + order.paid <= account.equity * RULES.exposure, `${pct((exposed + order.paid) / account.equity, 0)} / ${pct(RULES.exposure, 0)}`],
        ["dayLoss", "هبوط اليوم ضمن الحد", "بلغنا حد الهبوط اليومي", drop < RULES.dayLoss, `${pct(Math.max(0, drop))} / ${pct(RULES.dayLoss)}`],
        ["reserved", "حد اليوم يصمد لو ضُربت كل الأوقاف", "لو ضُربت كل الأوقاف لتجاوزنا حد اليوم", worstDrop <= RULES.dayLoss + 1e-9, `${pct(Math.max(0, worstDrop))} / ${pct(RULES.dayLoss)}`]
    ].map(([id, name, fail, pass, detail]) => ({ id, name, fail, pass, detail }));
    return { order, checks, pass: checks.every(c => c.pass) };
}

function vwap(candles) {
    const volume = candles.reduce((sum, c) => sum + c.volume, 0);
    return volume ? candles.reduce((sum, c) => sum + (c.high + c.low + c.close) / 3 * c.volume, 0) / volume : last(candles).close;
}

function createCommandRoom(db, { market, runtime, enabled = () => false, clock = Date.now, everyHours = cycleHours(), pollMs = MINUTE } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS command_cycles (id INTEGER PRIMARY KEY, started INTEGER NOT NULL, finished INTEGER, task TEXT, facts TEXT NOT NULL, proposed INTEGER, proposal TEXT, checks TEXT, outcome TEXT, reason TEXT, trade_id INTEGER);
        CREATE TABLE IF NOT EXISTS command_trades (id INTEGER PRIMARY KEY, cycle_id INTEGER NOT NULL, symbol TEXT NOT NULL, units REAL NOT NULL, entry REAL NOT NULL, paid REAL NOT NULL, fees REAL NOT NULL, stop REAL NOT NULL, target REAL NOT NULL,
            why TEXT NOT NULL, opened INTEGER NOT NULL, checked INTEGER NOT NULL, exit REAL, got REAL, ended TEXT, closed INTEGER);
        CREATE UNIQUE INDEX IF NOT EXISTS command_one_open ON command_trades(symbol) WHERE closed IS NULL;
        CREATE TABLE IF NOT EXISTS command_quotes (symbol TEXT PRIMARY KEY, bid REAL NOT NULL, ask REAL NOT NULL, volume REAL NOT NULL, change REAL NOT NULL, time INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS command_equity (time INTEGER PRIMARY KEY, equity REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS command_feed (id INTEGER PRIMARY KEY CHECK(id=1), ok INTEGER, failed INTEGER, failure TEXT);
        INSERT OR IGNORE INTO command_feed(id) VALUES (1)`);
    if (!db.prepare("PRAGMA table_info(command_feed)").all().some(c => c.name === "detail")) db.exec("ALTER TABLE command_feed ADD COLUMN detail TEXT");
    db.exec("CREATE TABLE IF NOT EXISTS command_control (id INTEGER PRIMARY KEY CHECK(id=1), halted INTEGER NOT NULL DEFAULT 0, at INTEGER); INSERT OR IGNORE INTO command_control(id) VALUES (1)");
    // The owner's switch stops new trades only. Prices keep coming and open positions keep their stops and targets.
    const control = () => db.prepare("SELECT halted,at FROM command_control").get();
    const setHalted = on => { db.prepare("UPDATE command_control SET halted=?,at=? WHERE id=1").run(on ? 1 : 0, clock()); };
    const feed = () => db.prepare("SELECT ok,failed,failure,detail FROM command_feed").get();
    const openTrades = () => db.prepare("SELECT * FROM command_trades WHERE closed IS NULL ORDER BY id").all();
    const quoteOf = symbol => db.prepare("SELECT * FROM command_quotes WHERE symbol=?").get(symbol);
    const pending = () => db.prepare("SELECT * FROM command_cycles WHERE finished IS NULL ORDER BY id DESC LIMIT 1").get();
    const newest = () => db.prepare("SELECT * FROM command_cycles ORDER BY id DESC LIMIT 1").get();
    let busy = false, forced = false;

    // Realized comes from closed trades only. Open positions are valued at what selling them now would return, and kept apart.
    function account() {
        const open = openTrades(), done = db.prepare("SELECT COALESCE(SUM(got-paid),0) AS realized, COALESCE(SUM(fees),0) AS fees, COUNT(*) AS closed, COALESCE(SUM(got>paid),0) AS won FROM command_trades WHERE closed IS NOT NULL").get();
        const paid = open.reduce((sum, t) => sum + t.paid, 0), value = open.reduce((sum, t) => sum + t.units * (quoteOf(t.symbol)?.bid ?? t.entry) * (1 - RULES.fee), 0);
        const cash = RULES.start + done.realized - paid;
        return { start: RULES.start, cash, openValue: value, equity: cash + value, realized: done.realized, unrealized: value - paid, fees: done.fees + open.reduce((sum, t) => sum + t.fees, 0), closed: done.closed, won: done.won, winRate: done.closed ? done.won / done.closed : null };
    }
    const equityAt = time => db.prepare("SELECT equity FROM command_equity WHERE time<=? ORDER BY time DESC LIMIT 1").get(time)?.equity ?? RULES.start;

    function close(trade, exit, ended, at) {
        const gross = trade.units * exit;
        db.prepare("UPDATE command_trades SET exit=?,got=?,fees=fees+?,ended=?,closed=? WHERE id=? AND closed IS NULL").run(exit, gross * (1 - RULES.fee), gross * RULES.fee, ended, at, trade.id);
    }
    // Candles since the last look, so an outage hides nothing. When one candle touches both levels the stop is counted; a gap below the stop is paid in full.
    function settle(trade, { bar, candles }, quote, now) {
        for (const c of candles.filter(x => Date.parse(x.time) >= trade.checked)) {
            const ended = Date.parse(c.time) + bar;
            if (c.low <= trade.stop) return close(trade, Math.min(trade.stop, c.open) * (1 - RULES.slip), "stop", ended);
            // The bar the trade was opened in also holds prices from before it: the stop is still counted there, the target is not.
            if (c.high >= trade.target && Date.parse(c.time) >= trade.opened) return close(trade, trade.target, "target", ended);
        }
        if (now - trade.opened >= RULES.hours * HOUR && quote && now - quote.time <= RULES.stale) return close(trade, quote.bid * (1 - RULES.slip), "time", now);
        const end = candles.length ? Date.parse(last(candles).time) + bar : 0;
        if (end > trade.checked) db.prepare("UPDATE command_trades SET checked=? WHERE id=?").run(end, trade.id);
    }
    async function historyFor(trade, now) {
        const gap = now - trade.checked, small = gap <= 98 * HOUR, bar = small ? 5 * MINUTE : HOUR;
        const { candles } = await market.fetchCandles({ symbol: trade.symbol, interval: small ? "5m" : "1h", limit: Math.min(1200, Math.ceil(gap / bar) + 2) });
        return { bar, candles };
    }

    function finish(cycle, outcome, reason, { proposal, proposed, checks, trade } = {}) {
        db.prepare("UPDATE command_cycles SET finished=?,proposed=?,proposal=?,checks=?,outcome=?,reason=?,trade_id=? WHERE id=?")
            .run(clock(), proposed ?? null, proposal ? JSON.stringify(proposal) : null, checks ? JSON.stringify(checks) : null, outcome, reason, trade ?? null, cycle.id);
    }
    // What this asset's own past candles did to a plan like this one, before costs. The owner sees it beside the decision; it opens and refuses nothing.
    async function replay(proposal, quote) {
        if (proposal?.action !== "buy" || !quote) return null;
        try {
            const { candles } = await market.fetchCandles({ symbol: proposal.symbol, interval: "1h", limit: 400 });
            const { target, stop, neither, averageR, breakeven, sample, replays } = E.timeMachine(candles, { entry: quote.ask, stop: proposal.stop, target: proposal.target, horizon: RULES.hours });
            return { target, stop, neither, averageR, breakeven, sample, replays };
        } catch { return null; }
    }
    function decide(cycle, result, quotes, now, odds) {
        if (!result || result.status === "failed") return finish(cycle, "no_answer", "لم يصل جواب النموذج في هذه الدورة.");
        const { proposal, error } = inspectProposal(result.text), proposed = cycle.proposed ?? now;
        if (!proposal) return finish(cycle, "invalid", error);
        if (proposal.action === "wait") return finish(cycle, "wait", proposal.why, { proposal, proposed });
        if (odds) proposal.odds = odds;
        if (control().halted) return finish(cycle, "rejected", "أوقف المالك الصفقات الجديدة.", { proposal, proposed, checks: [{ id: "halted", name: "الصفقات الجديدة مسموحة", fail: "أوقف المالك الصفقات الجديدة", pass: false, detail: "—" }] });
        const quote = quotes.get(proposal.symbol), facts = JSON.parse(cycle.facts).find(f => f.symbol === proposal.symbol);
        if (!quote || !facts) return finish(cycle, "rejected", "لا يوجد سعر حديث لهذه العملة.", { proposal, proposed, checks: [{ id: "fresh", name: "السعر حديث", fail: "السعر قديم", pass: false, detail: "—" }] });
        const state = account(), gate = riskGate({ proposal, quote, atr: facts.atr, account: state, open: openTrades(), dayStart: equityAt(now - DAY), proposedAt: proposed, now });
        if (!gate.pass) return finish(cycle, "rejected", gate.checks.filter(c => !c.pass).map(c => c.fail).join("، "), { proposal, proposed, checks: gate.checks });
        const { fill, units, paid } = gate.order, bar = 5 * MINUTE;
        const { lastInsertRowid } = db.prepare("INSERT INTO command_trades(cycle_id,symbol,units,entry,paid,fees,stop,target,why,opened,checked) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
            .run(cycle.id, proposal.symbol, units, fill, paid, units * fill * RULES.fee, proposal.stop, proposal.target, proposal.why, now, Math.floor(now / bar) * bar);
        finish(cycle, "accepted", "اجتاز كل فحوص المخاطر وسُجّل في الحساب الورقي.", { proposal, proposed, checks: gate.checks, trade: Number(lastInsertRowid) });
    }
    function ask(facts) {
        const owner = runtime?.activeOwnerId();
        if (!owner || !runtime.ready()) return null;
        const held = openTrades().map(t => t.symbol).join(", ") || "nothing";
        return runtime.submit(owner, ["You are the MIRACLE chief executive commanding a paper trading room with imaginary money, spot and long only. The market covers crypto coins and tokenised gold (XAUT, PAXG). The room's agents prepared this table on your order. Study the table and propose at most one trade, or wait. Waiting is a valid decision and usually right when the evidence is mixed.",
            `A risk gate on the server checks the plan and may refuse it: the stop must sit ${RULES.minStopAtr} to ${RULES.maxStopAtr} ATR below the ask, and the gain after 0.1% fees per side and slippage must be at least ${RULES.minReward} times the loss. The target has no upper limit: with these costs a target nearer than about twice the stop distance usually fails, so name one the chart supports or wait. A position is closed after ${RULES.hours} hours. Already held (do not repeat): ${held}.`,
            "Your trading skills:", ...SKILLS.filter(s => s.ask).map(s => "- " + s.ask),
            "Columns: symbol, ask, spread %, 24h volume (million USD), 24h change %, hourly RSI14, hourly ATR, distance from EMA50 %, distance from 24h VWAP %, chart shapes.",
            ...facts.map(f => [f.symbol, f.ask, (f.spread * 100).toFixed(3), Math.round(f.volume / 1e6), (f.change * 100).toFixed(1), f.rsi.toFixed(0), show(f.atr), (f.fromEma * 100).toFixed(2), (f.fromVwap * 100).toFixed(2), f.shapes.join("+") || "none"].join(",")),
            'Reply with JSON only. Use {"action":"wait","why":"الأدلة متضاربة","against":""} if uncertain. For buy use action="buy", symbol exactly from table, positive JSON numbers entry, stop, target, and Arabic strings why (evidence) and against (risk).'].join("\n")) || null;
    }

    async function tick() {
        if (busy || !enabled()) return;
        const now = clock(), cycle = pending(), latest = newest(), result = cycle?.task ? runtime?.result(runtime.activeOwnerId(), cycle.task) : null;
        const answered = Boolean(cycle) && (!result || ["completed", "failed"].includes(result.status) || now - cycle.started > WAIT_MODEL);
        // The moment the answer is first seen is stored, so a feed outage cannot make an old proposal look new.
        if (cycle && result?.status === "completed" && !cycle.proposed) { db.prepare("UPDATE command_cycles SET proposed=? WHERE id=?").run(now, cycle.id); cycle.proposed = now; }
        const wait = ["no_model", "no_answer"].includes(latest?.outcome) ? RETRY : everyHours * HOUR, due = !cycle && !control().halted && (forced || !latest || now - latest.started >= wait), f = feed();
        if (!answered && !due && now - Math.max(f.ok ?? 0, f.failed ?? 0) < PULSE) return;
        busy = true;
        try {
            const quotes = new Map((await market.fetchQuotes(ids)).map(c => [c.id, c])), at = clock();
            if (!quotes.size) throw new Error("No supported market answered");
            if (![...quotes.values()].some(q => Math.abs(at - q.time) <= RULES.stale)) throw new Error("Stale prices");
            const histories = new Map(await Promise.all(openTrades().filter(t => at - t.checked >= 5 * MINUTE).map(async t => [t.id, await historyFor(t, at).catch(() => null)])));
            let facts = [];
            if (due) facts = (await Promise.all(ids.map(async symbol => {
                const quote = quotes.get(symbol); if (!quote || Math.abs(at - quote.time) > RULES.stale) return null;
                const c = await market.fetchCandles({ symbol, interval: "1h", limit: 200 }).then(r => r.candles, () => null);
                if (!c || c.length < 72 || at - Date.parse(last(c).time) > 2 * HOUR + RULES.stale) return null;
                const closes = c.map(x => x.close), day = vwap(c.slice(-24));
                return { symbol, ask: quote.ask, bid: quote.bid, spread: quote.ask / quote.bid - 1, volume: quote.volume, change: quote.change, rsi: last(E.rsi(closes)), atr: last(E.atr(c)), ema: last(E.ema(closes, 50)), vwap: day, fromEma: last(closes) / last(E.ema(closes, 50)) - 1, fromVwap: last(closes) / day - 1, time: quote.time, shapes: [...E.candlePatterns(c).map(p => p.id), ...E.scanSetups(c).filter(s => s.hit).map(s => s.id)], candles: c.slice(-24).map(x => [x.open, x.high, x.low, x.close]) };
            }))).filter(Boolean);
            if (due && !facts.length) throw new Error("No fresh candles");
            const planned = answered && result?.status === "completed" ? parseProposal(result.text) : null, odds = await replay(planned, quotes.get(planned?.symbol));
            const done = clock();
            db.transaction(() => {
                // Under the write lock: if another server process moved the cycle on meanwhile, this pass writes nothing.
                if (pending()?.id !== cycle?.id || newest()?.id !== latest?.id) return;
                const keep = db.prepare("INSERT INTO command_quotes VALUES (?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET bid=excluded.bid,ask=excluded.ask,volume=excluded.volume,change=excluded.change,time=excluded.time");
                for (const q of quotes.values()) if (Math.abs(done - q.time) <= RULES.stale) keep.run(q.id, q.bid, q.ask, q.volume, q.change, q.time);
                for (const t of openTrades()) if (histories.get(t.id)) settle(t, histories.get(t.id), quotes.get(t.symbol), done);
                if (answered) decide(cycle, result?.status === "completed" ? result : null, quotes, done, odds);
                if (due) {
                    forced = false;
                    // Retries without a model leave one line, not a long list of the same notice.
                    if (["no_model", "no_answer"].includes(latest?.outcome)) db.prepare("DELETE FROM command_cycles WHERE id=?").run(latest.id);
                    const task = ask(facts), { lastInsertRowid } = db.prepare("INSERT INTO command_cycles(started,task,facts) VALUES (?,?,?)").run(done, task, JSON.stringify(facts));
                    if (!task) finish({ id: lastInsertRowid }, "no_model", "نموذج الذكاء الاصطناعي غير متاح، فلا يوجد اقتراح.");
                }
                const kept = db.prepare("SELECT MAX(time) AS time FROM command_equity").get().time ?? 0; // prices move every minute, the curve keeps one point in five
                if (done - kept >= MARK_EVERY - 5_000 || answered) db.prepare("INSERT OR REPLACE INTO command_equity VALUES (?,?)").run(done, account().equity);
                db.prepare("UPDATE command_feed SET ok=?,failed=NULL,failure=NULL,detail=NULL").run(done);
            }).immediate();
        } catch (error) {
            db.prepare("UPDATE command_feed SET failed=?,failure=?,detail=?").run(clock(), error.message === "Stale prices" || error.message === "No fresh candles" ? "stale" : "offline", /^HTTP \d{3}$/.test(error.detail ?? "") ? error.detail : error.name === "TimeoutError" ? "timeout" : null);
        } finally { busy = false; }
    }

    const cycleView = row => row && ({ id: row.id, started: row.started, finished: row.finished, outcome: row.outcome, reason: row.reason, proposed: row.proposed, proposal: row.proposal ? JSON.parse(row.proposal) : null, checks: row.checks ? JSON.parse(row.checks) : [], tradeId: row.trade_id });
    function review(state, curve) {
        const rows = db.prepare("SELECT got-paid AS pnl FROM command_trades WHERE closed IS NOT NULL").all().map(r => r.pnl), all = openTrades();
        const adds = Math.abs(state.start + state.realized + state.unrealized - state.equity) < 0.01 && state.cash >= -0.01 && new Set(all.map(t => t.symbol)).size === all.length;
        let peak = state.start, drop = 0; for (const e of curve) { peak = Math.max(peak, e); drop = Math.max(drop, 1 - e / peak); }
        return { balanced: adds, average: rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : null, drop, needed: Math.max(0, RULES.judgeAfter - rows.length), verdict: !adds ? "broken" : rows.length < RULES.judgeAfter ? "early" : state.realized > 0 ? "ahead" : "behind" };
    }
    const closedSince = (time, limit = -1) => db.prepare("SELECT id,symbol,entry,exit,paid,fees,ended,opened,closed,got-paid AS pnl FROM command_trades WHERE closed>=? ORDER BY closed DESC, id DESC LIMIT ?").all(time, limit);
    function view() {
        const f = feed(), now = clock(), state = account(), current = pending(), rows = db.prepare("SELECT * FROM command_cycles WHERE finished IS NOT NULL ORDER BY id DESC LIMIT 12").all().map(cycleView), completed = rows.find(c => c.outcome !== "no_model" && c.outcome !== "no_answer") ?? null;
        const curve = db.prepare("SELECT time,equity FROM command_equity ORDER BY time").all(), step = Math.max(1, Math.ceil(curve.length / 120)), latest = newest();
        const status = !enabled() ? "off" : f.failed ? f.failure : !f.ok ? "waiting" : now - f.ok > 3 * MARK_EVERY ? "stale" : "live";
        const reviewed = review(state, curve.map(c => c.equity));
        return { now, halted: Boolean(control().halted), haltedAt: control().at, skills: SKILLS.map(({ id, cell, name, use }) => ({ id, cell, name, use })), names: SYMBOLS, metals: Object.keys(METALS), everyHours, feed: { status, ok: f.ok, failed: f.failed, detail: f.detail }, model: Boolean(runtime?.activeOwnerId() && runtime.ready()), running: current ? { id: current.id, started: current.started } : null,
            latest: rows[0] ?? null, completed, decisions: rows, facts: latest ? JSON.parse(latest.facts) : [], factsAt: latest?.started ?? null, account: state, review: { ...reviewed, time: f.ok }, rules: RULES,
            quotes: db.prepare("SELECT * FROM command_quotes ORDER BY volume DESC").all(), curve: curve.filter((_, i) => (curve.length - 1 - i) % step === 0),
            open: openTrades().map(t => { const bid = quoteOf(t.symbol)?.bid ?? t.entry; return { id: t.id, symbol: t.symbol, units: t.units, entry: t.entry, price: bid, priceAt: quoteOf(t.symbol)?.time ?? null, stop: t.stop, target: t.target, paid: t.paid, fees: t.fees, why: t.why, opened: t.opened, pnl: t.units * bid * (1 - RULES.fee) - t.paid }; }),
            closed: closedSince(0, 20) };
    }
    // The owner's chart: closed hourly candles with the same indicators the room reads, fetched on request and kept for five minutes.
    const charts = new Map();
    async function chart(symbol) {
        if (!ids.includes(symbol)) throw new RangeError("Unknown market");
        if (!enabled()) return null;
        const now = clock(), known = charts.get(symbol); if (known && now - known.at < MARK_EVERY) return known.pending;
        const pending = market.fetchCandles({ symbol, interval: "1h", limit: 400 }).then(({ candles: c }) => {
            if (c.length < 60) throw new Error("Too few candles");
            const closes = c.map(x => x.close), e50 = E.ema(closes, 50), e200 = E.ema(closes, 200), rsi = E.rsi(closes), atr = E.atr(c), from = Math.max(24, c.length - 120), stale = clock() - Date.parse(last(c).time) > 2 * HOUR + RULES.stale;
            return { symbol, stale, at: clock(), bars: c.slice(from).map((x, i) => { const n = from + i; return [Date.parse(x.time), x.open, x.high, x.low, x.close, x.volume, e50[n], e200[n] ?? null, vwap(c.slice(n - 23, n + 1)), rsi[n], atr[n]]; }) };
        });
        charts.set(symbol, { at: now, pending }); pending.catch(() => charts.delete(symbol)); return pending;
    }
    // One line for the chief executive's own briefing, so the owner can ask him about the room.
    function evidence() {
        const v = view(); if (!v.feed.ok) return [];
        return [{ type: "own_paper_trading", equity: Math.round(v.account.equity), start: v.account.start, realized: Math.round(v.account.realized), open: v.open.map(t => t.symbol), closed: v.account.closed, last: v.completed ? { outcome: v.completed.outcome, symbol: v.completed.proposal?.symbol ?? null, failed: v.completed.checks.filter(c => !c.pass).map(c => c.id) } : null }];
    }
    // The owner may start a cycle early; a quarter of an hour between two keeps the model's allowance from being spent on the same prices.
    function runNow() {
        const latest = newest(), left = latest ? 15 * MINUTE - (clock() - latest.started) : 0;
        if (!enabled()) return { started: false, reason: "off" };
        if (control().halted) return { started: false, reason: "halted" };
        if (pending()) return { started: false, reason: "running" };
        if (left > 0) return { started: false, reason: "soon", minutes: Math.ceil(left / MINUTE) };
        forced = true; void tick().catch(error => console.error("Command room:", error.message)); return { started: true };
    }
    const timer = setInterval(() => { tick().catch(error => console.error("Command room:", error.message)); }, pollMs); timer.unref();
    const first = setTimeout(() => { tick().catch(error => console.error("Command room:", error.message)); }, 25_000); first.unref();
    return { tick, setHalted, runNow, view, chart, evidence, closedSince, close: () => { clearInterval(timer); clearTimeout(first); } };
}
module.exports = { SKILLS, createCommandRoom, riskGate, parseProposal, cycleHours, RULES };
