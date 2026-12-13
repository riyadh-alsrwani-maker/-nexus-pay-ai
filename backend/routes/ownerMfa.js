"use strict";
const express = require("express");
const makeQrCode = require("qrcode-generator");
const db = require("../database/db");
const ownerMfaSetupAuth = require("../security/ownerMfaSetupAuth");
const { createMfaSetup, decryptSecret } = require("../security/mfa");
const { matchingStep } = require("../security/ownerTotp");
const { createSession } = require("../security/ownerSessions");
const { ipLimit, ownerLimit } = require("../security/ownerRateLimit");
const router = express.Router();

router.post("/setup", ipLimit, ownerLimit, ownerMfaSetupAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
        const owner = db.prepare("SELECT id, email, mfa_enabled FROM users WHERE id = ? AND role = 'owner' AND account_status = 'active'").get(req.owner.id);
        if (!owner || owner.mfa_enabled !== 0) return res.status(403).json({ success: false, message: "MFA setup is unavailable" });
        const setup = createMfaSetup(owner.email);
        const qr = makeQrCode(0, "M");
        qr.addData(setup.otpauthUrl);
        qr.make();
        const qrDataUrl = qr.createDataURL(6, 24);
        const updated = db.prepare("UPDATE users SET mfa_pending_secret_encrypted = ? WHERE id = ? AND mfa_enabled = 0")
            .run(setup.encryptedSecret, owner.id);
        if (updated.changes !== 1) return res.status(409).json({ success: false, message: "MFA setup is unavailable" });
        return res.status(200).json({ success: true, secret: setup.secret, otpauthUrl: setup.otpauthUrl, qrDataUrl });
    } catch {
        console.error("MFA setup failed");
        return res.status(500).json({ success: false, message: "MFA setup unavailable" });
    }
});

router.post("/verify", ipLimit, ownerLimit, ownerMfaSetupAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
        const code = (req.body || {}).code;
        if (typeof code !== "string" || !/^\d{6}$/.test(code))
            return res.status(400).json({ success: false, message: "A valid six-digit code is required" });
        const complete = db.transaction(() => {
            const owner = db.prepare(`SELECT id, mfa_enabled, mfa_pending_secret_encrypted FROM users
                WHERE id = ? AND role = 'owner' AND account_status = 'active'`).get(req.owner.id);
            const session = db.prepare(`SELECT expires_at FROM owner_sessions WHERE id = ? AND user_id = ?
                AND session_type = 'mfa_setup' AND revoked_at IS NULL`).get(req.owner.sessionId, req.owner.id);
            if (!owner || owner.mfa_enabled !== 0 || !owner.mfa_pending_secret_encrypted || !session ||
                !require("../security/ownerSessions").validTime(session.expires_at)) return null;
            const step = matchingStep(decryptSecret(owner.mfa_pending_secret_encrypted), code);
            if (step === null) return null;
            const now = new Date().toISOString();
            const updated = db.prepare(`UPDATE users SET mfa_enabled = 1, mfa_secret_encrypted = ?,
                mfa_pending_secret_encrypted = NULL, mfa_last_verified_step = ?, mfa_enabled_at = ?
                WHERE id = ? AND mfa_enabled = 0 AND mfa_pending_secret_encrypted = ?`)
                .run(owner.mfa_pending_secret_encrypted, step, now, owner.id, owner.mfa_pending_secret_encrypted);
            if (updated.changes !== 1) return null;
            // Old password-only and setup sessions must not survive enrollment.
            db.prepare("UPDATE owner_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(now, owner.id);
            return createSession(db, owner.id, "owner_full", 12 * 60 * 60 * 1000, now);
        });
        const session = complete.immediate();
        if (!session) return res.status(401).json({ success: false, message: "Invalid verification code or session" });
        return res.status(200).json({ success: true, ...session });
    } catch {
        console.error("MFA verification failed");
        return res.status(500).json({ success: false, message: "MFA verification unavailable" });
    }
});
module.exports = router;
