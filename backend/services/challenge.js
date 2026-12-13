"use strict";

const { randomBytes, createHash } = require("node:crypto");
const curriculum = require("./challengeCurriculum");

const DAY = 86_400_000;
const invite = value => typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
const sources = new Set(["direct", "referral", "search", "social", "other"]);

function createChallenge(db, clock = Date.now) {
    if (!db) return null;
    const member = db.prepare("SELECT invite_code AS inviteCode,quiz_seed AS quizSeed,enrolled_at AS enrolledAt FROM challenge_members WHERE customer_id=?");
    const progress = db.prepare("SELECT day,completed_at AS completedAt FROM challenge_progress WHERE customer_id=? ORDER BY day");
    const countReferrals = db.prepare("SELECT count(*) AS n FROM challenge_referrals WHERE inviter_id=? AND qualified_at IS NOT NULL");
    const insertEvent = db.prepare("INSERT INTO challenge_events(customer_id,action,at) VALUES (?,?,?)");
    const addEvent = (id, action) => insertEvent.run(id, action, clock());
    const order = (row, day) => {
        const seed = createHash("sha256").update(`${row.quizSeed}:${day}`).digest();
        const slots = [0, 1, 2];
        for (let i = 2; i > 0; i--) {
            const j = seed[i] % (i + 1);
            [slots[i], slots[j]] = [slots[j], slots[i]];
        }
        return slots;
    };
    function status(id) {
        const row = member.get(id);
        if (!row) return { enrolled: false, totalDays: 30 };
        const completed = progress.all(id);
        const nextDay = completed.length < 30 ? completed.length + 1 : null;
        const unlockAt = nextDay ? row.enrolledAt + (nextDay - 1) * DAY : null;
        const nextLesson = nextDay && unlockAt <= clock() ? curriculum[nextDay - 1] : null;
        const referrals = countReferrals.get(id).n;
        return { enrolled: true, totalDays: 30, completed, nextDay, unlockAt, referrals,
            points: completed.length * 10 + referrals * 25, inviteCode: row.inviteCode,
            lesson: nextLesson && { day: nextLesson.day, title: nextLesson.title, summary: nextLesson.summary,
                question: nextLesson.question, options: order(row, nextDay).map(index => nextLesson.options[index]) } };
    }
    return {
        status,
        visit(id, source) {
            if (!invite(id) || !sources.has(source)) return false;
            db.prepare("INSERT OR IGNORE INTO challenge_visits(id,source,visited_at) VALUES (?,?,?)").run(id, source, clock());
            return true;
        },
        registration(id, ref) {
            addEvent(id, "campaign_registered");
            if (!invite(ref)) return;
            const inviter = db.prepare("SELECT customer_id FROM challenge_members WHERE invite_code=?").get(ref)?.customer_id;
            if (!inviter || inviter === id) return;
            if (db.prepare("INSERT OR IGNORE INTO challenge_referrals(joined_id,inviter_id) VALUES (?,?)").run(id, inviter).changes) {
                addEvent(id, "referral_registered");
            }
        },
        enroll(id) {
            db.transaction(() => {
                if (db.prepare("INSERT OR IGNORE INTO challenge_members(customer_id,invite_code,quiz_seed,enrolled_at) VALUES (?,?,?,?)")
                    .run(id, randomBytes(16).toString("hex"), randomBytes(32).toString("hex"), clock()).changes) addEvent(id, "enrolled");
            }).immediate();
            return status(id);
        },
        complete(id, day, answer) {
            return db.transaction(() => {
                const state = status(id);
                if (!state.enrolled || day !== state.nextDay || !state.lesson) return { code: 409 };
                if (!Number.isInteger(answer) || answer < 0 || answer > 2) return { code: 400 };
                const attempt = db.prepare("SELECT attempts,next_at FROM challenge_attempts WHERE customer_id=? AND day=?").get(id, day);
                if (attempt?.next_at > clock()) return { code: 429 };
                if (order(member.get(id), day)[answer] !== curriculum[day - 1].answer) {
                    const attempts = attempt?.next_at ? 1 : (attempt?.attempts ?? 0) + 1;
                    db.prepare(`INSERT INTO challenge_attempts VALUES (?,?,?,?) ON CONFLICT(customer_id,day)
                        DO UPDATE SET attempts=excluded.attempts,next_at=excluded.next_at`)
                        .run(id, day, attempts, attempts >= 3 ? clock() + 600_000 : 0);
                    addEvent(id, "lesson_attempt_failed");
                    return { code: 422 };
                }
                db.prepare("INSERT INTO challenge_progress(customer_id,day,completed_at) VALUES (?,?,?)").run(id, day, clock());
                addEvent(id, "lesson_completed");
                if (day === 5 && db.prepare(`UPDATE challenge_referrals SET qualified_at=? WHERE joined_id=? AND qualified_at IS NULL
                    AND EXISTS (SELECT 1 FROM customers WHERE id=? AND verified=1)`).run(clock(), id, id).changes) addEvent(id, "referral_qualified");
                return { code: 200, state: status(id) };
            }).immediate();
        },
        summary() {
            const count = (sql, ...params) => db.prepare(sql).get(...params).n;
            const participants = count("SELECT count(*) AS n FROM challenge_members");
            const finished = count("SELECT count(*) AS n FROM challenge_progress WHERE day=30");
            return { visits: count("SELECT count(*) AS n FROM challenge_visits"),
                registrations: count(`SELECT count(DISTINCT e.customer_id) AS n FROM challenge_events e JOIN customers c
                    ON c.id=e.customer_id WHERE e.action='campaign_registered' AND c.verified=1`),
                participants, active7Days: count("SELECT count(DISTINCT customer_id) AS n FROM challenge_progress WHERE completed_at >= ?", clock() - 7 * DAY),
                completeRate: participants ? finished / participants : null,
                qualifiedReferrals: count("SELECT count(*) AS n FROM challenge_referrals WHERE qualified_at IS NOT NULL"),
                sources: db.prepare("SELECT source,count(*) AS total FROM challenge_visits GROUP BY source ORDER BY total DESC,source").all(),
                conversionRate: null, attributedRevenue: null };
        }
    };
}

module.exports = { createChallenge };
