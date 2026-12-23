"use strict";
const express = require("express");
const crypto = require("crypto");
const db = require("../database/db");
const { verifyPassword } = require("../security/password");
const { decryptSecret } = require("../security/mfa");
const { matchingStep } = require("../security/ownerTotp");
const { createSession } = require("../security/ownerSessions");
const { ipLimit, ownerLimit } = require("../security/ownerRateLimit");
const { otpChannelEnabled, preferredOtpChannel, smsProtected, phoneCountries, normalizeSmsPhone, beginSmsLogin, completeSmsLogin } = require("../security/ownerSmsAuth");
const { username } = require("../security/ownerIdentity");
const router = express.Router();

function auditLogin(action, userId = null) {
    db.prepare("INSERT INTO audit_logs(user_id, action, resource_type) VALUES (?, ?, ?)")
        .run(userId, action, "owner_auth");
}
const dummySalt = Buffer.alloc(16);
const dummyHash = `scrypt$16384$8$1$${dummySalt.toString("hex")}$${crypto.scryptSync("dummy-password", dummySalt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex")}`;
const unauthorized = res => res.status(401).json({ success: false, message: "بيانات الدخول أو رمز التحقق غير صحيح." });

router.get("/phone-countries", (_req, res) => res.json({ countries: phoneCountries, otpChannel: preferredOtpChannel(),
    smsAvailable: otpChannelEnabled("sms"), emailAvailable: otpChannelEnabled("email") }));

router.post("/login", ipLimit, ownerLimit, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
        const input = req.body || {};
        const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
        const usernameLogin = input.email === undefined && input.username === username;
        const password = input.password;
        if ((!usernameLogin && (!email || email.length > 254)) || typeof password !== "string" || password.length > 128) {
            auditLogin("owner_login_rejected");
            return unauthorized(res);
        }
        const owner = db.prepare(`SELECT id, email, password_hash, account_status, mfa_enabled
            FROM users WHERE role = 'owner' AND (? OR email = ?) ORDER BY id LIMIT 1`).get(Number(usernameLogin), email);
        const passwordValid = await verifyPassword(password, owner ? owner.password_hash : dummyHash);
        if (!owner || owner.account_status !== "active" || !passwordValid) {
            auditLogin("owner_login_rejected", owner?.id ?? null);
            return unauthorized(res);
        }

        if (["sms", "email"].includes(input.method) && owner.mfa_enabled === 1) {
            return res.status(409).json({ success: false, requiresExistingAuthenticator: true, message: "أدخل رمز الحساب المرتبط سابقًا بتطبيق المصادقة." });
        }
        const protectedBySms = owner.mfa_enabled === 0 && smsProtected(db, owner.id);
        if (protectedBySms && input.method === "totp") {
            return res.status(409).json({ success: false, message: "استخدم طريقة التحقق المعتمدة لحساب المالك." });
        }
        const channel = input.method === "email" || input.method === "sms" ? input.method : preferredOtpChannel();
        const useOtp = input.method === "sms" || input.method === "email" || protectedBySms;
        if (useOtp) {
            const phone = channel === "sms" ? normalizeSmsPhone(input.phone, input.phoneCountry) : null;
            if (channel === "sms" && !phone) return res.status(400).json({ success: false, message: "أدخل رقم الجوال مع مفتاح الدولة، مثل +966." });
            if (!otpChannelEnabled(channel)) return res.status(503).json({
                success: false, message: channel === "email" ? "إرسال البريد غير مهيّأ على الخادم." : "إرسال SMS غير مهيّأ على الخادم."
            });
            const result = await beginSmsLogin(db, owner, phone, channel);
            if (result.status === 202) return res.status(202).json({
                success: true, requiresSmsCode: channel === "sms", requiresEmailCode: channel === "email",
                challenge: result.challenge, expiresAt: result.expiresAt
            });
            if (result.status === 401) return unauthorized(res);
            if (result.status === 403) return res.status(403).json({
                success: false, message: "رقم الجوال المدخل لا يطابق الرقم المعتمد لحساب المالك."
            });
            return res.status(result.status).json({ success: false,
                message: result.status === 429 ? result.wait === "minute" ? "أُرسل رمز قبل أقل من دقيقة. انتظر دقيقة ثم حاول." : "بلغت حد رموز التحقق خلال 24 ساعة. حاول لاحقًا." : "تعذّر إرسال رمز التحقق." });
        }

        // Recheck current account inside an immediate transaction after the async
        // password verification. MFA step use and session issuance are atomic.
        const authorize = db.transaction(() => {
            const current = db.prepare(`SELECT id, password_hash, account_status, mfa_enabled,
                mfa_secret_encrypted, mfa_last_verified_step FROM users WHERE id = ? AND role = 'owner'`).get(owner.id);
            if (!current || current.account_status !== "active" || current.password_hash !== owner.password_hash) return null;
            if (current.mfa_enabled === 0) {
                if (smsProtected(db, current.id)) return null;
                auditLogin("owner_login_mfa_setup", current.id);
                return { requiresMfaSetup: true, ...createSession(db, current.id, "mfa_setup", 10 * 60 * 1000) };
            }
            if (current.mfa_enabled !== 1 || !current.mfa_secret_encrypted) return null;
            const step = matchingStep(decryptSecret(current.mfa_secret_encrypted), input.code);
            if (step === null || (current.mfa_last_verified_step !== null && step <= current.mfa_last_verified_step)) return null;
            const updated = db.prepare(`UPDATE users SET mfa_last_verified_step = ? WHERE id = ? AND mfa_enabled = 1
                AND (mfa_last_verified_step IS NULL OR mfa_last_verified_step < ?)`).run(step, current.id, step);
            if (updated.changes !== 1) return null;
            const now = new Date().toISOString();
            auditLogin("owner_login_succeeded", current.id);
            return { requiresMfaSetup: false, ...createSession(db, current.id, "owner_full", 12 * 60 * 60 * 1000, now) };
        });
        const session = authorize.immediate();
        if (!session) {
            auditLogin("owner_login_rejected", owner.id);
            return unauthorized(res);
        }
        return res.status(200).json({ success: true, ...session });
    } catch {
        console.error("Owner login failed");
        return res.status(500).json({ success: false, message: "Login service temporarily unavailable" });
    }
});
function verifyOtp(channel) {
    return (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        if (!otpChannelEnabled(channel)) return unauthorized(res);
        try {
            const session = completeSmsLogin(db, req.body?.challenge, req.body?.code, channel);
            if (!session) return res.status(401).json({ success: false, message: "رمز التحقق غير صحيح أو انتهت صلاحيته." });
            return res.json({ success: true, ...session });
        } catch {
            console.error("Owner SMS verification failed");
            return res.status(500).json({ success: false, message: "تعذّر التحقق من رمز SMS." });
        }
    };
}

router.post("/login/sms/verify", ipLimit, ownerLimit, verifyOtp("sms"));
router.post("/login/email/verify", ipLimit, ownerLimit, verifyOtp("email"));

module.exports = router;
