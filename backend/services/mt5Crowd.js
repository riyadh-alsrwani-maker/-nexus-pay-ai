"use strict";

// How many paced gold trades may be open at once, chosen by the owner's AI model once an hour: from 1 to the owner's limit.
// Demo only. It opens, sizes and closes nothing; it only moves the ceiling the queue already obeys, and trades that are
// open stay open when the ceiling falls. Without a usable answer (no credit, a failure, or one older than KEEP_MS) the
// owner's usual number counts.
const HOUR_MS = 3_600_000, KEEP_MS = 2 * HOUR_MS, MAX_WAIT_MS = 5 * 60_000, NEEDED = 61;

const question = (facts, most) => ["You set one number for a demo gold account: how many of its trades may be open at the same time in the next hour, from 1 to " + most + ".",
    "It opens one trade at most every five minutes, always against the last three minutes and never against a trade that is open, at 0.01 lot, with the stop and target below. You cannot change the entries.",
    "Measured on gold since July 2025, these entries have no edge: each trade costs about 0.12 dollars on average, so more open trades have lost more. Open trades also tend to lose together in a strong one-way move.",
    "Choose a higher number only when the numbers clearly show a market that turns back and forth with a small spread. Choose 1 when unsure. Use only the numbers given and never invent news.",
    'Return raw JSON only: {"open":integer,"why":string}. Write why in Arabic, one short sentence.', JSON.stringify(facts)].join("\n");

function parseCrowd(text, most) {
    const raw = typeof text === "string" ? text.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/g, "") : "";
    let data;
    try { data = JSON.parse(raw); } catch { return null; }
    const why = typeof data?.why === "string" ? data.why.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    return why && Number.isInteger(data.open) && data.open >= 1 && data.open <= most ? { open: data.open, why } : null;
}

function createCrowd({ runtime, usual, most, plan, clock = Date.now }) {
    let chosen = null, asked = null, lastAsk = -Infinity;
    const fresh = () => (chosen && clock() - chosen.at < KEEP_MS ? chosen : null);

    function hear() {
        if (!asked) return;
        const { owner, task, since } = asked;
        if (clock() - since > MAX_WAIT_MS) { asked = null; return; }
        const { status, text } = runtime.result(owner, task) ?? { status: "failed" };
        if (status !== "failed" && status !== "completed") return;
        asked = null;
        const answer = status === "completed" ? parseCrowd(text, most) : null;
        if (answer) chosen = { ...answer, at: clock() };
    }

    // Every report of gold candles. account: { open, today, spread } as they are now.
    function observe(candles, account) {
        hear();
        if (asked || candles.length < NEEDED || clock() - lastAsk < HOUR_MS) return;
        const owner = runtime?.activeOwnerId();
        if (!owner || !runtime.ready()) return;
        const hour = candles.slice(-60), closes = hour.map(bar => bar.close), round = value => Number(value.toFixed(2));
        const path = closes.reduce((sum, close, i) => sum + (i ? Math.abs(close - closes[i - 1]) : 0), 0), move = closes.at(-1) - closes[0];
        const facts = { stopDollars: plan.stop, targetDollars: plan.target, openNow: account.open, todayDollars: account.today, spread: round(account.spread),
            lastHour: { move: round(move), range: round(Math.max(...hour.map(bar => bar.high)) - Math.min(...hour.map(bar => bar.low))),
                usualMinuteRange: round(hour.reduce((sum, bar) => sum + bar.high - bar.low, 0) / hour.length),
                oneWay: path ? round(Math.abs(move) / path) : 0 } }; // 1: straight in one direction, 0: back to where it began
        const task = runtime.submit(owner, "CENTRAL_ORCHESTRATOR", question(facts, most));
        if (!task) return;
        lastAsk = clock();
        asked = { owner, task, since: clock() };
    }
    const now = () => fresh()?.open ?? usual;
    const summary = () => { const answer = fresh(); return { open: answer?.open ?? usual, most, by: answer ? "ai" : "usual", why: answer?.why ?? null, at: answer ? new Date(answer.at).toISOString() : null }; };
    return { observe, now, summary };
}

module.exports = { createCrowd, parseCrowd };
