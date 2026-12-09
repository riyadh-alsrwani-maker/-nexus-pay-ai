"use strict";
const crypto = require("crypto");

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}
function newToken() { return crypto.randomBytes(32).toString("hex"); }
function createSession(db, userId, type, durationMs, verifiedAt = null) {
    const token = newToken();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + durationMs).toISOString();
    db.prepare(`INSERT INTO owner_sessions
        (user_id, token_hash, expires_at, last_seen_at, session_type, mfa_verified_at)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .run(userId, hashToken(token), expiresAt, now, type, verifiedAt);
    return { token, tokenType: "Bearer", expiresAt };
}
function validTime(value) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && timestamp > Date.now();
}
module.exports = { hashToken, createSession, validTime };
