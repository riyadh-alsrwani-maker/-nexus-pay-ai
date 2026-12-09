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

const registrationMessages = {
    "Owner setup is not configured": "التسجيل الأول غير مهيأ.",
    "Access denied": "رمز التسجيل المحلي غير صحيح.",
    "Owner account already exists": "حساب المالك موجود بالفعل. سجّل الدخول.",
    "Invalid owner username": "اسم حساب المالك غير صالح.",
    "Invalid email address": "أدخل بريدًا إلكترونيًا صالحًا.",
    "Password must be 12-128 characters": "اختر كلمة مرور من 12 إلى 128 حرفًا.",
    "Initial owner account created": "تم إنشاء حساب المالك. سجّل الدخول لتفعيل المصادقة.",
    "Account already exists": "هذا الحساب موجود بالفعل. سجّل الدخول.",
    "Owner initialization failed": "تعذر إنشاء حساب المالك. حاول مجددًا."
};

// Create the first owner account
router.post("/setup", ipLimit, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const form = req.baseUrl === "/owner";
    function reply(status, result) {
        if (!form) return res.status(status).json(result);
        return res.status(status).type("html").send(`<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>تسجيل المالك | NEXUS PAY AI</title>
<link rel="stylesheet" href="/owner/portal.css"></head>
<body><main><h1>تسجيل المالك</h1>
<p role="status">${registrationMessages[result.message]}</p>
<a href="/owner/">العودة إلى بوابة المالك</a>
</main></body></html>`);
    }
    try {
        const expectedToken = process.env.OWNER_SETUP_TOKEN;
        const providedToken = form && req.is("application/x-www-form-urlencoded")
            ? req.body?.setupToken
            : req.get("x-owner-setup-token");

        // Security configuration check
        if (
            typeof expectedToken !== "string" ||
            expectedToken.length < 32 ||
            expectedToken === "REPLACE_WITH_A_SECURE_RANDOM_SECRET"
        ) {
            return reply(503, {
                success: false,
                message: "Owner setup is not configured"
            });
        }

        // Verify setup authorization
        if (!verifySetupToken(providedToken, expectedToken)) {
            return reply(403, {
                success: false,
                message: "Access denied"
            });
        }

        // Prevent creation of additional owners
        const existingOwner = db.prepare(
            "SELECT id FROM users WHERE role = 'owner' LIMIT 1"
        ).get();

        if (existingOwner) {
            return reply(409, {
                success: false,
                message: "Owner account already exists"
            });
        }

        if (req.body?.username !== undefined && req.body.username !== username) {
            return reply(400, { success: false, message: "Invalid owner username" });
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
            return reply(400, {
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
            return reply(400, {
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

        return reply(201, {
            success: true,
            message: "Initial owner account created",
            ownerId,
            username,
            roles
        });

    } catch (error) {

        if (error.message === "OWNER_ALREADY_EXISTS") {
            return reply(409, {
                success: false,
                message: "Owner account already exists"
            });
        }

        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
            return reply(409, {
                success: false,
                message: "Account already exists"
            });
        }

        console.error("Owner initialization failed");

        return reply(500, {
            success: false,
            message: "Owner initialization failed"
        });
    }
});

module.exports = router;
