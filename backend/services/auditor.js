"use strict";

// The honest auditor's weekly report on the live room. If the evidence turns against the room he stops new demo trades;
// only the owner can start them again. He cannot open a trade, and he cannot soften a report already written.
const { report } = require("../public/academy/auditor");

const DAY = 86_400_000, RIYADH = 3 * 3_600_000;
// Riyadh weeks start on Sunday (1970-01-04 was a Sunday).
const weekOf = now => new Date(Math.floor((now + RIYADH - 3 * DAY) / (7 * DAY)) * 7 * DAY + 3 * DAY).toISOString().slice(0, 10);

function createAuditor(db, { room, demos = [], audit = () => {}, clock = Date.now } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS academy_audits (week TEXT PRIMARY KEY, created_at TEXT NOT NULL, state TEXT NOT NULL, stopped INTEGER NOT NULL, report TEXT NOT NULL)`);
    // Called after every hour of the room; writes at most one report a week.
    function check() {
        const week = weekOf(clock());
        if (db.prepare("SELECT 1 FROM academy_audits WHERE week=?").get(week)) return null;
        const facts = room()?.audit;
        if (!facts || !facts.ideas) return null;
        const written = report(facts), running = written.state === "harmful" ? demos.filter(demo => !demo.view().paused) : [], stopped = running.length > 0;
        for (const demo of running) demo.setPaused(true);
        db.prepare("INSERT INTO academy_audits VALUES (?,?,?,?,?)").run(week, new Date(clock()).toISOString(), written.state, Number(stopped), JSON.stringify(written));
        audit(stopped ? "honest_auditor_stopped_demo" : "honest_auditor_report", { week, state: written.state });
        return written;
    }
    const list = () => db.prepare("SELECT week, created_at AS createdAt, stopped, report FROM academy_audits ORDER BY week DESC LIMIT 12").all()
        .map(row => ({ week: row.week, createdAt: row.createdAt, stopped: Boolean(row.stopped), ...JSON.parse(row.report) }));
    return { check, list };
}
module.exports = { createAuditor, weekOf };
