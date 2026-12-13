"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { openCustomerStore } = require("../services/customerStore");
const { createChallenge } = require("../services/challenge");
const curriculum = require("../services/challengeCurriculum");
const { subscriptionCatalog } = require("../services/subscriptionCatalog");
const { migrateChallenge } = require("../services/challengeMigration");
const Database = require("better-sqlite3");

test("offline challenge migration preserves existing customer records and verifies its backup", async () => {
    const directory = mkdtempSync(join(tmpdir(), "nexus-challenge-migration-"));
    const source = join(directory, "legacy.sqlite");
    const backup = join(directory, "backup.sqlite");
    try {
        const prior = new Database(source);
        try {
            prior.exec(`PRAGMA application_id=1314410563; PRAGMA user_version=1;
                CREATE TABLE customers(id INTEGER PRIMARY KEY,email TEXT);
                INSERT INTO customers VALUES(1,'preserved@example.test');`);
        } finally { prior.close(); }
        await assert.rejects(migrateChallenge({ source, backup }), /offline/i);
        assert.deepEqual(await migrateChallenge({ source, backup, confirmOffline: true }), { applied: true });
        assert.deepEqual(await migrateChallenge({ source, backup, confirmOffline: true }), { applied: false });
        const restored = new Database(backup, { readonly: true });
        const migrated = openCustomerStore(source);
        try {
            assert.deepEqual(restored.prepare("SELECT * FROM customers").all(), migrated.prepare("SELECT * FROM customers").all());
            assert.equal(restored.pragma("user_version", { simple: true }), 1);
            assert.equal(migrated.pragma("user_version", { simple: true }), 2);
        } finally { migrated.close(); restored.close(); }
    } finally { rmSync(directory, { recursive: true }); }
});

test("challenge progress and referral points are validated, persistent and owner analytics stay aggregate", () => {
    const directory = mkdtempSync(join(tmpdir(), "nexus-challenge-"));
    const path = join(directory, "customers.sqlite");
    let db = openCustomerStore(path);
    const clockStart = Date.UTC(2026, 11, 11);
    let now = clockStart;
    let challenge = createChallenge(db, () => now);
    try {
        db.exec(`INSERT INTO customers (id,email,password_hash,name,language,verified) VALUES
            (1,'inviter@example.test','fixture','Inviter','ar',1),(2,'guest@example.test','fixture','Guest','en',1)`);
        const inviter = challenge.enroll(1);
        assert.equal(challenge.enroll(1).inviteCode, inviter.inviteCode);
        challenge.registration(1, inviter.inviteCode);
        challenge.registration(2, inviter.inviteCode);
        challenge.registration(2, inviter.inviteCode);
        assert.equal(db.prepare("SELECT count(*) AS n FROM challenge_referrals").get().n, 1);
        const enrolled = challenge.enroll(2);
        assert.equal(enrolled.lesson.answer, undefined);
        assert.equal(challenge.complete(2, 2, 0).code, 409);
        const correctIndex = (id, day) => challenge.status(id).lesson.options.findIndex(option =>
            option.en === day.options[day.answer].en);
        const wrong = (correctIndex(1, curriculum[0]) + 1) % 3;
        for (let count = 0; count < 3; count++) assert.equal(challenge.complete(1, 1, wrong).code, 422);
        assert.equal(challenge.complete(1, 1, correctIndex(1, curriculum[0])).code, 429);
        for (const day of curriculum) {
            now = clockStart + (day.day - 1) * 86_400_000;
            assert.ok(day.question.ar && day.question.en && day.options.every(item => item.ar && item.en));
            assert.equal(challenge.complete(2, day.day, correctIndex(2, day)).code, 200);
            assert.equal(challenge.complete(2, day.day, day.answer).code, 409);
            assert.equal(challenge.status(1).points, day.day >= 5 ? 25 : 0);
        }
        assert.equal(challenge.status(2).points, 300);
        assert.equal(challenge.status(2).nextDay, null);
        assert.equal(challenge.status(1).completed.length, 0);
        assert.equal(challenge.visit("a".repeat(32), "referral"), true);
        assert.equal(challenge.visit("a".repeat(32), "other"), true);
        assert.equal(challenge.visit("b".repeat(32), "personal-id"), false);
        db.close();
        db = openCustomerStore(path);
        challenge = createChallenge(db, () => now);
        const overview = challenge.summary();
        assert.equal(overview.visits, 1);
        assert.equal(overview.completeRate, 0.5);
        assert.equal(overview.qualifiedReferrals, 1);
        assert.equal(overview.attributedRevenue, null);
        assert.equal(subscriptionCatalog().checkoutAvailable, false);
    } finally {
        if (db.open) db.close();
        rmSync(directory, { recursive: true });
    }
});
