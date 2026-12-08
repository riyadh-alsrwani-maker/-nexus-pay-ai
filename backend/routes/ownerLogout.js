"use strict";

const express = require("express");
const crypto = require("crypto");

const db = require("../database/db");
const ownerAuth = require("../security/ownerAuth");

const router = express.Router();

function hashToken(token) {
    return crypto
        .createHash("sha256")
        .update(token)
        .digest("hex");
}

// Secure owner logout
router.post("/", ownerAuth, (req, res) => {
    try {
        const authorization = req.get("Authorization");
        const token = authorization.slice(7).trim();
        const tokenHash = hashToken(token);

        const result = db.prepare(`
            UPDATE owner_sessions
            SET revoked_at = ?
            WHERE token_hash = ?
              AND user_id = ?
              AND revoked_at IS NULL
        `).run(
            new Date().toISOString(),
            tokenHash,
            req.owner.id
        );

        if (result.changes !== 1) {
            return res.status(401).json({
                success: false,
                message: "Session could not be revoked"
            });
        }

        res.setHeader("Cache-Control", "no-store");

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
