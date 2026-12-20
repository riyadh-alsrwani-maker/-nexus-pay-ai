"use strict";

const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const db = require("../database/db");
const ownerAuth = require("../security/ownerAuth");
const { otpChannelEnabled, preferredOtpChannel } = require("../security/ownerSmsAuth");
const { openAgentQueue } = require("../agents/queue");
const { createProviders } = require("../agents/providers");
const { createOrchestrator } = require("../agents/orchestrator");
const { createMaster } = require("../agents/master");
const { describeEngineProfiles } = require("../agents/engineProfiles");
const { buildAgentCollaborationGraph } = require("../services/agentCollaboration");
const { createKnowledgeRadar } = require("../services/knowledgeRadar");
const { readResearchSources } = require("../services/researchSources");
const { createExecutiveBrain } = require("../agents/executiveBrain");
const { analyzeCandles } = require("../services/quantAnalysis");
const { analyzeTechnicals } = require("../services/indicators");
const { runAgentBacktest } = require("../services/agentBacktest");
const { currentRegime } = require("../services/regimeHmm");
const tradingSkills = require("../services/tradingSkills");
const { createBrokerBridge, proposeFromCandles } = require("../services/brokerBridge");
const brokerBridge = createBrokerBridge(db);
const { fetchKlines, marketDataEnabled, UpstreamError } = require("../services/binanceMarketData");
const { runMarketLab } = require("../services/marketLab");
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
        queue = openAgentQueue(queuePath, { checkpoint,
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
const master = createMaster({ orchestrator, activeOwnerId, store: queue, publicMarketEvidence, knowledgeRadar, serviceStatus: () => ({
    database: databaseProbe.get() ? "reachable" : "failed",
    queue: queue ? "available" : "unconfigured",
    resend: otpChannelEnabled("email") ? "configured" : "unconfigured",
    sms: otpChannelEnabled("sms") ? "configured" : "unconfigured"
}) });
const auditControl = db.prepare("INSERT INTO audit_logs (user_id, action, resource_type, details) VALUES (?, ?, ?, ?)");
const brain = createExecutiveBrain({ orchestrator, master });
const router = express.Router();
router.use(ownerAuth);
const { createPaperResearchDesk } = require("./ownerPaperResearch");
const paperResearch = createPaperResearchDesk({ db, activeOwnerId, async verifyLocal(ownerId) {
    if (!providers.local?.authenticated) return false;
    const current = orchestrator.status(ownerId).providers.find(provider => provider.name === "local");
    const age = Date.now() - Date.parse(current?.checkedAt);
    if (current?.status === "connected" && age >= 0 && age < 300_000) return true;
    const probe = await orchestrator.probe("local");
    return probe.status === 200 && probe.provider?.status === "connected";
}, dispatch(ownerId, input, scheduleDay) {
    if (!providers.local?.authenticated) return null;
    return orchestrator.submit(ownerId, { agent: "MARKET_PAPER_RESEARCH", provider: "local", input },
        { scheduleDay, uniqueActiveAgent: true });
} });
router.use("/paper-research", paperResearch);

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
router.post("/control/market-lab", (req, res) => {
    try {
        return res.json(runMarketLab(req.body));
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return res.status(400).json({ message: error.message });
    }
});
router.post("/control/quant", (req, res) => {
    try {
        return res.json(analyzeCandles(req.body?.candles, req.body?.scenario));
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return res.status(400).json({ message: error.message });
    }
});
router.post("/control/technicals", (req, res) => {
    try {
        const candles = req.body?.candles;
        return res.json({ ...analyzeTechnicals(candles), hmm: currentRegime(candles) });
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return res.status(400).json({ message: error.message });
    }
});
router.get("/control/market-data", async (req, res, next) => {
    if (!marketDataEnabled()) return res.status(503).json({ message: "Live market data is disabled (NEXUS_MARKET_DATA_ENABLED)." });
    try {
        const data = await fetchKlines({ symbol: req.query.symbol, interval: req.query.interval || "1h" });
        return res.json({ ...data, analysis: { ...analyzeTechnicals(data.candles), hmm: currentRegime(data.candles) } });
    } catch (error) {
        if (error instanceof RangeError) return res.status(400).json({ message: error.message });
        if (error instanceof UpstreamError) return res.status(502).json({ message: error.message });
        return next(error);
    }
});
// Broker bridge (approval-only): propose from the latest closed daily gold candle, owner approves, MT5 EA executes.
router.get("/control/broker", async (req, res) => res.json(await brokerBridge.sync(req.owner.id)));
router.post("/control/broker/propose", express.json({ limit: "2kb" }), async (req, res, next) => {
    if (!marketDataEnabled()) return res.status(503).json({ message: "Live market data is disabled (NEXUS_MARKET_DATA_ENABLED)." });
    try {
        const { candles } = await fetchKlines({ symbol: "PAXGUSDT", interval: "1d", limit: 400 });
        const proposal = proposeFromCandles(candles, req.body?.agent);
        const result = brokerBridge.propose(req.owner.id, proposal, req.body?.venue === "mt5" ? "mt5" : "binance");
        auditControl.run(req.owner.id, result.created ? "broker_ticket_proposed" : "broker_no_trade", "broker_bridge",
            JSON.stringify({ agent: proposal.agent, side: proposal.side ?? null, reason: proposal.reason ?? null }));
        return res.json(result);
    } catch (error) {
        if (error instanceof RangeError) return res.status(400).json({ message: error.message });
        if (error instanceof UpstreamError) return res.status(502).json({ message: error.message });
        return next(error);
    }
});
router.post("/control/broker/tickets/:id/:decision", express.json({ limit: "1kb" }), async (req, res) => {
    const decision = req.params.decision;
    if (!["approve", "reject"].includes(decision)) return res.status(404).json({ message: "Unknown decision" });
    try {
        const ticket = await brokerBridge.decide(req.owner.id, req.params.id, decision, req.body?.confirm);
        if (!ticket) return res.status(404).json({ message: "Ticket not found" });
        auditControl.run(req.owner.id, "broker_ticket_" + decision, "broker_bridge", JSON.stringify({ id: ticket.id, side: ticket.side }));
        return res.json({ ticket });
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return res.status(400).json({ message: error.message });
    }
});
router.get("/control/trading-skills", (req, res) => res.json({ skills: tradingSkills.catalog() }));
// Demo account: each trading agent trades paper money on the same history.
router.post("/control/agent-backtest", (req, res) => {
    try {
        return res.json(runAgentBacktest(req.body?.candles, req.body?.options));
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return res.status(400).json({ message: error.message });
    }
});
router.get("/control/agent-backtest", async (req, res, next) => {
    if (!marketDataEnabled()) return res.status(503).json({ message: "Live market data is disabled (NEXUS_MARKET_DATA_ENABLED)." });
    try {
        const data = await fetchKlines({ symbol: req.query.symbol, interval: req.query.interval || "1h", limit: 999 });
        const options = {};
        if (req.query.startingBalance !== undefined) options.startingBalance = Number(req.query.startingBalance);
        if (req.query.riskPerTrade !== undefined) options.riskPerTrade = Number(req.query.riskPerTrade);
        if (req.query.allowShort !== undefined) options.allowShort = req.query.allowShort === "true";
        return res.json({ symbol: data.symbol, interval: data.interval, source: data.source, retrievedAt: data.retrievedAt,
            ...runAgentBacktest(data.candles, options) });
    } catch (error) {
        if (error instanceof RangeError) return res.status(400).json({ message: error.message });
        if (error instanceof UpstreamError) return res.status(502).json({ message: error.message });
        return next(error);
    }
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

router.runOpportunityHunter = async (ownerId, input) => {
    if (!providers.local?.authenticated) {
        return { status: 503, message: "النموذج المحلي الموثّق غير متاح." };
    }
    const health = orchestrator.status(ownerId).providers.find(provider => provider.name === "local");
    const age = Date.now() - Date.parse(health?.checkedAt);
    if (health?.status !== "connected" || !(age >= 0 && age < 300_000)) {
        const probe = await orchestrator.probe("local");
        if (probe.provider?.status !== "connected") {
            return { status: 503, message: "تعذّر التحقق من اتصال النموذج المحلي." };
        }
    }
    return brain.dispatch(ownerId, { agent: "VENTURE_INNOVATION", provider: "local", input },
        { uniqueActiveAgent: true });
};

router.closeAgentQueue = () => {
    paperResearch.closePaperResearch();
    brain.close();
};
router.growthRuntime = {
    activeOwnerId,
    enqueue(ownerId, input, taskId) {
        if (!providers.local?.authenticated || ownerId !== activeOwnerId()) return null;
        const result = brain.dispatch(ownerId, { agent: "MARKETING", provider: "local", input }, taskId ? { taskId } : undefined);
        return result.status === 202 ? result.task.id : null;
    },
    history(ownerId, taskId) {
        const task = queue?.get(ownerId, taskId);
        if (!task || task.input.agent !== "MARKETING") return null;
        return { status: task.status, text: task.result?.text ?? null };
    }
};
router.universityRuntime = {
    enqueueTraining(ownerId, agent, input, taskId) {
        if (ownerId === activeOwnerId() && queue?.get(ownerId, taskId)) return taskId;
        if (!providers.local?.authenticated || ownerId !== activeOwnerId()) return null;
        const result = brain.dispatch(ownerId, { agent, provider: "local", input }, { taskId });
        return result.status === 202 ? result.task.id : null;
    },
    reviewTask(ownerId, taskId) {
        if (!taskId) return null;
        const task = queue?.get(ownerId, taskId);
        return task ? { status: task.status, text: task.result?.text ?? null } : null;
    }
};
router.brokerBridge = brokerBridge;
module.exports = router;
