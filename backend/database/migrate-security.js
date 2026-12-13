"use strict";
// Offline operator tool. It does not run during server startup.
// Usage: node database/migrate-security.js apply --source <db> --backup <new-file> --rehearsal <new-file> --confirm-offline
// Recovery: node database/migrate-security.js restore --backup <existing-backup> --destination <new-file>
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const migration = require('./001-owner-security');
function args(argv) {
    const result = {};
    for (let i = 0; i < argv.length; i++) {
        const key = argv[i];
        if (!key.startsWith('--') || Object.hasOwn(result, key)) throw new Error('Invalid or duplicate argument');
        if (key === '--confirm-offline') result[key] = true;
        else {
            if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`Value required for ${key}`);
            result[key] = argv[++i];
        }
    }
    return result;
}
function existing(value, label) {
    if (!value) throw new Error(`${label} path is required`);
    const p = path.resolve(value);
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new Error(`${label} must be an existing file`);
    return p;
}
function newFile(value, label) {
    if (!value) throw new Error(`${label} path is required`);
    const p = path.resolve(value);
    if (fs.existsSync(p)) throw new Error(`${label} already exists`);
    if (!fs.existsSync(path.dirname(p))) throw new Error(`${label} parent directory is missing`);
    return p;
}
function canonicalFuture(p) {
    const result = path.join(fs.realpathSync(path.dirname(p)), path.basename(p));
    return process.platform === 'win32' ? result.toLowerCase() : result;
}
function integrity(db) {
    const result = db.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw new Error('SQLite integrity check failed');
    if (db.pragma('foreign_key_check').length) throw new Error('SQLite foreign key check failed');
}
function counts(db) {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != 'schema_migrations' ORDER BY name").all();
    return Object.fromEntries(tables.map(({name}) => [name, db.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n]));
}
function assertCounts(before, after) {
    for (const [table, count] of Object.entries(before)) {
        if (after[table] !== count) throw new Error(`Row count changed during rehearsal: ${table}`);
    }
}
async function main() {
    const [action, ...rest] = process.argv.slice(2);
    const opt = args(rest);
    if (action === 'restore') {
        if (Object.keys(opt).some(k => !['--backup','--destination'].includes(k))) throw new Error('Unknown argument');
        const backup = existing(opt['--backup'], 'Backup');
        const destination = newFile(opt['--destination'], 'Destination');
        const snapshot = new Database(backup, { readonly: true, fileMustExist: true });
        try { integrity(snapshot); await snapshot.backup(destination); } finally { snapshot.close(); }
        const copy = new Database(destination, { readonly: true, fileMustExist: true });
        try { integrity(copy); } finally { copy.close(); }
        console.log('Backup restored to a NEW file; original source was not replaced. Verify recovery before cutover.');
        return;
    }
    if (action !== 'apply' || opt['--confirm-offline'] !== true || Object.keys(opt).some(k => !['--source','--backup','--rehearsal','--confirm-offline'].includes(k))) {
        throw new Error('Use apply with --source, --backup, --rehearsal, and --confirm-offline; stop all application writers first');
    }
    const source = existing(opt['--source'], 'Source');
    const backup = newFile(opt['--backup'], 'Backup');
    const rehearsal = newFile(opt['--rehearsal'], 'Rehearsal');
    if (new Set([canonicalFuture(source), canonicalFuture(backup), canonicalFuture(rehearsal)]).size !== 3) throw new Error('Source, backup, and rehearsal must be different files');
    const db = new Database(source, { fileMustExist: true });
    try {
        integrity(db);
        const dataVersion = db.pragma('data_version', { simple: true });
        await db.backup(backup);
        const snapshot = new Database(backup, { readonly: true, fileMustExist: true });
        let originalCounts;
        try { integrity(snapshot); originalCounts = counts(snapshot); await snapshot.backup(rehearsal); } finally { snapshot.close(); }
        const trial = new Database(rehearsal, { fileMustExist: true });
        try {
            trial.pragma('foreign_keys = ON');
            migration.up(trial); migration.verify(trial); integrity(trial);
            assertCounts(originalCounts, counts(trial));
        } finally { trial.close(); }
        migration.up(db, () => {
            if (db.pragma('data_version', { simple: true }) !== dataVersion) throw new Error('Source changed since backup; stop writers and use new backup paths');
            integrity(db);
            assertCounts(originalCounts, counts(db));
        }, () => {
            migration.verify(db);
            integrity(db);
            assertCounts(originalCounts, counts(db));
        });
        migration.verify(db); integrity(db);
        console.log('Backup verified, migration rehearsed on independent copy, and source migration completed. Sessions and challenges were revoked.');
    } finally { db.close(); }
}
main().catch(error => { console.error(`Migration stopped: ${error.message}`); process.exitCode = 1; });
