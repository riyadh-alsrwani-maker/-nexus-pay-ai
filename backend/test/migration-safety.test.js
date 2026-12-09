"use strict";
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');
const schema = fs.readFileSync(path.join(__dirname, '../database/schema.sql'), 'utf8');
const legacy = require('../database/mfa-migration');
const migration = require('../database/001-owner-security');
const cli = path.join(__dirname, '../database/migrate-security.js');
function run(args) { return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: process.env }); }

test('offline migration backs up, rehearses and preserves legacy rows; restoration never overwrites source', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-migration-test-'));
    const source = path.join(dir, 'legacy.sqlite');
    const backup = path.join(dir, 'backup.sqlite');
    const rehearsal = path.join(dir, 'rehearsal.sqlite');
    const restored = path.join(dir, 'restored.sqlite');
    const db = new Database(source);
    try {
        db.pragma('foreign_keys = ON'); db.exec(schema); legacy(db);
        db.exec("INSERT INTO users(email,password_hash,role,account_status) VALUES ('test@example.invalid','example','owner','active'); INSERT INTO owner_sessions(user_id,token_hash,expires_at) VALUES (1,'session-test','2099-01-01'); INSERT INTO owner_login_challenges(user_id,token_hash,expires_at,used_at) VALUES (1,'challenge-test','2099-01-01','2020-01-01')");
    } finally { db.close(); }
    const result = run(['apply', '--source', source, '--backup', backup, '--rehearsal', rehearsal, '--confirm-offline']);
    assert.equal(result.status, 0, result.stderr);
    const migrated = new Database(source, { readonly: true, fileMustExist: true });
    try {
        assert.equal(migrated.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
        assert.ok(migrated.prepare('SELECT revoked_at FROM owner_sessions').get().revoked_at);
        const challenge = migrated.prepare('SELECT * FROM owner_login_challenges').get();
        assert.equal(challenge.used_at, '2020-01-01');
        assert.equal(challenge.consumed_at, '2020-01-01');
        assert.ok(challenge.revoked_at);
        assert.equal(migrated.pragma('integrity_check', { simple: true }), 'ok');
        assert.deepEqual(migrated.pragma('foreign_key_check'), []);
        migration.verify(migrated);
    } finally { migrated.close(); }
    const recovered = run(['restore', '--backup', backup, '--destination', restored]);
    assert.equal(recovered.status, 0, recovered.stderr);
    const copy = new Database(restored, { readonly: true, fileMustExist: true });
    try {
        assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
        assert.equal(copy.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='schema_migrations'").get().n, 0);
    } finally { copy.close(); }
    assert.notEqual(run(['restore', '--backup', backup, '--destination', source]).status, 0);
});

test('failed migration postcondition rolls back every schema change', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-migration-rollback-'));
    const db = new Database(path.join(dir, 'test.sqlite'));
    try {
        db.exec(schema);
        assert.throws(() => migration.up(db, null, () => { throw new Error('simulated check failure'); }), /simulated check failure/);
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='schema_migrations'").get().n, 0);
        assert.equal(db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'mfa_enabled'), false);
    } finally { db.close(); }
});

test('database startup refuses existing unmigrated databases without changing them and requires explicit non-production initialization', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-startup-test-'));
    const legacyPath = path.join(dir, 'legacy.sqlite');
    const db = new Database(legacyPath); db.exec(schema); db.close();
    const before = fs.readFileSync(legacyPath);
    const modulePath = path.join(__dirname, '../database/db.js');
    function start(file, env) {
        return spawnSync(process.execPath, ['-e', 'require(process.argv[1]).close()', modulePath], {
            env: { ...process.env, DATABASE_PATH: file, ...env }, encoding: 'utf8'
        });
    }
    assert.notEqual(start(legacyPath, { NODE_ENV: 'test', NEXUS_INIT_NEW_DATABASE: 'true' }).status, 0);
    assert.deepEqual(fs.readFileSync(legacyPath), before);
    const newPath = path.join(dir, 'must-not-be-created.sqlite');
    assert.notEqual(start(newPath, { NODE_ENV: 'test', NEXUS_INIT_NEW_DATABASE: 'false' }).status, 0);
    assert.equal(fs.existsSync(newPath), false);
    assert.notEqual(start(newPath, { NODE_ENV: 'production', NEXUS_INIT_NEW_DATABASE: 'true' }).status, 0);
    assert.equal(fs.existsSync(newPath), false);
});
