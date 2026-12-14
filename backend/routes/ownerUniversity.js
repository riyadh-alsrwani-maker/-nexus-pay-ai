"use strict";

const { randomUUID } = require("node:crypto");
const express = require("express");
const ownerAuth = require("../security/ownerAuth");
const { agentById } = require("../agents/registry");
const { openGrowthStore } = require("../services/growthStore");

const { lessons, lessonPrompt } = require("../services/agentUniversityLessons");
const { assessPaperProgress } = require("../services/marketLab");
const employeeRanks = Object.freeze([
    "AI_TRAINEE", "AI_ASSISTANT", "AI_SPECIALIST", "AI_MANAGER", "AI_DIRECTOR", "AI_EXECUTIVE", "AI_ELITE"
]);
const promotionCriteria = Object.freeze([
    "PERFORMANCE", "ACCURACY", "PRODUCTIVITY", "PROBLEM_SOLVING", "TASK_COMPLETION",
    "SECURITY_COMPLIANCE", "LEARNING_CAPABILITY"
]);
const promotionPolicy = Object.freeze({ minimumCriterion: 80, minimumSecurity: 90, maximumRanksPerProject: 1 });
const responsibilities = Object.freeze({
    evidence_review: { minimumRank: "AI_ASSISTANT", prompt: "Review the quality of fictional supporting evidence and list checks a reviewer should perform." },
    specialist_plan: { minimumRank: "AI_SPECIALIST", prompt: "Draft a solution in your specialty for a fictional organization; specify tests and assumptions." },
    team_review: { minimumRank: "AI_MANAGER", prompt: "Draft a review plan for a fictional team of AI agents. List roles, handoff criteria, and conflicts." },
    portfolio_review: { minimumRank: "AI_DIRECTOR", prompt: "Compare a fictional portfolio of projects using qualitative risk and verification criteria." },
    strategy_review: { minimumRank: "AI_EXECUTIVE", prompt: "Draft a governance strategy for a fictional organization; include oversight and escalation criteria." },
    benchmark_design: { minimumRank: "AI_ELITE", prompt: "Design a reproducible benchmark for a fictional workflow without claiming measured results." }
});
const eligible = (rank, assignment) => employeeRanks.indexOf(rank) >= employeeRanks.indexOf(assignment.minimumRank);
const registryRole = id => typeof id === "string" && agentById.has(id);

function paperReviewEvidence(input) {
    const { indicatorVersion, trials } = input ?? {};
    if (typeof indicatorVersion !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(indicatorVersion) ||
        !Array.isArray(trials) || trials.length !== 2) {
        throw new RangeError("Supply an indicator version and two chronological paper equity trials");
    }
    const [first, second] = trials;
    const reports = trials.map(assessPaperProgress);
    if (Date.parse(first.at(-1).time) >= Date.parse(second[0].time)) {
        throw new RangeError("The confirmation trial must start after the first trial ends");
    }
    return {
        indicatorVersion,
        trials: reports.map((report, index) => ({
            start: trials[index][0].time,
            end: trials[index].at(-1).time,
            ...report
        }))
    };
}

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
    const entry = row => row ? { id: row.id, ...JSON.parse(row.payload), ...(row.createdAt ? { createdAt: row.createdAt } : {}) } : null;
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
        res.json({ environment: "analysis_sandbox", courses: lessons, agents: read(owner, "agent"),
            projects: read(owner, "project").map(project => ({ ...project, execution: runtime.reviewTask(owner, project.taskId) })) });
    });
    router.post("/agents", (req, res) => {
        const { agent, role } = req.body ?? {};
        if (!registryRole(agent) || !["student", "professor"].includes(role)) return res.status(400).json({ message: "Invalid registry role" });
        const result = db.transaction(() => add(req.owner.id, "agent", { agent, role, rank: role === "student" ? "trainee" : "reviewer" }, agent)).immediate();
        return result ? res.status(201).json(result) : res.status(409).json({ message: "Agent already enrolled" });
    });
    router.get("/promotions", (req, res) => {
        const owner = req.owner.id;
        res.json({
            ranks: employeeRanks, criteria: promotionCriteria, policy: promotionPolicy,
            agents: read(owner, "agent").filter(agent => agent.role === "student").map(agent => ({
                agent: agent.agent, role: agent.role, rank: agent.employeeRank ?? employeeRanks[0],
                responsibilities: Object.entries(responsibilities)
                    .filter(([, assignment]) => eligible(agent.employeeRank ?? employeeRanks[0], assignment))
                    .map(([id]) => id)
            })),
            salary: { enabled: false, monthlySalary: 0, financialWages: false },
            assignments: read(owner, "responsibility").map(item => ({ ...item, execution: runtime.reviewTask(owner, item.id) })),
            history: read(owner, "promotion_evidence")
        });
    });
    router.post("/promotions/assignments", (req, res, next) => {
        const owner = req.owner.id;
        const { agent, responsibility, approved } = req.body ?? {};
        if (!registryRole(agent) || typeof responsibility !== "string" || !Object.hasOwn(responsibilities, responsibility) || approved !== true ||
            Object.keys(req.body).length !== 3) return res.status(400).json({ message: "Explicit approval for a listed responsibility is required" });
        const definition = responsibilities[responsibility];
        const assignment = db.transaction(() => {
            const employee = entry(byKey.get(owner, "university_agent", agent));
            if (employee?.role !== "student" || !eligible(employee.employeeRank ?? employeeRanks[0], definition)) return null;
            const key = JSON.stringify([agent, responsibility]);
            return entry(byKey.get(owner, "university_responsibility", key)) ??
                add(owner, "responsibility", { agent, responsibility, authorizedRank: employee.employeeRank }, key);
        }).immediate();
        if (!assignment) return res.status(403).json({ message: "This rank does not qualify for the responsibility" });
        if (runtime.reviewTask(owner, assignment.id)?.status === "failed") {
            return res.status(409).json({ message: "The approved responsibility exhausted its retries", taskId: assignment.id });
        }
        try {
            const taskId = runtime.enqueueTraining(owner, agent, "Finish this authorized read-only exercise. Return a written draft only. " +
                "Do not use private data, external actions, or commands. " + definition.prompt, assignment.id);
            return taskId ? res.status(202).json({ ...assignment, taskId }) :
                res.status(503).json({ message: "Authenticated local model is unavailable. The approved assignment can be retried." });
        } catch (error) { return next(error); }
    });
    router.post("/promotions/evidence", (req, res) => {
        const owner = req.owner.id;
        const { projectId, scores } = req.body ?? {};
        if (Object.keys(req.body ?? {}).length !== 2 || typeof projectId !== "string" ||
            !scores || typeof scores !== "object" || Array.isArray(scores) ||
            Object.keys(scores).length !== promotionCriteria.length ||
            !promotionCriteria.every(key => Object.hasOwn(scores, key) && Number.isInteger(scores[key]) && scores[key] >= 0 && scores[key] <= 100)) {
            return res.status(400).json({ message: "Supply an approved project ID and one integer score (0–100) per criterion" });
        }
        const result = db.transaction(() => {
            const project = entry(byId.get(owner, "university_project", projectId));
            if (!project) return { code: 404, message: "Project not found" };
            if (project.status !== "approved" || !project.taskId) return { code: 409, message: "An approved completed project is required" };
            const student = entry(byKey.get(owner, "university_agent", project.student));
            if (student?.role !== "student") return { code: 409, message: "An enrolled student is required" };
            const fromRank = student.employeeRank ?? employeeRanks[0];
            const rankIndex = employeeRanks.indexOf(fromRank);
            if (rankIndex < 0) return { code: 409, message: "Employee rank is invalid" };
            const qualified = scores.SECURITY_COMPLIANCE >= promotionPolicy.minimumSecurity &&
                promotionCriteria.every(key => scores[key] >= promotionPolicy.minimumCriterion);
            const toRank = qualified && rankIndex < employeeRanks.length - 1 ? employeeRanks[rankIndex + 1] : fromRank;
            const promoted = toRank !== fromRank;
            const evidence = add(owner, "promotion_evidence", {
                agent: student.agent, projectId, scores, fromRank, toRank, promoted
            }, projectId);
            if (!evidence) return { code: 409, message: "This project already has promotion evidence" };
            if (promoted) {
                const { id, ...studentData } = student;
                replace.run(JSON.stringify({ ...studentData, employeeRank: toRank }), id, owner);
                event.run(owner, "university_employee_promoted", evidence.id, stamp());
            }
            return { code: 201, data: { agent: student.agent, rank: toRank, promoted, evidenceId: evidence.id } };
        }).immediate();
        return res.status(result.code).json(result.data ?? { message: result.message });
    });
    router.post("/projects", (req, res) => {
        const owner = req.owner.id;
        const { student, professor, course } = req.body ?? {};
        if (!registryRole(student) || !registryRole(professor) || student === professor || !Object.hasOwn(lessons, course ?? "")) {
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
        const taskId = runtime.enqueueTraining(owner, student, lessonPrompt(lessons[course]), id);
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
        const { professor, approved, paperEvidence } = req.body ?? {};
        if (typeof approved !== "boolean" || !registryRole(professor)) return res.sendStatus(400);
        const result = db.transaction(() => {
            const project = entry(byId.get(owner, "university_project", req.params.id));
            if (!project) return { code: 404 };
            if (project.professor !== professor || project.student === professor) return { code: 403 };
            if (project.status !== "assigned" || runtime.reviewTask(owner, project.taskId)?.status !== "completed") return { code: 409 };
            const { id, ...data } = project;
            if (approved && project.course === "paper_progression") {
                try { data.paperReview = paperReviewEvidence(paperEvidence); }
                catch (error) {
                    if (!(error instanceof RangeError)) throw error;
                    return { code: 422, message: error.message };
                }
            }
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
            const { id, ...studentData } = student;
            const updated = { ...studentData, rank: "graduate" };
            replace.run(JSON.stringify(updated), id, owner);
            event.run(owner, "university_graduated", project.id, stamp());
            return updated;
        }).immediate();
        return result ? res.json(result) : res.status(409).json({ message: "An approved practical project is required" });
    });
    return router;
}

module.exports = { createUniversityRouter };
