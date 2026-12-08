"use strict";

const express = require("express");
const crypto = require("crypto");

const db = require("../database/db");
const { verifyPassword } = require("../security/password");

const router = express.Router();

const SESSION_DURATION_HOURS = 12;

// Hash session token before storing it
function hashToken(token) {
    return crypto
        .createHash("sha256")
        .update(token)
        .digest("hex");
}

// Owner login
router.post("/login", async (req, res) => {
    try {
        res.setHeader("Cache-Control", "no-store");

        const email = String(req.body.email || "")
            .trim()
            .toLowerCase();

        const password = req.body.password;

        if (
            !email ||
            typeof password !== "string" ||
            email.length > 254 ||
            password.length > 128
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid login credentials"
            });
        }

        // Find owner account
        const owner = db.prepare(`
            SELECT id, email, password_hash, account_status
            FROM users
            WHERE email = ? AND role = 'owner'
            LIMIT 1
        `).get(email);

        if (!owner || owner.account_status !== "active") {
            return res.status(401).json({
                success: false,
                message: "Invalid login credentials"
            });
        }

        // Verify password
        const passwordValid = await verifyPassword(
            password,
            owner.password_hash
        );

        if (!passwordValid) {
            return res.status(401).json({
                success: false,
                message: "Invalid login credentials"
            });
        }

        // Generate secure session token
        const sessionToken = crypto
            .randomBytes(32)
            .toString("hex");

        const tokenHash = hashToken(sessionToken);

        const expiresAt = new Date(
            Date.now() +
            SESSION_DURATION_HOURS * 60 * 60 * 1000
        ).toISOString();

        // Store only the hashed token
        db.prepare(`
            INSERT INTO owner_sessions (
                user_id,
                token_hash,
                expires_at,
                last_seen_at
            )
            VALUES (?, ?, ?, ?)
        `).run(
            owner.id,
            tokenHash,
            expiresAt,
            new Date().toISOString()
        );

        return res.status(200).json({
            success: true,
            message: "Owner login successful",
            token: sessionToken,
            tokenType: "Bearer",
            expiresAt
        });

    } catch (error) {
        console.error("Owner login failed");

        return res.status(500).json({
            success: false,
            message: "Login service temporarily unavailable"
        });
    }
});

module.exports = router;
