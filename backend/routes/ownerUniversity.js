"use strict";

const { randomUUID } = require("node:crypto");
const express = require("express");
const ownerAuth = require("../security/ownerAuth");
const { registry, agentById } = require("../agents/registry");
const { engineProfiles } = require("../agents/engineProfiles");
const { openGrowthStore } = require("../services/growthStore");

const { lessons, lessonPrompt, sharedCourses } = require("../services/agentUniversityLessons");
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
const baseTracks = {
    engineering: { label: "هندسة البرمجيات", executor: "SOFTWARE_DEVELOPMENT", department: "ENGINEERING", courses: ["nexus_engineering", "accessibility", "operations"] },
    finance: { label: "الذكاء المالي", executor: "OWNER_ASSET_MANAGEMENT", department: "FINANCE", courses: ["nexus_finance", "data_quality", "evidence"] },
    research: { label: "أبحاث الأسواق والفرص", executor: "GLOBAL_RESEARCH", department: "RESEARCH", courses: ["research_methods", "product", "evidence"] },
    cybersecurity: { label: "الأمن السيبراني", executor: "DEFENSIVE_CRYPTOGRAPHY", courses: ["security_policy", "operations"], department: "SECURITY" },
    marketing: { label: "التسويق", executor: "CHALLENGE_MARKET_RESEARCH", courses: ["product", "research_methods"], department: "MARKETING" },
    paper_markets: { label: "أبحاث التداول الورقي", executor: "MARKET_PAPER_RESEARCH", courses: ["market_bot", "market_indicators"], department: "PAPER_MARKETS" },
    agent_design: { label: "هندسة الوكلاء", executor: "CENTRAL_ORCHESTRATOR", department: "AGENT_DESIGN", courses: ["nexus_agent_design", "security_policy", "operations"] }
};
const studyByEngine = {
    trading_desk: "paper_markets", markets: "research", opportunities: "research", financial_analysis: "finance", enterprise: "engineering",
    university: "agent_design", ai_research_innovation: "agent_design", software: "engineering",
    growth_marketing: "marketing", defensive_security: "cybersecurity", monitoring: "engineering"
};
const registryTracks = Object.fromEntries(registry.filter(agent => agent.allowedProviders.includes("local")).map(agent => {
    const engine = engineProfiles.find(profile => profile.specialists.includes(agent.id));
    const base = baseTracks[agent.id === "MARKET_PAPER_RESEARCH" ? "paper_markets" : studyByEngine[engine?.id] ?? "agent_design"];
    return ["role_" + agent.id.toLowerCase(), {
        ...base, label: agent.id + " · " + base.label, executor: agent.id
    }];
}));
const trainingTracks = Object.freeze(Object.fromEntries(Object.entries({ ...registryTracks, ...baseTracks })
    .map(([id, track]) => [id, { ...track, courses: [...track.courses, ...sharedCourses] }])));
const firstAssignments = Object.freeze({
    ENGINEERING: "Draft a testable improvement for the NEXUS opportunity dashboard.",
    FINANCE: "Draft a reconciliation checklist using fictional transactions and flag discrepancies.",
    RESEARCH: "Draft a source-backed validation plan for the NEXUS invoice readiness concept.",
    SECURITY: "Draft a defensive privacy and access-control review for the NEXUS reporting workflow.",
    MARKETING: "Draft a zero-cost pilot offer and a way to measure willingness to pay for the NEXUS invoice readiness checker.",
    PAPER_MARKETS: "Draft a paper-only historical scenario with test metrics and explicit assumptions. No orders or financial advice.",
    AGENT_DESIGN: "Draft a benchmark and least-privilege plan for one upcoming NEXUS training agent."
});
const professorId = id => typeof id === "string" && /^NEXUS_PROFESSOR_[A-Z_]+$/.test(id);
const traineeId = id => typeof id === "string" && /^NEXUS_TRAINEE_[A-F0-9]{32}$/.test(id);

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
        res.json({ environment: "analysis_sandbox", courses: lessons, trainingTracks, agents: read(owner, "agent"),
            projects: read(owner, "project").map(project => ({ ...project, execution: runtime.reviewTask(owner, project.taskId),
                placementExecution: project.placement ? runtime.reviewTask(owner, project.placement.taskId) : null })) });
    });
    router.post("/trainees", (req, res) => {
        const { track } = req.body ?? {};
        if (!Object.hasOwn(trainingTracks, track ?? "")) {
            return res.status(400).json({ message: "اختر تخصص الوكيل." });
        }
        const owner = req.owner.id;
        const definition = trainingTracks[track];
        const result = db.transaction(() => {
            if (read(owner, "agent").length >= 99) return null;
            const suffix = randomUUID().replace(/-/g, "").toUpperCase();
            const agent = "NEXUS_TRAINEE_" + suffix;
            const professor = "NEXUS_PROFESSOR_" + track.toUpperCase();
            if (!byKey.get(owner, "university_agent", professor)) {
                add(owner, "agent", { agent: professor, name: "أستاذ " + definition.label, track, role: "professor", rank: "reviewer" }, professor);
            }
            return add(owner, "agent", {
                agent, name: "طالب " + definition.label + " " + suffix.slice(0, 8), track, professor, role: "student", rank: "trainee"
            }, agent);
        }).immediate();
        return result ? res.status(201).json(result) : res.status(409).json({ message: "بلغ سجل الجامعة حد التسجيل." });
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
        const { student, course } = req.body ?? {};
        const enrolment = entry(byKey.get(owner, "university_agent", typeof student === "string" ? student : ""));
        const professor = enrolment?.professor ?? req.body?.professor;
        if ((!registryRole(student) && !traineeId(student)) || (!registryRole(professor) && !professorId(professor)) || student === professor || !Object.hasOwn(lessons, course ?? "")) {
            return res.status(400).json({ message: "Distinct enrolled student and professor and a course are required" });
        }
        const track = enrolment?.track && trainingTracks[enrolment.track];
        if (track && !track.courses.includes(course)) return res.status(422).json({ message: "اختر مقرراً ضمن تخصص الوكيل." });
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
        const taskId = runtime.enqueueTraining(owner, track?.executor ?? student, lessonPrompt(lessons[course], agentById.get(track?.executor ?? student)?.description), id);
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
        if (typeof approved !== "boolean" || (!registryRole(professor) && !professorId(professor))) return res.sendStatus(400);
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
            if (approved) {
                const student = entry(byKey.get(owner, "university_agent", project.student));
                const track = student?.track && trainingTracks[student.track];
                if (student?.professor && student.rank === "trainee" && track?.department) {
                    const { id: studentId, ...profile } = student;
                    const placement = { department: track.department, projectId: id, assignedAt: stamp(), taskId: studentId };
                    replace.run(JSON.stringify({ ...profile, rank: "graduate", placement }), studentId, owner);
                    event.run(owner, "university_graduate_placed", studentId, placement.assignedAt);
                    data.placement = placement;
                    replace.run(JSON.stringify(data), id, owner);
                }
            }
            return { code: 200, data: { id, ...data } };
        }).immediate();
        if (result.data?.placement) {
            const placement = result.data.placement;
            const student = entry(byKey.get(owner, "university_agent", result.data.student));
            try {
                const taskId = runtime.enqueueTraining(owner, trainingTracks[student.track].executor,
                    "First NEXUS graduate assignment. " + firstAssignments[placement.department] +
                    " Written draft only. Use no private data, external actions, production changes, spending, or transactions.", placement.taskId);
                return res.json({ ...result.data, placementQueued: Boolean(taskId) });
            } catch {
                return res.json({ ...result.data, placementQueued: false });
            }
        }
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
