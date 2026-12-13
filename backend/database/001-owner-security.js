"use strict";

// Additive, transactional security migration. Existing security columns and rows
// are retained. Legacy bearer sessions and challenges are invalidated.
const version = 1;
const name = "owner_security_v1";

function columns(db, table) {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if (!exists) throw new Error(`Required table missing: ${table}`);
    return new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map(row => row.name));
}
function requireColumns(db, table, required) {
    const present = columns(db, table);
    for (const column of required) if (!present.has(column)) throw new Error(`Required column missing: ${table}.${column}`);
}
function add(db, table, column, definition) {
    if (!columns(db, table).has(column)) db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition}`);
}
function verify(db) {
    requireColumns(db, 'users', ['id','email','password_hash','role','account_status','mfa_enabled','mfa_secret_encrypted','mfa_pending_secret_encrypted','mfa_last_verified_step','mfa_enabled_at']);
    requireColumns(db, 'owner_sessions', ['id','user_id','token_hash','expires_at','last_seen_at','revoked_at','session_type','mfa_verified_at']);
    requireColumns(db, 'owner_login_challenges', ['id','user_id','token_hash','created_at','expires_at','attempts','consumed_at','revoked_at']);
}
function isApplied(db) {
    const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
    if (!table) return false;
    const row = db.prepare('SELECT name FROM schema_migrations WHERE version = ?').get(version);
    return Boolean(row && row.name === name);
}
function up(db, precondition = null, postcondition = null) {
    const migrate = db.transaction(() => {
        if (precondition) precondition();
        db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
        const existing = db.prepare('SELECT name FROM schema_migrations WHERE version = ?').get(version);
        if (existing) {
            if (existing.name !== name) throw new Error('Conflicting migration version');
            verify(db);
            if (postcondition) postcondition();
            return;
        }
        requireColumns(db, 'users', ['id','email','password_hash','role','account_status']);
        requireColumns(db, 'owner_sessions', ['id','user_id','token_hash','created_at','expires_at','last_seen_at','revoked_at']);
        for (const [column, definition] of [
            ['mfa_enabled','INTEGER NOT NULL DEFAULT 0 CHECK (mfa_enabled IN (0, 1))'],
            ['mfa_secret_encrypted','TEXT'], ['mfa_pending_secret_encrypted','TEXT'],
            ['mfa_last_verified_step','INTEGER'], ['mfa_enabled_at','TEXT']
        ]) add(db, 'users', column, definition);
        add(db, 'owner_sessions', 'session_type', "TEXT NOT NULL DEFAULT 'legacy' CHECK (session_type IN ('legacy','mfa_setup','owner_full'))");
        add(db, 'owner_sessions', 'mfa_verified_at', 'TEXT');
        const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='owner_login_challenges'").get();
        if (!table) db.exec(`CREATE TABLE owner_login_challenges (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
            token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
            consumed_at TEXT, revoked_at TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`);
        else {
            requireColumns(db, 'owner_login_challenges', ['id','user_id','token_hash','created_at','expires_at']);
            const old = columns(db, 'owner_login_challenges');
            add(db, 'owner_login_challenges', 'attempts', 'INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10)');
            add(db, 'owner_login_challenges', 'consumed_at', 'TEXT');
            add(db, 'owner_login_challenges', 'revoked_at', 'TEXT');
            if (old.has('used_at')) db.exec('UPDATE owner_login_challenges SET consumed_at = COALESCE(consumed_at, used_at) WHERE used_at IS NOT NULL');
        }
        db.exec('CREATE INDEX IF NOT EXISTS idx_owner_sessions_security_v1 ON owner_sessions(user_id, session_type, revoked_at)');
        db.exec('CREATE INDEX IF NOT EXISTS idx_owner_login_challenges_security_v1 ON owner_login_challenges(user_id, expires_at)');
        const now = new Date().toISOString();
        db.prepare("UPDATE owner_sessions SET revoked_at = ? WHERE revoked_at IS NULL").run(now);
        db.prepare('UPDATE owner_login_challenges SET revoked_at = ? WHERE revoked_at IS NULL').run(now);
        verify(db);
        db.prepare('INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)').run(version, name, now);
        if (postcondition) postcondition();
    });
    migrate.immediate();
}
module.exports = { version, name, up, verify, isApplied };
