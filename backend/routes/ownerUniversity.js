"use strict";

const { randomUUID } = require("node:crypto");
const express = require("express");
const ownerAuth = require("../security/ownerAuth");
const { agentById } = require("../agents/registry");
const { openGrowthStore } = require("../services/growthStore");

const subjects = Object.freeze({ evidence: "Evaluate the quality and limits of supplied public evidence.",
    product: "Draft a zero-spend product validation plan.", accessibility: "Write an accessibility test checklist for an Arabic and English interface." });
const registryRole = id => typeof id === "string" && agentById.has(id);

function createUniversityRouter({ path, runtime }) {
    const router = express.Router();
    router.use(ownerAuth);
    let db;
    if (path) {
        try { db = openGrowthStore(path); }
        catch { console.error("University storage unavailable"); }
    }
    router.closeUniversity = () => db?.close();
    if (!db) {
        router.use((_req, res) => res.status(503).json({ message: "University staging storage unavailable" }));
        return router;
    }

    const insert = db.prepare("INSERT OR IGNORE INTO growth_records(id,owner_id,kind,payload,dedup,created_at) VALUES(?,?,?,?,?,?)");
    const event = db.prepare("INSERT INTO growth_events(owner_id,action,resource_id,created_at) VALUES(?,?,?,?)");
    const byKey = db.prepare("SELECT id,payload FROM growth_records WHERE owner_id=? AND kind=? AND dedup=?");
    const byId = db.prepare("SELECT id,payload FROM growth_records WHERE owner_id=? AND kind=? AND id=?");
    const list = db.prepare("SELECT id,payload,created_at AS createdAt FROM growth_records WHERE owner_id=? AND kind=? ORDER BY rowid DESC LIMIT 100");
    const replace = db.prepare("UPDATE growth_records SET payload=? WHERE id=? AND owner_id=?");
    const entry = row => row ? { id: row.id, ...JSON.parse(row.payload) } : null;
    const stamp = () => new Date().toISOString();
    function add(owner, kind, data, key = null) {
        const id = randomUUID();
        if (!insert.run(id, owner, `university_${kind}`, JSON.stringify(data), key, stamp()).changes) return null;
        event.run(owner, `university_${kind}_created`, id, stamp());
        return { id, ...data };
    }
    const read = (owner, kind) => list.all(owner, `university_${kind}`).map(entry);

    router.get("/", (req, res) => {
        const owner = req.owner.id;
        res.json({ environment: "analysis_sandbox", courses: subjects, agents: read(owner, "agent"),
            projects: read(owner, "project").map(project => ({ ...project, execution: runtime.reviewTask(owner, project.taskId) })) });
    });
    router.post("/agents", (req, res) => {
        const { agent, role } = req.body ?? {};
        if (!registryRole(agent) || !["student", "professor"].includes(role)) return res.status(400).json({ message: "Invalid registry role" });
        const result = db.transaction(() => add(req.owner.id, "agent", { agent, role, rank: role === "student" ? "trainee" : "reviewer" }, agent)).immediate();
        return result ? res.status(201).json(result) : res.status(409).json({ message: "Agent already enrolled" });
    });
    router.post("/projects", (req, res) => {
        const owner = req.owner.id;
        const { student, professor, course } = req.body ?? {};
        if (!registryRole(student) || !registryRole(professor) || student === professor || !Object.hasOwn(subjects, course ?? "")) {
            return res.status(400).json({ message: "Distinct enrolled student and professor and a course are required" });
        }
        const created = db.transaction(() => {
            if (entry(byKey.get(owner, "university_agent", student))?.role !== "student" ||
                entry(byKey.get(owner, "university_agent", professor))?.role !== "professor") return { code: 422 };
            const key = JSON.stringify([student, course]);
            const existing = entry(byKey.get(owner, "university_project", key));
            if (existing && (!["dispatch_pending", "dispatch_unavailable"].includes(existing.status) || existing.professor !== professor)) return { code: 409 };
            if (existing) {
                const { id, ...data } = existing;
                data.status = "dispatch_pending";
                replace.run(JSON.stringify(data), id, owner);
                return { code: 201, data: { id, ...data } };
            }
            return { code: 201, data: add(owner, "project", { student, professor, course, taskId: null, status: "dispatch_pending" }, key) };
        }).immediate();
        if (!created.data) return res.status(created.code).json({ message: "Project could not be assigned" });
        const { id, ...data } = created.data;
        const taskId = runtime.enqueueTraining(owner, student, `Academic sandbox exercise. ${subjects[course]} Return a written proposal only, with a verification plan. No changes, commands or external actions.`, id);
        data.taskId = taskId;
        data.status = taskId ? "assigned" : "dispatch_unavailable";
        db.transaction(() => {
            const current = entry(byId.get(owner, "university_project", id));
            if (!["dispatch_pending", "dispatch_unavailable"].includes(current?.status) || current.status === data.status) return;
            replace.run(JSON.stringify(data), id, owner);
            event.run(owner, `university_${data.status}`, id, stamp());
        }).immediate();
        return res.status(taskId ? 201 : 503).json({ id, ...data });
    });
    router.post("/projects/:id/review", (req, res) => {
        const owner = req.owner.id;
        const { professor, approved } = req.body ?? {};
        if (typeof approved !== "boolean" || !registryRole(professor)) return res.sendStatus(400);
        const result = db.transaction(() => {
            const project = entry(byId.get(owner, "university_project", req.params.id));
            if (!project) return { code: 404 };
            if (project.professor !== professor || project.student === professor) return { code: 403 };
            if (project.status !== "assigned" || runtime.reviewTask(owner, project.taskId)?.status !== "completed") return { code: 409 };
            const { id, ...data } = project;
            data.status = approved ? "approved" : "rejected";
            replace.run(JSON.stringify(data), id, owner);
            event.run(owner, approved ? "university_project_approved" : "university_project_rejected", id, stamp());
            return { code: 200, data: { id, ...data } };
        }).immediate();
        return res.status(result.code).json(result.data ?? { message: "Project review unavailable" });
    });
    router.post("/graduate", (req, res) => {
        const owner = req.owner.id;
        const { projectId } = req.body ?? {};
        if (typeof projectId !== "string") return res.sendStatus(400);
        const result = db.transaction(() => {
            const project = entry(byId.get(owner, "university_project", projectId));
            if (!project || project.status !== "approved") return null;
            const student = entry(byKey.get(owner, "university_agent", project.student));
            if (student?.role !== "student" || student.rank !== "trainee") return null;
            const updated = { agent: student.agent, role: student.role, rank: "graduate" };
            replace.run(JSON.stringify(updated), student.id, owner);
            event.run(owner, "university_graduated", project.id, stamp());
            return updated;
        }).immediate();
        return result ? res.json(result) : res.status(409).json({ message: "An approved practical project is required" });
    });
    return router;
}

module.exports = { createUniversityRouter };
