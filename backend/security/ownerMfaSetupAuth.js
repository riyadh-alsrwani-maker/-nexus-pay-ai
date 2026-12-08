"use strict";

const crypto = require("crypto");
const db = require("../database/db");

module.exports = function ownerMfaSetupAuth(req, res, next) {
    try {
        const authorization = req.headers.authorization || "";

        if (!authorization.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });
        }

        const token = authorization.slice(7);

        if (!/^[a-f0-9]{64}$/i.test(token)) {
            return res.status(401).json({
                success: false,
                message: "Invalid session token"
            });
        }

        const tokenHash = crypto
            .createHash("sha256")
            .update(token)
            .digest("hex");

        const session = db.prepare(`
            SELECT
                s.id AS session_id,
                s.user_id,
                s.expires_at,
                s.revoked_at,
                u.id,
                u.email,
                u.role,
                u.account_status,
                u.mfa_enabled
            FROM owner_sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?
        `).get(tokenHash);

        if (
            !session ||
            session.revoked_at ||
            new Date(session.expires_at).getTime() <= Date.now()
        ) {
            return res.status(401).json({
                success: false,
                message: "Session expired or invalid"
            });
        }

        if (
            session.role !== "owner" ||
            session.account_status !== "active"
        ) {
            return res.status(403).json({
                success: false,
                message: "Owner access required"
            });
        }

        if (session.mfa_enabled === 1) {
            return res.status(403).json({
                success: false,
                message: "MFA is already enabled"
            });
        }

        db.prepare(`
            UPDATE owner_sessions
            SET last_seen_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(session.session_id);

        req.owner = {
            id: session.id,
            email: session.email,
            sessionId: session.session_id
        };

        next();

    } catch (error) {
        console.error("MFA setup authentication error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Authentication service error"
        });
    }
};
