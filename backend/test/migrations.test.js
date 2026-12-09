"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const legacy = require("../database/mfa-migration");
const migration = require("../database/001-owner-security");
const schema = fs.readFileSync(path.join(__dirname, "../database/schema.sql"), "utf8");

function freshDatabase() {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(schema);
    return db;
}

test("migration handles legacy challenges, preserves data, invalidates stale tokens, and is repeatable", () => {
    const db = freshDatabase();
    try {
        legacy(db);
        db.prepare("INSERT INTO users(email,password_hash,role,account_status) VALUES ('owner@example.test','original-hash','owner','active')").run();
        db.prepare("INSERT INTO owner_sessions(user_id,token_hash,expires_at) VALUES (1,'old-session','2099-01-01T00:00:00.000Z')").run();
        db.prepare("INSERT INTO owner_login_challenges(user_id,token_hash,expires_at,used_at) VALUES (1,'old-challenge','2099-01-01T00:00:00.000Z','2020-01-01T00:00:00.000Z')").run();
        db.prepare("INSERT INTO financial_accounts(owner_id,account_name,account_type,asset_code) VALUES (1,'preserve','test','XYZ')").run();
        migration.up(db); migration.verify(db); migration.up(db);
        assert.equal(migration.isApplied(db), true);
        assert.equal(db.prepare("SELECT password_hash FROM users WHERE id=1").get().password_hash, "original-hash");
        assert.equal(db.prepare("SELECT account_name FROM financial_accounts WHERE owner_id=1").get().account_name, "preserve");
        assert.ok(db.prepare("SELECT revoked_at FROM owner_sessions WHERE token_hash='old-session'").get().revoked_at);
        const challenge = db.prepare("SELECT used_at,consumed_at,revoked_at,attempts FROM owner_login_challenges WHERE token_hash='old-challenge'").get();
        assert.equal(challenge.used_at, "2020-01-01T00:00:00.000Z");
        assert.equal(challenge.consumed_at, challenge.used_at); assert.ok(challenge.revoked_at); assert.equal(challenge.attempts, 0);
        assert.equal(db.prepare("SELECT count(*) AS n FROM schema_migrations WHERE version=1").get().n, 1);
        assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
        assert.equal(db.pragma("foreign_key_check").length, 0);
    } finally { db.close(); }
});

test("incomplete migration rolls back atomically", () => {
    const db = freshDatabase();
    try {
        db.exec("CREATE TABLE owner_login_challenges (id INTEGER PRIMARY KEY)");
        assert.throws(() => migration.up(db), /Required column missing/);
        assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='schema_migrations'").get(), undefined);
        assert.equal(db.prepare("PRAGMA table_info(users)").all().some(x => x.name === 'mfa_enabled'), false);
        assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
    } finally { db.close(); }
});
