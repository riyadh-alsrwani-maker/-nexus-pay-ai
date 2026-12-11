"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const applicationId = 1314410563;

function createChallengeSchema(db) {
    db.exec(`CREATE TABLE challenge_members (
        customer_id INTEGER PRIMARY KEY REFERENCES customers(id), invite_code TEXT UNIQUE NOT NULL, quiz_seed TEXT NOT NULL, enrolled_at INTEGER NOT NULL);
    CREATE TABLE challenge_progress (customer_id INTEGER NOT NULL REFERENCES challenge_members(customer_id),
        day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 30), completed_at INTEGER NOT NULL, PRIMARY KEY(customer_id,day));
    CREATE TABLE challenge_referrals (joined_id INTEGER PRIMARY KEY REFERENCES customers(id),
        inviter_id INTEGER NOT NULL REFERENCES challenge_members(customer_id), qualified_at INTEGER, CHECK (joined_id<>inviter_id));
    CREATE INDEX challenge_referral_inviter ON challenge_referrals(inviter_id,qualified_at);
    CREATE TABLE challenge_events (id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), action TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE challenge_visits (id TEXT PRIMARY KEY, source TEXT NOT NULL, visited_at INTEGER NOT NULL);
    CREATE TABLE challenge_attempts (customer_id INTEGER REFERENCES challenge_members(customer_id), day INTEGER,
        attempts INTEGER NOT NULL, next_at INTEGER NOT NULL, PRIMARY KEY(customer_id,day));`);
}

function verifyChallengeSchema(db) {
    db.prepare("SELECT customer_id,invite_code,quiz_seed,enrolled_at FROM challenge_members LIMIT 0");
    db.prepare("SELECT customer_id,day,completed_at FROM challenge_progress LIMIT 0");
    db.prepare("SELECT joined_id,inviter_id,qualified_at FROM challenge_referrals LIMIT 0");
    db.prepare("SELECT customer_id,action,at FROM challenge_events LIMIT 0");
    db.prepare("SELECT id,source,visited_at FROM challenge_visits LIMIT 0");
    db.prepare("SELECT customer_id,day,attempts,next_at FROM challenge_attempts LIMIT 0");
}

function check(db) {
    if (db.pragma("application_id", { simple: true }) !== applicationId ||
        db.pragma("quick_check", { simple: true }) !== "ok" || db.pragma("foreign_key_check").length) {
        throw Error("Unrecognized or inconsistent customer database");
    }
}

async function migrateChallenge({ source, backup, confirmOffline }) {
    if (!confirmOffline || !path.isAbsolute(source ?? "") || !path.isAbsolute(backup ?? "")) throw Error("Confirm offline migration and use absolute paths");
    const stat = fs.lstatSync(source);
    if (!stat.isFile() || stat.nlink !== 1) throw Error("Customer source must be an existing regular file");
    const db = new Database(source, { fileMustExist: true });
    try {
        check(db);
        const version = db.pragma("user_version", { simple: true });
        if (version === 2) { verifyChallengeSchema(db); return { applied: false }; }
        if (version !== 1) throw Error("Unsupported customer schema");
        const revision = db.pragma("data_version", { simple: true });
        fs.closeSync(fs.openSync(backup, "wx", 0o600));
        await db.backup(backup);
        const copy = new Database(backup, { readonly: true, fileMustExist: true });
        try {
            check(copy);
            if (copy.pragma("user_version", { simple: true }) !== 1) throw Error("Backup version mismatch");
        } finally { copy.close(); }
        db.transaction(() => {
            if (db.pragma("data_version", { simple: true }) !== revision) throw Error("Customer database changed during backup");
            createChallengeSchema(db);
            verifyChallengeSchema(db);
            db.pragma("user_version = 2");
            check(db);
        }).immediate();
        return { applied: true };
    } finally { db.close(); }
}

if (require.main === module) {
    const { values } = require("node:util").parseArgs({ options: { source: { type: "string" },
        backup: { type: "string" }, "confirm-offline": { type: "boolean" } } });
    migrateChallenge({ source: values.source, backup: values.backup, confirmOffline: values["confirm-offline"] })
        .then(result => console.log(result.applied ? "Challenge migration applied after verified backup" : "Challenge migration already applied"))
        .catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { createChallengeSchema, migrateChallenge, verifyChallengeSchema };
