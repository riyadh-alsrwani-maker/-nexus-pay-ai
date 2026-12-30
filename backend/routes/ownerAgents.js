"use strict";

const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const db = require("../database/db");
const ownerAuth = require("../security/ownerAuth");
const { otpChannelEnabled, preferredOtpChannel } = require("../security/ownerSmsAuth");
const { openAgentQueue } = require("../agents/queue");
const { createProviders } = require("../agents/providers");
const { agentById } = require("../agents/registry");
const { createOrchestrator } = require("../agents/orchestrator");
const { createMaster } = require("../agents/master");
const { describeEngineProfiles } = require("../agents/engineProfiles");
const { buildAgentCollaborationGraph } = require("../services/agentCollaboration");
const { createKnowledgeRadar } = require("../services/knowledgeRadar");
const { readResearchSources } = require("../services/researchSources");
const { createExecutiveBrain } = require("../agents/executiveBrain");
const { publicMarketEvidence } = require("./ownerRevenue");

function canonicalPath(filename) {
    const resolved = path.resolve(filename);
    try {
        return fs.realpathSync(resolved);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return path.join(fs.realpathSync(path.dirname(resolved)), path.basename(resolved));
    }
}

let queue;
if (process.env.NEXUS_AI_QUEUE_PATH && process.env.NEXUS_LOCAL_QUEUE_MAINTENANCE !== "true") {
    try {
        const queuePath = canonicalPath(process.env.NEXUS_AI_QUEUE_PATH);
        const ledgerPath = canonicalPath(db.name);
        if (process.platform === "win32" ? queuePath.toLowerCase() === ledgerPath.toLowerCase() : queuePath === ledgerPath) {
            throw new Error("Queue requires its own SQLite file");
        }
        if (fs.existsSync(queuePath) && fs.statSync(queuePath).nlink > 1) throw new Error("Linked queue path");
        const key = process.env.NEXUS_AI_AUDIT_KEY || process.env.MFA_ENCRYPTION_KEY;
        const checkpointPath = process.env.NEXUS_AI_AUDIT_CHECKPOINT_PATH;
        const checkpoint = checkpointPath ? JSON.parse(fs.readFileSync(checkpointPath, "utf8")) : undefined;
        // Longer than the slowest model call (180 s), or a finished result would be dropped and the task billed again.
        queue = openAgentQueue(queuePath, { checkpoint, leaseMs: 240_000,
            auditKey: /^[a-f0-9]{64}$/i.test(key ?? "") ? Buffer.from(key, "hex") : undefined });
    } catch {
        console.error("Agent queue unavailable. Check its dedicated SQLite path.");
    }
}
const activeOwner = db.prepare(`SELECT u.id FROM users u WHERE u.role = 'owner' AND u.account_status = 'active'
    AND (u.mfa_enabled = 1 OR (? AND EXISTS (
        SELECT 1 FROM audit_logs a WHERE a.user_id = u.id
        AND a.resource_type IN ('owner_sms_session','owner_email_session')
        AND a.action IN ('owner_sms_login_verified','owner_email_login_verified')
    ))) ORDER BY u.id LIMIT 1`);
let providers = {};
try {
    const remoteLimit = Number(process.env.NEXUS_AI_REMOTE_DAILY_REQUEST_LIMIT ?? 0);
    providers = createProviders({
        onInvalid: name => console.error("Invalid AI provider configuration: " + name),
        reserveRequest: (name, day) => name === "local"
            ? !queue || queue.reserveRequest(name, day, Number.MAX_SAFE_INTEGER)
            : queue?.reserveRequest(name, day, remoteLimit) ?? false,
        releaseRequest: (name, day) => queue?.releaseRequest(name, day),
        recordUsage: (name, day, usage) => queue?.recordUsage(name, day, usage)
    });
} catch (error) {
    console.error(error.message);
}
const activeOwnerId = () => activeOwner.get(Number(otpChannelEnabled(preferredOtpChannel())))?.id;
const orchestrator = createOrchestrator({
    queue, providers,
    activeOwnerId,
    remoteEnabled: process.env.NEXUS_AI_REMOTE_ENABLED === "true",
    localFallback: process.env.NEXUS_AI_LOCAL_FALLBACK === "true"
});
const databaseProbe = db.prepare("SELECT 1");
const knowledgeRadar = createKnowledgeRadar({ enabled: process.env.NEXUS_AI_RESEARCH_RADAR === "true", read: readResearchSources });
const master = createMaster({ orchestrator, activeOwnerId, store: queue, publicMarketEvidence, knowledgeRadar, provider: () => automationProvider(), serviceStatus: () => ({
    database: databaseProbe.get() ? "reachable" : "failed",
    queue: queue ? "available" : "unconfigured",
    resend: otpChannelEnabled("email") ? "configured" : "unconfigured",
    sms: otpChannelEnabled("sms") ? "configured" : "unconfigured"
}) });
const auditControl = db.prepare("INSERT INTO audit_logs (user_id, action, resource_type, details) VALUES (?, ?, ?, ?)");
const brain = createExecutiveBrain({ orchestrator, master });
const router = express.Router();
router.use(ownerAuth);

const collaboration = buildAgentCollaborationGraph();
router.get("/", (req, res) => {
    const status = brain.status(req.owner.id);
    res.json({ ...status, engines: describeEngineProfiles(status), collaboration });
});
router.get("/research", (_req, res) => res.json({ topics: knowledgeRadar.status() }));
router.post("/research/refresh", async (_req, res, next) => {
    if (!knowledgeRadar.enabled) return res.status(503).json({ message: "Research radar is disabled" });
    try {
        await knowledgeRadar.refreshAll();
        return res.json({ topics: knowledgeRadar.status() });
    } catch (error) { return next(error); }
});
router.get("/control", (req, res) => res.json(master.status(req.owner.id)));
router.get("/control/usage", (_req, res) => {
    const day = new Date().toISOString().slice(0, 10);
    return res.json({ day, providers: queue?.dailyUsage(day) ?? [], billedCostAvailable: false });
});
router.get("/control/audit-checkpoint", (_req, res) => {
    if (!queue) return res.status(503).json({ message: "Agent queue unavailable" });
    return res.json({ checkpoint: queue.auditCheckpoint() });
});
router.post("/control", async (req, res, next) => {
    try {
        const { status, ...body } = await brain.command(req.owner.id, req.body);
        if (status < 300) auditControl.run(req.owner.id, "owner_agent_control", "agent_control",
            JSON.stringify({ command: req.body.command, agent: req.body.agent ?? null }));
        return res.status(status).json(body);
    } catch (error) {
        next(error);
    }
});
router.post("/tasks", (req, res) => {
    const { status, ...body } = brain.dispatch(req.owner.id, req.body);
    res.status(status).json(body);
});
router.post("/providers/:provider/test", async (req, res, next) => {
    try {
        const { status, ...body } = await orchestrator.probe(req.params.provider);
        res.status(status).json(body);
    } catch (error) {
        next(error);
    }
});

// Automatic work (daily brief, opportunity hunter, start-all) runs on the local model, or on a cloud model only
// when the owner names it in NEXUS_AI_AUTOMATION_PROVIDER and has enabled remote AI.
const cloudAutomation = ["anthropic", "openai", "google"];
function automationProvider() {
    const name = process.env.NEXUS_AI_AUTOMATION_PROVIDER;
    if (cloudAutomation.includes(name) && process.env.NEXUS_AI_REMOTE_ENABLED === "true" && providers[name]) return name;
    return providers.local?.authenticated ? "local" : null;
}
router.runOpportunityHunter = async (ownerId, input) => {
    const provider = automationProvider();
    if (!provider) {
        return { status: 503, message: "لا يوجد نموذج ذكاء اصطناعي مفعّل للأتمتة (محلي أو سحابي)." };
    }
    if (provider !== "local") {
        return brain.dispatch(ownerId, { agent: "OPPORTUNITY_SCOUT", provider, input }, { uniqueActiveAgent: true });
    }
    const health = orchestrator.status(ownerId).providers.find(provider => provider.name === "local");
    const age = Date.now() - Date.parse(health?.checkedAt);
    if (health?.status !== "connected" || !(age >= 0 && age < 300_000)) {
        const probe = await orchestrator.probe("local");
        if (probe.provider?.status !== "connected") {
            return { status: 503, message: "تعذّر التحقق من اتصال النموذج المحلي." };
        }
    }
    return brain.dispatch(ownerId, { agent: "OPPORTUNITY_SCOUT", provider: "local", input },
        { uniqueActiveAgent: true });
};

router.closeAgentQueue = () => {
    brain.close();
};
router.growthRuntime = {
    activeOwnerId,
    available: () => Boolean(automationProvider()),
    enqueue(ownerId, input, taskId) {
        const provider = automationProvider();
        if (!provider || ownerId !== activeOwnerId()) return null;
        const agent = provider === "local" ? "MARKETING" : "OPPORTUNITY_SCOUT";
        const result = brain.dispatch(ownerId, { agent, provider, input }, taskId ? { taskId } : undefined);
        return result.status === 202 ? result.task.id : null;
    },
    history(ownerId, taskId) {
        const task = queue?.get(ownerId, taskId);
        if (!task || !["MARKETING", "OPPORTUNITY_SCOUT"].includes(task.input.agent)) return null;
        return { status: task.status, text: task.result?.text ?? null };
    }
};
// Reseller autopilot: live research needs Claude's web search, so it runs only on an owner-enabled Anthropic provider.
router.autopilotRuntime = {
    activeOwnerId,
    ready: () => Boolean(queue && providers.anthropic && process.env.NEXUS_AI_REMOTE_ENABLED === "true"),
    submit(ownerId, agent, input, options) {
        if (ownerId !== activeOwnerId()) return null;
        const result = orchestrator.submit(ownerId, { agent, provider: "anthropic", input }, options);
        return result.status === 202 ? result.task.id : null;
    },
    result(ownerId, id) {
        const task = queue?.get(ownerId, id);
        return task && { status: task.status, text: task.result?.text, error: task.error };
    }
};
// Trading academy: questions go to the professor agent on the owner's automation model, without web search or tools.
router.professorRuntime = {
    activeOwnerId,
    ready: () => Boolean(queue && automationProvider()),
    submit(ownerId, agent, input) {
        const provider = automationProvider();
        if (!provider || ownerId !== activeOwnerId()) return null;
        const result = orchestrator.submit(ownerId, { agent, provider, input });
        return result.status === 202 ? result.task.id : null;
    },
    result(ownerId, id) {
        const task = queue?.get(ownerId, id);
        return task?.input.agent === "TRADING_PROFESSOR" ? { status: task.status, text: task.result?.text } : null;
    }
};
// Arena: one player asks the screening agent to choose from a table of numbers. Imaginary money only.
router.arenaRuntime = {
    ...router.professorRuntime,
    submit: (ownerId, input) => router.professorRuntime.submit(ownerId, "MARKET_SCREENER", input),
    result(ownerId, id) {
        const task = id && queue?.get(ownerId, id);
        return task && task.input.agent === "MARKET_SCREENER" ? { status: task.status, text: task.result?.text } : null;
    }
};
// Ad team: captions come from the content agent on the same automation model. Drafts only; posting is a separate, approved step.
router.adRuntime = {
    ...router.professorRuntime,
    submit: (ownerId, input) => router.professorRuntime.submit(ownerId, "CONTENT_CREATOR", input),
    result(ownerId, id) {
        const task = id && queue?.get(ownerId, id);
        return task && task.input.agent === "CONTENT_CREATOR" ? { status: task.status, text: task.result?.text } : null;
    }
};
// Chief executive: plans on the owner's automation model; its researchers may search the web where that model can.
router.ceoRuntime = {
    ...router.professorRuntime,
    submit(ownerId, agent, input, options) {
        const provider = automationProvider();
        if (!provider || ownerId !== activeOwnerId()) return null;
        const result = orchestrator.submit(ownerId, { agent, provider, input }, options);
        return result.status === 202 ? result.task.id : null;
    },
    result(ownerId, id) {
        const task = id && queue?.get(ownerId, id);
        return task ? { status: task.status, text: task.result?.text } : null;
    }
};
// System check: what the queue, the model and each agent last did.
router.checkRuntime = {
    status: ownerId => ({ ...orchestrator.status(ownerId), pausedAgents: master.status(ownerId).pausedAgents }),
    model() {
        const provider = automationProvider(), today = queue?.dailyUsage(new Date().toISOString().slice(0, 10)) ?? [];
        return { provider, used: today.find(row => row.provider === provider)?.requests ?? 0, limit: Number(process.env.NEXUS_AI_REMOTE_DAILY_REQUEST_LIMIT ?? 0) };
    },
    probe: name => orchestrator.probe(name)
};
module.exports = router;
