"use strict";

const express = require("express");
const crypto = require("crypto");

const db = require("../database/db");
const ownerMfaSetupAuth = require("../security/ownerMfaSetupAuth");

const {
    createMfaSetup,
    decryptSecret,
    verifyCode,
    generateCode
} = require("../security/mfa");

const router = express.Router();

// Generate the matching TOTP time step
function getVerifiedStep(secret, code) {
    const now = Date.now();
    const stepSeconds = 30;

    for (let offset = -1; offset <= 1; offset++) {
        const timestamp = now + offset * stepSeconds * 1000;

        const expected = generateCode(secret, timestamp);

        const a = Buffer.from(expected);
        const b = Buffer.from(code);

        if (
            a.length === b.length &&
            crypto.timingSafeEqual(a, b)
        ) {
            return Math.floor(timestamp / 1000 / stepSeconds);
        }
    }

    return null;
}

// Start MFA setup
router.post("/setup", ownerAuth, (req, res) => {
    try {
        res.setHeader("Cache-Control", "no-store");

        const owner = db.prepare(`
            SELECT id, email, mfa_enabled
            FROM users
            WHERE id = ? AND role = 'owner'
        `).get(req.owner.id);

        if (!owner) {
            return res.status(404).json({
                success: false,
                message: "Owner account not found"
            });
        }

        if (owner.mfa_enabled === 1) {
            return res.status(409).json({
                success: false,
                message: "MFA is already enabled"
            });
        }

        const setup = createMfaSetup(owner.email);

        db.prepare(`
            UPDATE users
            SET mfa_pending_secret_encrypted = ?
            WHERE id = ?
        `).run(
            setup.encryptedSecret,
            owner.id
        );

        return res.status(200).json({
            success: true,
            message: "MFA setup created. Scan the QR-compatible URI or enter the secret manually.",
            secret: setup.secret,
            otpauthUrl: setup.otpauthUrl
        });

    } catch (error) {
        console.error("MFA setup failed");

        return res.status(500).json({
            success: false,
            message: "MFA setup unavailable"
        });
    }
});

// Confirm MFA setup
router.post("/verify", ownerAuth, (req, res) => {
    try {
        res.setHeader("Cache-Control", "no-store");

        const code = req.body.code;

        if (
            typeof code !== "string" ||
            !/^\d{6}$/.test(code)
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid six-digit code is required"
            });
        }

        const owner = db.prepare(`
            SELECT
                id,
                mfa_enabled,
                mfa_pending_secret_encrypted
            FROM users
            WHERE id = ? AND role = 'owner'
        `).get(req.owner.id);

        if (!owner) {
            return res.status(404).json({
                success: false,
                message: "Owner account not found"
            });
        }

        if (owner.mfa_enabled === 1) {
            return res.status(409).json({
                success: false,
                message: "MFA is already enabled"
            });
        }

        if (!owner.mfa_pending_secret_encrypted) {
            return res.status(400).json({
                success: false,
                message: "Start MFA setup first"
            });
        }

        const secret = decryptSecret(
            owner.mfa_pending_secret_encrypted
        );

        const verifiedStep = getVerifiedStep(secret, code);

        if (verifiedStep === null || !verifyCode(secret, code)) {
            return res.status(401).json({
                success: false,
                message: "Invalid verification code"
            });
        }

        db.prepare(`
            UPDATE users
            SET
                mfa_enabled = 1,
                mfa_secret_encrypted = mfa_pending_secret_encrypted,
                mfa_pending_secret_encrypted = NULL,
                mfa_last_verified_step = ?
            WHERE id = ?
              AND mfa_enabled = 0
        `).run(
            verifiedStep,
            owner.id
        );

        return res.status(200).json({
            success: true,
            message: "MFA successfully enabled"
        });

    } catch (error) {
        console.error("MFA verification failed");

        return res.status(500).json({
            success: false,
            message: "MFA verification unavailable"
        });
    }
});

module.exports = router;
