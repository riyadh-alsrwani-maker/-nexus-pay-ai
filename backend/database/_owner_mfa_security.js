"use strict";

// ======================================================
// NEXUS PAY AI
// Migration 001: Owner MFA Security Infrastructure
// ======================================================

function getColumns(db, tableName) {
    const rows = db.prepare(
        `PRAGMA table_info("${tableName}")`
    ).all();

    return new Set(rows.map(column => column.name));
}

function addColumnIfMissing(db, tableName, columnName, definition) {
    const columns = getColumns(db, tableName);

    if (columns.has(columnName)) {
        return;
    }

    db.exec(`
        ALTER TABLE "${tableName}"
        ADD COLUMN "${columnName}" ${definition}
    `);
}

function requireTable(db, tableName) {
    const result = db.prepare(`
        SELECT name
        FROM sqlite_master
        WHERE type = 'table'
          AND name = ?
        LIMIT 1
    `).get(tableName);

    if (!result) {
        throw new Error(
            `Required database table is missing: ${tableName}`
        );
    }
}

function up(db) {
    requireTable(db, "users");
    requireTable(db, "owner_sessions");

    // Owner MFA fields

    addColumnIfMissing(
        db,
        "users",
        "mfa_enabled",
        "INTEGER NOT NULL DEFAULT 0 CHECK (mfa_enabled IN (0, 1))"
    );

    addColumnIfMissing(
        db,
        "users",
        "mfa_secret_encrypted",
        "TEXT"
    );

    addColumnIfMissing(
        db,
        "users",
        "mfa_pending_secret_encrypted",
        "TEXT"
    );

    addColumnIfMissing(
        db,
        "users",
        "mfa_last_verified_step",
        "INTEGER"
    );

    addColumnIfMissing(
        db,
        "users",
        "mfa_enabled_at",
        "TEXT"
    );

    // Owner session security

    addColumnIfMissing(
        db,
        "owner_sessions",
        "session_type",
        "TEXT NOT NULL DEFAULT 'legacy' CHECK (" +
        "session_type IN ('legacy', 'mfa_setup', 'owner_full')" +
        ")"
    );

    addColumnIfMissing(
        db,
        "owner_sessions",
        "mfa_verified_at",
        "TEXT"
    );

    // Login MFA challenges

    db.exec(`
        CREATE TABLE IF NOT EXISTS owner_login_challenges (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0
                CHECK (attempts >= 0 AND attempts <= 10),
            consumed_at TEXT,
            revoked_at TEXT,
            FOREIGN KEY (user_id)
                REFERENCES users(id)
                ON DELETE CASCADE
        )
    `);

    // Security indexes

    db.exec(`
        CREATE INDEX IF NOT EXISTS
        idx_owner_sessions_type
        ON owner_sessions (
            user_id,
            session_type,
            revoked_at
        )
    `);

    db.exec(`
        CREATE INDEX IF NOT EXISTS
        idx_owner_login_challenges_user
        ON owner_login_challenges (
            user_id,
            expires_at
        )
    `);

    db.exec(`
        CREATE INDEX IF NOT EXISTS
        idx_owner_login_challenges_expiry
        ON owner_login_challenges (expires_at)
    `);

    // Invalidate sessions created before MFA security.

    db.prepare(`
        UPDATE owner_sessions
        SET revoked_at = COALESCE(revoked_at, ?)
        WHERE session_type = 'legacy'
    `).run(new Date().toISOString());

    // Verify migration structure.

    const userColumns = getColumns(db, "users");
    const sessionColumns = getColumns(db, "owner_sessions");

    const requiredUserColumns = [
        "mfa_enabled",
        "mfa_secret_encrypted",
        "mfa_pending_secret_encrypted",
        "mfa_last_verified_step",
        "mfa_enabled_at"
    ];

    const requiredSessionColumns = [
        "session_type",
        "mfa_verified_at"
    ];

    for (const column of requiredUserColumns) {
        if (!userColumns.has(column)) {
            throw new Error(
                `MFA migration verification failed: users.${column}`
            );
        }
    }

    for (const column of requiredSessionColumns) {
        if (!sessionColumns.has(column)) {
            throw new Error(
                `MFA migration verification failed: owner_sessions.${column}`
            );
        }
    }

    const challengeTable = db.prepare(`
        SELECT name
        FROM sqlite_master
        WHERE type = 'table'
          AND name = 'owner_login_challenges'
    `).get();

    if (!challengeTable) {
        throw new Error(
            "MFA migration verification failed: challenge table missing."
        );
    }
}

module.exports = {
    version: 1,
    up
};
