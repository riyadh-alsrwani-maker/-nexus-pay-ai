"use strict";

const crypto = require("crypto");
const db = require("../database/db");

// Hash session token
function hashToken(token) {
    return crypto
        .createHash("sha256")
        .update(token)
        .digest("hex");
}

// Verify owner session
function ownerAuth(req, res, next) {
    try {
        const authorization = req.get("Authorization");

        if (!authorization || !authorization.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });
        }

        const token = authorization.slice(7).trim();

        if (!/^[a-f0-9]{64}$/i.test(token)) {
            return res.status(401).json({
                success: false,
                message: "Invalid session"
            });
        }

        const tokenHash = hashToken(token);

        const session = db.prepare(`
            SELECT
                s.id AS session_id,
                s.user_id,
                s.expires_at,
                u.email,
                u.role,
                u.account_status
            FROM owner_sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?
              AND s.revoked_at IS NULL
            LIMIT 1
        `).get(tokenHash);

        if (!session) {
            return res.status(401).json({
                success: false,
                message: "Invalid session"
            });
        }

        if (Date.parse(session.expires_at) <= Date.now()) {
            return res.status(401).json({
                success: false,
                message: "Session expired"
            });
        }

        if (
            session.role !== "owner" ||
            session.account_status !== "active"
        ) {
            return res.status(403).json({
                success: false,
                message: "Access denied"
            });
        }

        db.prepare(`
            UPDATE owner_sessions
            SET last_seen_at = ?
            WHERE id = ?
        `).run(
            new Date().toISOString(),
            session.session_id
        );

        req.owner = {
            id: session.user_id,
            email: session.email,
            sessionId: session.session_id
        };

        next();

    } catch (error) {
        console.error("Owner authentication failed");

        return res.status(500).json({
            success: false,
            message: "Authentication service unavailable"
        });
    }
}

module.exports = ownerAuth;
