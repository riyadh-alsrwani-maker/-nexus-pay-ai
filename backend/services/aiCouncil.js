"use strict";

// Several AI models answer the same trading question. Code counts the votes: entering needs more than half of the
// listed models, so a model that fails or stays silent never counts as a yes. The risk is the lowest one named.
// Every question is then followed on the terminal's own candles, whether or not a trade was placed. That shows which
// model was right, and each model reads its own record with the next question.
const { carry } = require("./mt5Shadow");

const NAMES = Object.freeze({ anthropic: "Claude", openai: "ChatGPT", kimi: "Kimi", google: "Gemini" });
const MINUTE = 60, MISTAKES = 3;

// "anthropic,openai,kimi" as a list. Empty when it is not set.
function councilMembers(text) {
    const list = String(text ?? "").split(",").map(name => name.trim()).filter(Boolean);
    if (new Set(list).size !== list.length || list.some(name => !Object.hasOwn(NAMES, name))) {
        throw new RangeError("NEXUS_MT5_COUNCIL may list " + Object.keys(NAMES).join(", ") + ", each once");
    }
    return list;
}

const nameList = votes => votes.map(({ member }) => NAMES[member]).join(" و");

// votes: one for each listed member; decision is null when it gave no usable answer. Null when nobody did.
function countVotes(votes) {
    const need = Math.floor(votes.length / 2) + 1, of = " من " + votes.length;
    const enter = votes.filter(vote => vote.decision?.action === "enter"), wait = votes.filter(vote => vote.decision?.action === "wait");
    const silent = votes.filter(vote => !vote.decision);
    if (silent.length === votes.length) return null;
    if (enter.length >= need) {
        const sizes = enter.map(vote => vote.decision.contracts).filter(Number.isInteger);
        return { action: "enter", risk: Math.min(...enter.map(vote => vote.decision.risk)), ...(sizes.length ? { contracts: Math.min(...sizes) } : {}),
            why: (votes.length > 1 ? "وافق " + enter.length + of + " (" + nameList(enter) + "). " : "") + enter[0].decision.why };
    }
    const why = [votes.length > 1 ? "وافق " + enter.length + of + " والمطلوب " + need + "." : "",
        silent.length ? "لم يرد " + nameList(silent) + "." : "", wait[0]?.decision.why ?? ""].filter(Boolean).join(" ");
    return { action: "wait", why };
}

function createScorebook({ db, clock = Date.now }) {
    db.exec(`CREATE TABLE IF NOT EXISTS ai_council_questions (key TEXT PRIMARY KEY, source TEXT NOT NULL, symbol TEXT NOT NULL, side TEXT NOT NULL,
            opened INTEGER NOT NULL, entry REAL NOT NULL, stop REAL NOT NULL, target REAL NOT NULL, risk REAL NOT NULL, spread REAL NOT NULL,
            seen INTEGER NOT NULL, closed INTEGER, r REAL) STRICT;
        CREATE INDEX IF NOT EXISTS ai_council_open ON ai_council_questions (source, symbol, closed);
        CREATE TABLE IF NOT EXISTS ai_council_votes (key TEXT NOT NULL, member TEXT NOT NULL, action TEXT NOT NULL, risk INTEGER, why TEXT NOT NULL,
            PRIMARY KEY (key, member)) STRICT`);
    const insert = db.prepare("INSERT OR IGNORE INTO ai_council_questions (key, source, symbol, side, opened, entry, stop, target, risk, spread, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const vote = db.prepare("INSERT OR IGNORE INTO ai_council_votes VALUES (?, ?, ?, ?, ?)");
    const running = db.prepare("SELECT * FROM ai_council_questions WHERE source = ? AND symbol = ? AND closed IS NULL");
    const move = db.prepare("UPDATE ai_council_questions SET stop = ?, seen = ? WHERE key = ?");
    const finish = db.prepare("UPDATE ai_council_questions SET closed = ?, r = ? WHERE key = ?");
    const totals = db.prepare(`SELECT SUM(v.action = 'enter') AS entered, SUM(v.action = 'enter' AND q.r > 0) AS won,
        AVG(CASE WHEN v.action = 'enter' THEN q.r END) AS averageR, SUM(v.action = 'wait') AS waited, SUM(v.action = 'wait' AND q.r <= 0) AS avoided
        FROM ai_council_votes v JOIN ai_council_questions q USING (key) WHERE v.member = ? AND q.r IS NOT NULL`);
    const wrong = db.prepare(`SELECT q.symbol, q.side, v.action, v.why, q.r FROM ai_council_votes v JOIN ai_council_questions q USING (key)
        WHERE v.member = ? AND q.r IS NOT NULL AND ((v.action = 'enter' AND q.r <= 0) OR (v.action = 'wait' AND q.r > 0)) ORDER BY q.opened DESC, q.rowid DESC LIMIT ?`);
    const newest = db.prepare("SELECT key, symbol, side, opened, r FROM ai_council_questions WHERE key IN (SELECT key FROM ai_council_votes) ORDER BY opened DESC, rowid DESC LIMIT 1");
    const votesOf = db.prepare("SELECT member, action, why FROM ai_council_votes WHERE key = ?");

    function open(key, source, symbol, plan, quote, bar) {
        insert.run(key, source, symbol, plan.side, Math.floor(clock() / 1000), plan.referencePrice, plan.stopLoss, plan.takeProfit,
            Math.abs(plan.referencePrice - plan.stopLoss), quote.ask - quote.bid, bar);
    }
    const record = db.transaction((key, votes) => {
        for (const { member, decision } of votes) if (decision) vote.run(key, member, decision.action, decision.risk ?? null, decision.why);
    });
    // The newest closed candles of the terminal that raised the question. The stop is trailed as the bot does it.
    const observe = db.transaction((source, symbol, candles) => {
        for (const row of running.all(source, symbol)) {
            if (candles[0].time > row.seen + MINUTE) { finish.run(Math.floor(clock() / 1000), null, row.key); continue; } // a gap: the result is unknown
            let { stop, seen } = row, exit;
            for (const bar of candles) {
                if (bar.time <= seen) continue;
                const step = carry({ ...row, stop }, bar);
                seen = bar.time;
                if (step.exit !== undefined) { exit = step.exit; break; }
                stop = step.stop;
            }
            if (exit === undefined) move.run(stop, seen, row.key);
            else finish.run(seen + MINUTE, (row.side === "buy" ? 1 : -1) * (exit - row.entry) / row.risk, row.key);
        }
    });
    function score(member) {
        const { entered, won, averageR, waited, avoided } = totals.get(member);
        return { member, name: NAMES[member], entered: entered ?? 0, won: won ?? 0, averageR, waited: waited ?? 0, avoided: avoided ?? 0 };
    }
    // What one model reads about itself. Empty until a result is known.
    function lessons(member) {
        const s = score(member);
        if (!s.entered && !s.waited) return "";
        const lines = wrong.all(member, MISTAKES).map(row => "- " + row.symbol + " " + row.side + ": you said " + row.action + " (" + row.why.slice(0, 100) + "), result " + row.r.toFixed(1) + "R");
        return ["Your own record on settled questions, in R after the spread: you entered " + s.entered + ", " + s.won + " of them won" +
            (s.averageR === null ? "" : ", average " + s.averageR.toFixed(2) + "R") + "; you waited " + s.waited + ", and " + s.avoided + " of those would have lost.",
            ...(lines.length ? ["Your latest mistakes:", ...lines] : []),
            "Look for what your mistakes have in common. A few results are noise, so do not reverse your judgement because of one."].join("\n");
    }
    function summary(members) {
        const last = newest.get();
        return { members: members.map(score), last: last ? { symbol: last.symbol, side: last.side, at: new Date(last.opened * 1000).toISOString(), r: last.r,
            votes: votesOf.all(last.key).map(row => ({ ...row, name: NAMES[row.member] })) } : null };
    }
    return { open, record, observe, lessons, summary };
}

module.exports = { councilMembers, countVotes, createScorebook, NAMES };
