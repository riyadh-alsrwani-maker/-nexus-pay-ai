"use strict";

// The scout reads gold's direction and does nothing else: once an hour it says up, down or unclear for the next hour, and an
// hour later the price shows whether it was right. It never opens, blocks or sizes a trade.
// Two readers are scored side by side: "code" (the direction of the last hour) and "ai" (the owner's model, only when
// NEXUS_MT5_SCOUT is "ai", because each reading is a paid request).
// Why it only watches: on gold from July 2023 to December 2026, 56 such readings of closed candles were right 49 to 53% of
// the time, and none made the high-risk entries profitable in both halves. It has to beat that here before it may be used.
const HOUR = 3600, LATE = 600;          // seconds; a price found later than this does not score a reading
const ENOUGH = 200, PROVEN_PERCENT = 56; // about the edge that luck reaches once in twenty with 200 readings
const DAILY_READINGS = 24, MAX_WAIT_MS = 5 * 60_000;
const VIEWS = Object.freeze({ up: 1, down: -1, unclear: 0 });

// off (empty), "on" for the code reader alone, "ai" for both.
function parseScout(text) {
    if (!text) return null;
    if (text !== "on" && text !== "ai") throw new RangeError("NEXUS_MT5_SCOUT must be on or ai");
    return Object.freeze({ ai: text === "ai" });
}

function facts(candles) {
    const last = candles.at(-1).close, from = n => Number((last - candles.at(-1 - n).close).toFixed(2)), hour = candles.slice(-60);
    return { price: last, change: { minutes5: from(5), minutes15: from(15), minutes30: from(30), minutes60: from(60) },
        hourHigh: Math.max(...hour.map(bar => bar.high)), hourLow: Math.min(...hour.map(bar => bar.low)),
        usualMinuteRange: Number((hour.reduce((sum, bar) => sum + bar.high - bar.low, 0) / hour.length).toFixed(2)),
        fiveMinuteCloses: candles.filter((_, i) => (candles.length - 1 - i) % 5 === 0).map(bar => bar.close) };
}
const question = candles => ["You are a scout for gold (XAUUSD). You do not trade. Read the closed one-minute prices below and say where the price will be one hour from now, compared with price.",
    "Most hours cannot be told from the candles. Say unclear unless the numbers clearly favour one side. Use only the numbers given and never invent news.",
    'Return raw JSON only: {"view":"up","why":string} with view up, down or unclear. Write why in Arabic, one short sentence.', JSON.stringify(facts(candles))].join("\n");

function parseView(text) {
    const raw = typeof text === "string" ? text.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/g, "") : "";
    let data;
    try { data = JSON.parse(raw); } catch { return null; }
    const why = typeof data?.why === "string" ? data.why.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    return why && Object.hasOwn(VIEWS, data.view) ? { view: VIEWS[data.view], why } : null;
}

function createScout({ db, runtime, ai = false, clock = Date.now }) {
    db.exec(`CREATE TABLE IF NOT EXISTS mt5_scout (reader TEXT NOT NULL, at INTEGER NOT NULL, price REAL NOT NULL, view INTEGER NOT NULL,
        why TEXT NOT NULL, moved REAL, PRIMARY KEY (reader, at)) STRICT`);
    const add = db.prepare("INSERT OR IGNORE INTO mt5_scout (reader, at, price, view, why) VALUES (?, ?, ?, ?, ?)");
    const waiting = db.prepare("SELECT reader, at, price FROM mt5_scout WHERE moved IS NULL AND at <= ?");
    const settle = db.prepare("UPDATE mt5_scout SET moved = ? WHERE reader = ? AND at = ?"), drop = db.prepare("DELETE FROM mt5_scout WHERE reader = ? AND at = ?");
    const newest = db.prepare("SELECT MAX(at) AS at FROM mt5_scout WHERE reader = 'code'");
    const score = db.prepare("SELECT COUNT(*) AS readings, COALESCE(SUM(view * moved > 0), 0) AS correct FROM mt5_scout WHERE reader = ? AND view <> 0 AND moved IS NOT NULL AND moved <> 0");
    const last = db.prepare("SELECT at, view, why FROM mt5_scout WHERE reader = ? ORDER BY at DESC LIMIT 1");
    let asked = null, day = null, used = 0;

    function ask(at, candles) {
        const today = Math.floor(clock() / 86_400_000);
        if (today !== day) { day = today; used = 0; }
        const owner = runtime?.activeOwnerId();
        if (!owner || !runtime.ready() || used >= DAILY_READINGS) return;
        const task = runtime.submit(owner, "CENTRAL_ORCHESTRATOR", question(candles));
        if (!task) return;
        used++;
        asked = { owner, task, at, price: candles.at(-1).close, since: clock() };
    }
    function hear() { // an answer that comes late has seen part of its own hour, so it is not kept
        if (!asked) return;
        const { owner, task, at, price, since } = asked;
        if (clock() - since > MAX_WAIT_MS) { asked = null; return; }
        const { status, text } = runtime.result(owner, task) ?? { status: "failed" };
        if (status !== "failed" && status !== "completed") return;
        asked = null;
        const answer = status === "completed" ? parseView(text) : null;
        if (answer) add.run("ai", at, price, answer.view, answer.why);
    }

    // Every report of gold candles, oldest first, from any account. A candle seen before changes nothing.
    function observe(candles) {
        hear();
        const end = candles.at(-1).time + 60, price = candles.at(-1).close;
        for (const reading of waiting.all(end - HOUR)) {
            const due = candles.find(bar => bar.time + 60 >= reading.at + HOUR);
            if (due && due.time + 60 - reading.at - HOUR <= LATE) settle.run(due.close - reading.price, reading.reader, reading.at);
            else drop.run(reading.reader, reading.at); // the market or the terminal was closed
        }
        if (candles.length < 61 || end - candles.at(-61).time - 60 > HOUR + LATE || end - (newest.get().at ?? 0) < HOUR) return;
        const move = price - candles.at(-61).close;
        add.run("code", end, price, Math.sign(move), "move of the last hour " + move.toFixed(2));
        if (ai) ask(end, candles);
    }
    function summary() {
        return (ai ? ["code", "ai"] : ["code"]).map(reader => {
            const { readings, correct } = score.get(reader), percent = readings ? 100 * correct / readings : null, now = last.get(reader);
            return { reader, readings, percent: percent === null ? null : Number(percent.toFixed(1)), proven: readings >= ENOUGH && percent >= PROVEN_PERCENT,
                last: now ? { at: new Date(now.at * 1000).toISOString(), view: Object.keys(VIEWS).find(name => VIEWS[name] === now.view), why: now.why } : null };
        });
    }
    return { observe, summary };
}

module.exports = { createScout, parseScout, parseView };
