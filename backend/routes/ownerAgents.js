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
if (process.env.NEXUS_AI_QUEUE_PATH) {
    try {
        const queuePath = canonicalPath(process.env.NEXUS_AI_QUEUE_PATH);
        const ledgerPath = canonicalPath(db.name);
        if (process.platform === "win32" ? queuePath.toLowerCase() === ledgerPath.toLowerCase() : queuePath === ledgerPath) {
            throw new Error("Queue requires its own SQLite file");
        }
        if (fs.existsSync(queuePath) && fs.statSync(queuePath).nlink > 1) throw new Error("Linked queue path");
        queue = openAgentQueue(queuePath);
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
    providers = createProviders();
} catch (error) {
    console.error(error.message);
}
const orchestrator = createOrchestrator({
    queue, providers,
    activeOwnerId: () => activeOwner.get(Number(otpChannelEnabled(preferredOtpChannel())))?.id,
    remoteEnabled: process.env.NEXUS_AI_REMOTE_ENABLED === "true"
});
const router = express.Router();
router.use(ownerAuth);

router.get("/", (req, res) => res.json(orchestrator.status(req.owner.id)));
router.post("/tasks", (req, res) => {
    const { status, ...body } = orchestrator.submit(req.owner.id, req.body);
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

router.closeAgentQueue = () => orchestrator.close();
module.exports = router;
