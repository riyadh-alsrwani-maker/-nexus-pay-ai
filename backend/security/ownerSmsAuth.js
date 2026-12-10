"use strict";

const { randomBytes, randomInt, createHmac, timingSafeEqual } = require("node:crypto");
const { getCountries, getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString } = require("libphonenumber-js");
const { readJson } = require("../services/boundedJson");
const { createSession, hashToken, validTime } = require("./ownerSessions");

const phoneNumber = /^\+[1-9]\d{7,14}$/;
const smsSessionEpoch = randomBytes(32).toString("hex");

function normalizeSmsPhone(value, country) {
    if (typeof value !== "string" || value.length > 40) return null;
    if (country !== undefined && (typeof country !== "string" || !isSupportedCountry(country))) return null;
    const formatted = value.trim().replace(/[٠-٩۰-۹]/g, digit =>
        String(digit.charCodeAt(0) - (digit <= "٩" ? 0x660 : 0x6f0))
    ).replace(/[ ()-]/g, "");
    if (!/^(\+)?\d+$/.test(formatted) || (!country && !formatted.startsWith("+"))) return null;
    const parsed = parsePhoneNumberFromString(formatted, { defaultCountry: country, extract: false });
    return parsed?.isPossible() ? parsed.number : null;
}

function twilioConfigured(env) {
    return /^AC[a-f0-9]{32}$/i.test(env.NEXUS_TWILIO_ACCOUNT_SID ?? "") &&
        Boolean(env.NEXUS_TWILIO_AUTH_TOKEN?.trim()) &&
        (env.NEXUS_TWILIO_MESSAGING_SERVICE_SID
            ? /^MG[a-f0-9]{32}$/i.test(env.NEXUS_TWILIO_MESSAGING_SERVICE_SID)
            : phoneNumber.test(env.NEXUS_TWILIO_SMS_FROM ?? ""));
}

function smsAuthEnabled(env = process.env) {
    if (env.NEXUS_OWNER_SMS_AUTH !== "true" || !phoneNumber.test(env.NEXUS_OWNER_SMS_TO ?? "") ||
        !/^[a-f0-9]{64}$/i.test(env.MFA_ENCRYPTION_KEY ?? "")) return false;
    const provider = env.NEXUS_OWNER_SMS_PROVIDER || "twilio";
    if (provider === "taqnyat") {
        return /^[!-~]{16,256}$/.test(env.NEXUS_TAQNYAT_TOKEN ?? "") &&
            /^[a-z0-9][a-z0-9 _-]{0,10}$/i.test(env.NEXUS_TAQNYAT_SENDER ?? "");
    }
    return provider === "twilio" && twilioConfigured(env);
}

const regionNames = new Intl.DisplayNames(["ar"], { type: "region" });
const phoneCountries = getCountries().map(code => ({
    code, name: regionNames.of(code), callingCode: "+" + getCountryCallingCode(code)
})).sort((a, b) => a.name.localeCompare(b.name, "ar"));

function smsSessionProof() {
    return createHmac("sha256", Buffer.from(process.env.MFA_ENCRYPTION_KEY, "hex"))
        .update(JSON.stringify(["nexus-owner-sms-session-v1", process.env.NEXUS_OWNER_SMS_TO, smsSessionEpoch]))
        .digest("hex");
}

function smsProtected(db, userId) {
    return smsAuthEnabled() || Boolean(db.prepare(`SELECT 1 FROM audit_logs
        WHERE user_id = ? AND action = 'owner_sms_login_verified'
        AND resource_type = 'owner_sms_session' LIMIT 1`).get(userId));
}

function fingerprint(owner, nonce, code) {
    return createHmac("sha256", Buffer.from(process.env.MFA_ENCRYPTION_KEY, "hex"))
        .update(JSON.stringify(["nexus-owner-sms-v1", owner.id, owner.email, owner.password_hash, process.env.NEXUS_OWNER_SMS_TO, nonce, code]))
        .digest("hex");
}

async function sendWithTwilio(text) {
    const { NEXUS_TWILIO_ACCOUNT_SID: account, NEXUS_TWILIO_AUTH_TOKEN: auth,
        NEXUS_TWILIO_MESSAGING_SERVICE_SID: service, NEXUS_TWILIO_SMS_FROM: from,
        NEXUS_OWNER_SMS_TO: recipient } = process.env;
    const authorization = Buffer.from(account + ":" + auth).toString("base64");
    const params = new URLSearchParams({
        To: recipient, Body: text,
        ...(service ? { MessagingServiceSid: service } : { From: from })
    });
    const response = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + account + "/Messages.json", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { Authorization: "Basic " + authorization },
        body: params
    });
    await response.body?.cancel().catch(() => {});
    if (response.status !== 201) throw new Error("SMS delivery rejected");
}

async function sendWithTaqnyat(text) {
    const recipient = process.env.NEXUS_OWNER_SMS_TO.slice(1);
    const response = await fetch("https://api.taqnyat.sa/v1/messages", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { Authorization: "Bearer " + process.env.NEXUS_TAQNYAT_TOKEN, "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ recipients: [recipient], sender: process.env.NEXUS_TAQNYAT_SENDER, body: text })
    });
    if (response.status !== 201) {
        await response.body?.cancel().catch(() => {});
        throw new Error("SMS delivery rejected");
    }
    const result = await readJson(response, 16 * 1024);
    const accepted = Array.isArray(result?.accepted)
        ? result.accepted.map(String)
        : typeof result?.accepted === "string" ? result.accepted.match(/\d+/g) ?? [] : [];
    if (result?.statusCode !== 201 || !accepted.includes(recipient)) throw new Error("SMS delivery rejected");
}

async function sendCode(code) {
    const text = "NEXUS PAY AI login code: " + code + ". Expires in 5 min.";
    if (process.env.NEXUS_OWNER_SMS_PROVIDER === "taqnyat") return sendWithTaqnyat(text);
    return sendWithTwilio(text);
}

async function beginSmsLogin(db, owner, phone) {
    if (phone !== process.env.NEXUS_OWNER_SMS_TO) return { status: 403 };
    const nonce = randomBytes(32).toString("hex");
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const challenge = db.transaction(() => {
        const current = db.prepare(`SELECT id, email, password_hash FROM users
            WHERE id = ? AND role = 'owner' AND account_status = 'active' AND mfa_enabled = 0`).get(owner.id);
        if (!current || current.email !== owner.email || current.password_hash !== owner.password_hash) return { status: 401 };
        const now = Date.now();
        const recent = db.prepare(`SELECT 1 FROM owner_login_challenges
            WHERE user_id = ? AND created_at > ? LIMIT 1`).get(owner.id, new Date(now - 60_000).toISOString());
        const daily = db.prepare("SELECT COUNT(*) AS n FROM owner_login_challenges WHERE user_id = ? AND created_at > ?")
            .get(owner.id, new Date(now - 86_400_000).toISOString()).n;
        if (recent || daily >= 10) return { status: 429 };
        db.prepare("UPDATE owner_login_challenges SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND consumed_at IS NULL")
            .run(new Date(now).toISOString(), owner.id);
        const expiresAt = new Date(now + 300_000).toISOString();
        const record = db.prepare("INSERT INTO owner_login_challenges (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)")
            .run(owner.id, hashToken(nonce) + "." + fingerprint(current, nonce, code), new Date(now).toISOString(), expiresAt);
        return { status: 202, id: record.lastInsertRowid, expiresAt };
    }).immediate();
    if (challenge.status !== 202) return challenge;
    try {
        await sendCode(code);
        return { status: 202, challenge: challenge.id + "." + nonce, expiresAt: challenge.expiresAt };
    } catch {
        db.prepare("UPDATE owner_login_challenges SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), challenge.id);
        return { status: 503 };
    }
}

function completeSmsLogin(db, challenge, code) {
    const match = typeof challenge === "string" && /^(\d{1,15})\.([a-f0-9]{64})$/.exec(challenge);
    if (!match || typeof code !== "string" || !/^\d{6}$/.test(code)) return null;

    return db.transaction(() => {
        const record = db.prepare(`SELECT c.id AS challenge_id, c.token_hash, c.expires_at, c.attempts,
            u.id, u.email, u.password_hash FROM owner_login_challenges c JOIN users u ON u.id=c.user_id
            WHERE c.id=? AND c.revoked_at IS NULL AND c.consumed_at IS NULL AND
            u.role='owner' AND u.account_status='active' AND u.mfa_enabled=0`).get(Number(match[1]));
        if (!record || record.attempts >= 5 || !validTime(record.expires_at) || !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(record.token_hash)) return null;
        const [nonceHash, codeHash] = record.token_hash.split(".");
        if (!timingSafeEqual(Buffer.from(nonceHash, "hex"), Buffer.from(hashToken(match[2]), "hex"))) return null;
        const expected = Buffer.from(codeHash, "hex");
        const actual = Buffer.from(fingerprint(record, match[2], code), "hex");
        if (!timingSafeEqual(expected, actual)) {
            db.prepare("UPDATE owner_login_challenges SET attempts = attempts + 1 WHERE id = ?").run(record.challenge_id);
            return null;
        }
        const now = new Date().toISOString();
        db.prepare("UPDATE owner_login_challenges SET consumed_at = ? WHERE id = ?").run(now, record.challenge_id);
        const session = createSession(db, record.id, "owner_full", 12 * 60 * 60 * 1000, now);
        const { id } = db.prepare("SELECT id FROM owner_sessions WHERE token_hash = ?").get(hashToken(session.token));
        db.prepare("INSERT INTO audit_logs (user_id, action, resource_type, resource_id, details) VALUES (?, ?, ?, ?, ?)")
            .run(record.id, "owner_sms_login_verified", "owner_sms_session", String(id), smsSessionProof());
        return session;
    }).immediate();
}

module.exports = { smsAuthEnabled, smsProtected, smsSessionProof, phoneCountries, normalizeSmsPhone, beginSmsLogin, completeSmsLogin };
