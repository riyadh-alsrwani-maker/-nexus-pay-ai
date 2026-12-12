"use strict";

const express = require("express");
const { createHash } = require("node:crypto");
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

const { bankActions, ownerBankAccount } = require("../services/ownerBank");
function bankFor(ownerId) {
    const email = process.env.NEXUS_OWNER_BANK_EMAIL?.trim().toLowerCase();
    if (!email) return null;
    const owner = db.prepare("SELECT id FROM users WHERE role='owner' AND account_status='active' AND lower(email)=? LIMIT 1").get(email);
    return owner?.id === ownerId ? ownerBankAccount() : null;
}
router.get("/bank", (req, res) => res.json({ account: bankFor(req.owner.id) }));
const recordBankRequest = db.transaction((owner, action, amount, requestId, destination) => {
    const type = "bank_" + action + "_review";
    const previous = db.prepare(`SELECT a.id,a.operation_type AS type,a.amount_atoms AS amount,
        a.operation_details AS details,a.approval_status AS status FROM approval_requests a
        JOIN audit_logs l ON l.resource_id=CAST(a.id AS TEXT) AND l.user_id=a.requested_by
        WHERE a.requested_by=? AND l.action='bank_request_created' AND l.resource_type='financial_approval' AND l.details=? LIMIT 1`)
        .get(owner, requestId);
    if (previous) return previous.type === type && previous.amount === amount && JSON.parse(previous.details).destination === destination
        ? { code: 200, id: previous.id, status: previous.status } : { code: 409, message: "معرّف الطلب مستخدم لبيانات مختلفة." };
    const details = JSON.stringify({ destination, currency: "SAR", execution: "review_only" });
    const { lastInsertRowid: id } = db.prepare(`INSERT INTO approval_requests
        (requested_by,operation_type,amount_atoms,asset_code,operation_details) VALUES (?,?,?,'SAR',?)`)
        .run(owner, type, amount, details);
    db.prepare(`INSERT INTO audit_logs(user_id,action,resource_type,resource_id,details)
        VALUES (?,'bank_request_created','financial_approval',?,?)`).run(owner, String(id), requestId);
    return { code: 201, id, status: "pending" };
});
router.post("/bank/requests", (req, res) => {
    const { action, amount, requestId } = req.body ?? {};
    if (!bankActions.has(action) || typeof amount !== "string" || !/^\d{1,12}(?:\.\d{1,2})?$/.test(amount) ||
        typeof requestId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId))
        return res.status(400).json({ message: "بيانات الطلب البنكي غير صالحة." });
    const account = bankFor(req.owner.id);
    if (!account) return res.status(503).json({ message: "القناة البنكية غير مهيّأة." });
    const [whole, fraction = ""] = amount.split(".");
    const atoms = BigInt(whole + fraction.padEnd(2, "0"));
    if (atoms <= 0n) return res.status(400).json({ message: "أدخل مبلغًا أكبر من صفر." });
    const fingerprint = createHash("sha256").update(account.iban).digest("hex");
    const { code, ...result } = recordBankRequest.immediate(req.owner.id, action, atoms.toString(), requestId.toLowerCase(), fingerprint);
    return res.status(code).json(code < 300 ? { ...result, execution: "review_only" } : result);
});

const recordConversion = db.transaction((ownerId, reqKey, asset, amount, targetAsset, targetNetwork) => {
    const existing = db.prepare(`SELECT a.id, a.amount_atoms AS amount, a.asset_code AS asset, a.operation_details AS details,
        a.approval_status AS status FROM approval_requests a JOIN audit_logs l ON l.resource_id = CAST(a.id AS TEXT)
        WHERE a.requested_by = ? AND a.operation_type = 'profit_conversion_review' AND l.user_id = a.requested_by
        AND l.action = 'profit_conversion_requested' AND l.resource_type = 'financial_approval' AND l.details = ? LIMIT 1`)
        .get(ownerId, reqKey);
    if (existing) {
        const saved = JSON.parse(existing.details);
        return existing.asset === asset && saved.requestedAmount === amount && saved.targetAsset === targetAsset && saved.targetNetwork === targetNetwork
            ? { code: 200, id: existing.id, status: existing.status } : { code: 409, message: "معرّف الطلب مستخدم لبيانات مختلفة." };
    }
    const source = fetchOwnerFinances(db, ownerId).byAsset.find(row => row.asset === asset)?.netProfit;
    const [whole, fraction = ""] = amount.split(".");
    if (!source || fraction.length > source.assetDecimals) return { code: 422, message: "اختر أصلًا له أرباح مسجّلة ومبلغًا بدقة مناسبة." };
    const atoms = BigInt(whole + fraction.padEnd(source.assetDecimals, "0"));
    if (atoms <= 0n || atoms > BigInt(source.amountAtoms)) return { code: 422, message: "المبلغ خارج نطاق صافي الربح المسجّل." };
    const wallets = listWallets().filter(wallet => wallet.registrationStatus === "registered" &&
        wallet.asset === targetAsset && wallet.network === targetNetwork);
    if (wallets.length !== 1) return { code: 422, message: "اختر أصلًا وشبكة مرتبطين بمحفظة مسجّلة واحدة." };
    const destination = createHash("sha256").update(wallets[0].address).digest("hex");
    const details = JSON.stringify({ requestedAmount: amount, assetDecimals: source.assetDecimals, targetAsset, targetNetwork, destination });
    const { lastInsertRowid: id } = db.prepare(`INSERT INTO approval_requests
        (requested_by, operation_type, amount_atoms, asset_code, operation_details)
        VALUES (?, 'profit_conversion_review', ?, ?, ?)`).run(ownerId, atoms.toString(), asset, details);
    db.prepare(`INSERT INTO audit_logs (user_id, action, resource_type, resource_id, details)
        VALUES (?, 'profit_conversion_requested', 'financial_approval', ?, ?)`).run(ownerId, String(id), reqKey);
    return { code: 201, id, status: "pending" };
});

router.post("/profit-conversion", (req, res) => {
    const { sourceAsset, amount, targetAsset, targetNetwork, requestId } = req.body ?? {};
    if (![sourceAsset, targetAsset, targetNetwork, requestId].every(value => typeof value === "string" && value.length <= 80) ||
        typeof amount !== "string" || !/^\d{1,30}(?:\.\d{1,30})?$/.test(amount) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return res.status(400).json({ message: "بيانات طلب التحويل غير صالحة." });
    }
    const [whole, fraction = ""] = amount.split(".");
    const digits = fraction.replace(/0+$/, "");
    const canonicalAmount = BigInt(whole).toString() + (digits ? "." + digits : "");
    const { code, ...result } = recordConversion.immediate(req.owner.id, requestId.toLowerCase(), sourceAsset, canonicalAmount, targetAsset, targetNetwork);
    return res.status(code).json(code < 300 ? { ...result, execution: "review_only" } : result);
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
