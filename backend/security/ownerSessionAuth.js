"use strict";
const { username, roles } = require("./ownerIdentity");
const { otpChannelEnabled, preferredOtpChannel, smsProtected, smsSessionProof } = require("./ownerSmsAuth");
const db = require("../database/db");
const { hashToken, validTime } = require("./ownerSessions");

function authFor(type) {
    return (req, res, next) => {
        res.setHeader("Cache-Control", "no-store");
        try {
            const match = /^Bearer ([a-f0-9]{64})$/i.exec(req.get("Authorization") || "");
            if (!match) return res.status(401).json({ success: false, message: "Authentication required" });
            const session = db.prepare(`SELECT s.id AS session_id, s.user_id, s.expires_at,
                s.session_type, s.mfa_verified_at, u.email, u.role, u.account_status, u.mfa_enabled, u.mfa_secret_encrypted
                FROM owner_sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ? AND s.revoked_at IS NULL LIMIT 1`).get(hashToken(match[1]));
            if (!session || !validTime(session.expires_at) || session.session_type !== type)
                return res.status(401).json({ success: false, message: "Invalid session" });
            if (session.role !== "owner" || session.account_status !== "active")
                return res.status(403).json({ success: false, message: "Access denied" });
            const verifiedAt = Date.parse(session.mfa_verified_at);
            if (type === "owner_full") {
                const totp = session.mfa_enabled === 1 && session.mfa_secret_encrypted;
                const channel = preferredOtpChannel();
                const otp = session.mfa_enabled === 0 && otpChannelEnabled(channel) && db.prepare(`
                    SELECT 1 FROM audit_logs WHERE user_id = ? AND action = ?
                    AND resource_type = ? AND resource_id = ? AND details = ? LIMIT 1
                `).get(session.user_id, "owner_" + channel + "_login_verified", "owner_" + channel + "_session",
                    String(session.session_id), smsSessionProof(channel, session.email));
                if ((!totp && !otp) || !Number.isFinite(verifiedAt) || verifiedAt > Date.now()) {
                    return res.status(401).json({ success: false, message: "MFA verification required" });
                }
            }
            if (type === "mfa_setup" && (session.mfa_enabled !== 0 || smsProtected(db, session.user_id)))
                return res.status(403).json({ success: false, message: "MFA setup is unavailable" });
            // Ensure a concurrent revocation cannot be overwritten by last-seen.
            const changed = db.prepare("UPDATE owner_sessions SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL")
                .run(new Date().toISOString(), session.session_id);
            if (changed.changes !== 1) return res.status(401).json({ success: false, message: "Invalid session" });
            req.owner = { id: session.user_id, email: session.email, username, roles, sessionId: session.session_id };
            return next();
        } catch {
            console.error("Owner authentication failed");
            return res.status(500).json({ success: false, message: "Authentication service unavailable" });
        }
    };
}
module.exports = authFor;
