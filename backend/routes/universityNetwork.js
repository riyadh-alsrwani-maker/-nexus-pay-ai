"use strict";
// Not mounted: the university network was retired. Its schema helpers remain for existing customer database migrations.

const { randomUUID } = require("node:crypto");
const express = require("express");

function createUniversityNetworkSchema(db) {
    db.exec(`CREATE TABLE university_students (
        customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
        university TEXT NOT NULL, major TEXT NOT NULL, country TEXT NOT NULL,
        skills TEXT NOT NULL
    );
    CREATE TABLE university_opportunities (
        id TEXT PRIMARY KEY, enterprise_id TEXT NOT NULL REFERENCES enterprises(id),
        title TEXT NOT NULL, brief TEXT NOT NULL, skill TEXT NOT NULL
    );
    CREATE TABLE university_applications (
        opportunity_id TEXT NOT NULL REFERENCES university_opportunities(id),
        customer_id INTEGER NOT NULL REFERENCES university_students(customer_id),
        status TEXT NOT NULL CHECK(status IN ('applied','assigned','submitted','completed')),
        submission TEXT,
        PRIMARY KEY(opportunity_id,customer_id)
    );
    CREATE UNIQUE INDEX university_single_assignment ON university_applications(opportunity_id)
        WHERE status IN ('assigned','submitted','completed');`);
}

const valid = (value, max) => typeof value === "string" && value.length <= max && Boolean(value.trim());

function verifyUniversityNetworkSchema(db) {
    db.prepare("SELECT customer_id,university,major,country,skills FROM university_students LIMIT 0");
    db.prepare("SELECT id,enterprise_id,title,brief,skill FROM university_opportunities LIMIT 0");
    db.prepare("SELECT opportunity_id,customer_id,status,submission FROM university_applications LIMIT 0");
    if (!db.pragma("index_list(university_applications)").some(index =>
        index.name === "university_single_assignment" && index.unique && index.partial)) throw Error("Missing university assignment constraint");
}

function createUniversityNetwork(db, company, record) {
    const router = express.Router();
    if (db.pragma("user_version", { simple: true }) !== 4) {
        router.use((_req, res) => res.status(503).json({ message: "network_unavailable" }));
        return router;
    }
    verifyUniversityNetworkSchema(db);
    const profile = db.prepare("SELECT university,major,country,skills FROM university_students WHERE customer_id=?");
    router.get("/", (req, res) => {
        const student = profile.get(req.customerId);
        const skills = student ? JSON.parse(student.skills) : [];
        const opportunities = student ? db.prepare(`SELECT o.id,o.title,o.brief,o.skill,a.status
            FROM university_opportunities o JOIN enterprises e ON e.id=o.enterprise_id
            LEFT JOIN university_applications a ON a.opportunity_id=o.id AND a.customer_id=?
            WHERE e.status='verified' AND e.founder<>? AND (a.status IS NOT NULL OR NOT EXISTS(
                SELECT 1 FROM university_applications x WHERE x.opportunity_id=o.id AND x.status<>'applied'))
            ORDER BY o.rowid DESC LIMIT 100`).all(req.customerId, req.customerId) : [];
        res.json({ student: student ? { ...student, skills } : null,
            opportunities: opportunities.map(item => ({ ...item, skillMatch: skills.includes(item.skill) }))
                .sort((a, b) => Number(b.skillMatch) - Number(a.skillMatch)),
            completed: student ? db.prepare("SELECT count(*) n FROM university_applications WHERE customer_id=? AND status='completed'").get(req.customerId).n : 0 });
    });
    router.post("/student", (req, res) => {
        const { university, major, country, skills } = req.body ?? {};
        if (![university, major, country].every(value => valid(value, 100)) ||
            !Array.isArray(skills) || skills.length < 1 || skills.length > 12 ||
            !skills.every(value => valid(value, 40))) return res.sendStatus(400);
        db.prepare(`INSERT INTO university_students VALUES(?,?,?,?,?) ON CONFLICT(customer_id) DO UPDATE SET
            university=excluded.university, major=excluded.major, country=excluded.country, skills=excluded.skills`)
            .run(req.customerId, university.trim(), major.trim(), country.trim(),
                JSON.stringify([...new Set(skills.map(skill => skill.trim().toLowerCase()))]));
        return res.sendStatus(204);
    });
    router.post("/opportunities", (req, res) => {
        const { title, brief, skill } = req.body ?? {};
        const tenant = company.get(req.customerId);
        if (tenant?.status !== "verified") return res.sendStatus(403);
        if (!valid(title, 120) || !valid(brief, 1600) || !valid(skill, 40)) return res.sendStatus(400);
        const id = randomUUID();
        db.transaction(() => {
            db.prepare("INSERT INTO university_opportunities VALUES(?,?,?,?,?)")
                .run(id, tenant.id, title.trim(), brief.trim(), skill.trim().toLowerCase());
            record(tenant.id, "customer:" + req.customerId, "university_opportunity_published", id);
        }).immediate();
        return res.status(201).json({ id });
    });
    router.get("/opportunities", (req, res) => {
        const tenant = company.get(req.customerId);
        if (tenant?.status !== "verified") return res.sendStatus(403);
        const opportunities = db.prepare("SELECT id,title,brief,skill FROM university_opportunities WHERE enterprise_id=? ORDER BY rowid DESC LIMIT 100").all(tenant.id);
        const applicants = db.prepare(`SELECT a.customer_id AS candidate,s.university,s.major,s.country,s.skills,a.status,a.submission
            FROM university_applications a JOIN university_students s ON s.customer_id=a.customer_id
            WHERE a.opportunity_id=? ORDER BY a.rowid LIMIT 100`);
        return res.json(opportunities.map(item => ({ ...item, applicants: applicants.all(item.id)
            .map(row => ({ ...row, skills: JSON.parse(row.skills) })) })));
    });
    router.post("/opportunities/:id/:action", (req, res) => {
        const { id, action } = req.params;
        if (!["apply","assign","submit","complete"].includes(action)) return res.sendStatus(404);
        const actor = req.customerId;
        const status = db.transaction(() => {
            const task = db.prepare(`SELECT o.enterprise_id,e.founder FROM university_opportunities o
                JOIN enterprises e ON e.id=o.enterprise_id WHERE o.id=? AND e.status='verified'`).get(id);
            if (!task) return 404;
            let changed;
            if (action === "apply" || action === "submit") {
                if (task.founder === actor || !profile.get(actor)) return 403;
                if (action === "apply") {
                    changed = db.prepare(`INSERT OR IGNORE INTO university_applications(opportunity_id,customer_id,status)
                        SELECT ?,?,'applied' WHERE NOT EXISTS(SELECT 1 FROM university_applications
                        WHERE opportunity_id=? AND status<>'applied')`).run(id, actor, id).changes;
                } else {
                    if (!valid(req.body?.submission, 4000)) return 400;
                    changed = db.prepare(`UPDATE university_applications SET status='submitted', submission=?
                        WHERE opportunity_id=? AND customer_id=? AND status='assigned'`).run(req.body.submission.trim(), id, actor).changes;
                }
            } else {
                if (task.founder !== actor) return 404;
                const candidate = req.body?.candidate;
                if (!Number.isSafeInteger(candidate) || candidate < 1) return 400;
                if (action === "assign" && db.prepare("SELECT 1 FROM university_applications WHERE opportunity_id=? AND status<>'applied'").get(id)) return 409;
                changed = db.prepare("UPDATE university_applications SET status=? WHERE opportunity_id=? AND customer_id=? AND status=?")
                    .run(action === "assign" ? "assigned" : "completed", id, candidate, action === "assign" ? "applied" : "submitted").changes;
            }
            if (!changed) return 409;
            record(task.enterprise_id, "customer:" + actor, "university_" + action, id);
            return 204;
        }).immediate();
        return res.sendStatus(status);
    });
    return router;
}

module.exports = { createUniversityNetwork, createUniversityNetworkSchema, verifyUniversityNetworkSchema };
