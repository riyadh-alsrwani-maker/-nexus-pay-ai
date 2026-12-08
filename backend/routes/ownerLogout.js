"use strict";

const express = require("express");

const db = require("../database/db");
const ownerAuth = require("../security/ownerAuth");

const router = express.Router();

// Secure owner logout
router.post("/", ownerAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");

    try {
        if (
            !req.owner ||
            !req.owner.id ||
            !req.owner.sessionId
        ) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
        }

        const now = new Date().toISOString();

        const result = db.prepare(`
            UPDATE owner_sessions
            SET revoked_at = ?
            WHERE id = ?
              AND user_id = ?
              AND session_type = 'owner_full'
              AND revoked_at IS NULL
        `).run(
            now,
            req.owner.sessionId,
            req.owner.id
        );

        if (result.changes !== 1) {
            return res.status(401).json({
                success: false,
                message: "Session could not be revoked"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Owner logged out successfully"
        });

    } catch (error) {
        console.error("Owner logout failed");

        return res.status(500).json({
            success: false,
            message: "Logout service unavailable"
        });
    }
});

module.exports = router;
