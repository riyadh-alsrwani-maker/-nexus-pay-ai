"use strict";

const express = require("express");
const crypto = require("crypto");

const db = require("../database/db");
const { hashPassword } = require("../security/password");

const { username, roles } = require("../security/ownerIdentity");
const { ipLimit } = require("../security/ownerRateLimit");
const router = express.Router();

// Secure comparison of setup tokens
function verifySetupToken(provided, expected) {
    if (
        typeof provided !== "string" ||
        typeof expected !== "string"
    ) {
        return false;
    }

    const a = Buffer.from(provided);
    const b = Buffer.from(expected);

    if (a.length !== b.length || a.length === 0) {
        return false;
    }

    return crypto.timingSafeEqual(a, b);
}

// Create the first owner account
router.post("/setup", ipLimit, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
        const expectedToken = process.env.OWNER_SETUP_TOKEN;
        const providedToken = req.get("x-owner-setup-token");

        // Security configuration check
        if (
            typeof expectedToken !== "string" ||
            expectedToken.length < 32 ||
            expectedToken === "REPLACE_WITH_A_SECURE_RANDOM_SECRET"
        ) {
            return res.status(503).json({
                success: false,
                message: "Owner setup is not configured"
            });
        }

        // Verify setup authorization
        if (!verifySetupToken(providedToken, expectedToken)) {
            return res.status(403).json({
                success: false,
                message: "Access denied"
            });
        }

        // Prevent creation of additional owners
        const existingOwner = db.prepare(
            "SELECT id FROM users WHERE role = 'owner' LIMIT 1"
        ).get();

        if (existingOwner) {
            return res.status(409).json({
                success: false,
                message: "Owner account already exists"
            });
        }

        if (req.body?.username !== undefined && req.body.username !== username) {
            return res.status(400).json({ success: false, message: "Invalid owner username" });
        }

        const email = String((req.body || {}).email || "")
            .trim()
            .toLowerCase();

        const password = (req.body || {}).password;

        // Validate email
        if (
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid email address"
            });
        }

        // Validate password
        if (
            typeof password !== "string" ||
            password.length < 12 ||
            password.length > 128
        ) {
            return res.status(400).json({
                success: false,
                message: "Password must be 12-128 characters"
            });
        }

        // Hash password
        const passwordHash = await hashPassword(password);

        // Atomic owner creation
        const createOwner = db.transaction(() => {

            const owner = db.prepare(
                "SELECT id FROM users WHERE role = 'owner' LIMIT 1"
            ).get();

            if (owner) {
                throw new Error("OWNER_ALREADY_EXISTS");
            }

            const result = db.prepare(`
                INSERT INTO users (
                    email,
                    password_hash,
                    role,
                    account_status
                )
                VALUES (?, ?, 'owner', 'active')
            `).run(email, passwordHash);

            db.prepare("INSERT INTO audit_logs(user_id, action, resource_type) VALUES (?, ?, ?)")
                .run(result.lastInsertRowid, "owner_registered", "owner_auth");
            return result.lastInsertRowid;
        });

        const ownerId = createOwner.immediate();

        return res.status(201).json({
            success: true,
            message: "Initial owner account created",
            ownerId,
            username,
            roles
        });

    } catch (error) {

        if (error.message === "OWNER_ALREADY_EXISTS") {
            return res.status(409).json({
                success: false,
                message: "Owner account already exists"
            });
        }

        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
            return res.status(409).json({
                success: false,
                message: "Account already exists"
            });
        }

        console.error("Owner initialization failed");

        return res.status(500).json({
            success: false,
            message: "Owner initialization failed"
        });
    }
});

module.exports = router;
