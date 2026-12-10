"use strict";

const express = require("express");
const db = require("../database/db");
const ownerAuth = require("../security/ownerAuth");
const { fetchOwnerFinances, fetchOwnerInvestments } = require("../services/ownerFinances");
const { readInvestmentLinks, reconcileInvestment } = require("../services/investmentReconciliation");
const { listWallets } = require("../services/ownerWallets");
const { renderOwnerDashboard } = require("../services/ownerDashboardView");

const router = express.Router();
router.use(ownerAuth);

router.get("/", (req, res) => {
    const account = db.prepare(`
        SELECT id, email, role, account_status AS accountStatus, created_at AS createdAt
        FROM users WHERE id = ?
    `).get(req.owner.id);
    const owner = { ...account, username: req.owner.username, roles: req.owner.roles };
    const approvals = db.prepare(`
        SELECT id, operation_type AS operationType, amount_atoms AS amountAtoms, asset_code AS asset,
            operation_details AS operationDetails, approval_status AS status, reviewed_at AS reviewedAt,
            created_at AS createdAt
        FROM approval_requests WHERE requested_by = ?
        ORDER BY id DESC LIMIT 100
    `).all(owner.id);
    const { status: investmentLinkStatus, links } = readInvestmentLinks(process.env.NEXUS_OWNER_INVESTMENT_LINKS_PATH);
    const investments = fetchOwnerInvestments(db, owner.id).map(position => {
        const reconciliation = reconcileInvestment(db, owner.id, position, links.get(position.id));
        return { ...position, reconciliation, postedTransactionLinked: reconciliation.status === "principal_matched" };
    });
    const data = { owner, wallets: listWallets(), finances: fetchOwnerFinances(db, owner.id),
        investments, investmentLinkStatus, approvals };

    res.vary("Accept");
    if (req.accepts(["json", "html"]) === "html")
        return res.type("html").send(renderOwnerDashboard(data));
    return res.status(200).json({ success: true, message: "Owner authentication successful", ...data });
});

const reviewApproval = db.transaction((requestId, ownerId, decision) => {
    const request = db.prepare("SELECT approval_status FROM approval_requests WHERE id = ? AND requested_by = ?")
        .get(requestId, ownerId);
    if (!request) return 404;
    if (request.approval_status !== "pending") return 409;
    const updated = db.prepare(`
        UPDATE approval_requests SET approval_status = ?, reviewed_by = ?, reviewed_at = ?
        WHERE id = ? AND requested_by = ? AND approval_status = 'pending'
    `).run(decision, ownerId, new Date().toISOString(), requestId, ownerId);
    if (updated.changes !== 1) return 409;
    db.prepare(`
        INSERT INTO audit_logs (user_id, action, resource_type, resource_id)
        VALUES (?, ?, 'financial_approval', ?)
    `).run(ownerId, decision, String(requestId));
    return 200;
});

router.post("/approvals/:id", (req, res) => {
    const id = Number(req.params.id);
    const { decision } = req.body || {};
    if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id) || !["approved", "rejected"].includes(decision))
        return res.status(400).json({ success: false, message: "A valid approval ID and decision are required" });
    const status = reviewApproval.immediate(id, req.owner.id, decision);
    if (status === 404) return res.status(404).json({ success: false, message: "Approval request not found" });
    if (status === 409) return res.status(409).json({ success: false, message: "Approval request has already been reviewed" });
    return res.status(200).json({ success: true, id, status: decision });
});

module.exports = router;
