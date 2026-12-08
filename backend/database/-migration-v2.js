"use strict";

function tableExists(db, tableName) {
    return Boolean(
        db.prepare(`
            SELECT 1
            FROM sqlite_master
            WHERE type = 'table'
              AND name = ?
            LIMIT 1
        `).get(tableName)
    );
}

function getColumns(db, tableName) {
    if (!tableExists(db, tableName)) {
        throw new Error(`Required table missing: ${tableName}`);
    }

    return new Set(
        db.prepare(`PRAGMA table_info(${tableName})`)
            .all()
            .map(column => column.name)
    );
}

function addColumnIfMissing(
    db,
    tableName,
    columnName,
    sql
) {
    const columns = getColumns(db, tableName);

    if (!columns.has(columnName)) {
        db.exec(sql);
    }
}

function verifyColumns(db, tableName, requiredColumns) {
    const columns = getColumns(db, tableName);

    for (const column of requiredColumns) {
        if (!columns.has(column)) {
            throw new Error(
                `Migration verification failed: ${tableName}.${column}`
            );
        }
    }
}

function up(db) {
    const migrate = db.transaction(() => {

        if (
            !tableExists(db, "users") ||
            !tableExists(db, "owner_sessions")
        ) {
            throw new Error(
                "Required owner security tables are missing"
            );
        }

        // User MFA fields

        addColumnIfMissing(
            db,
            "users",
            "mfa_enabled",
            `ALTER TABLE users
             ADD COLUMN mfa_enabled INTEGER NOT NULL DEFAULT 0
             CHECK (mfa_enabled IN (0, 1))`
        );

        addColumnIfMissing(
            db,
            "users",
            "mfa_secret_encrypted",
            `ALTER TABLE users
             ADD COLUMN mfa_secret_encrypted TEXT`
        );

        addColumnIfMissing(
            db,
            "users",
            "mfa_pending_secret_encrypted",
            `ALTER TABLE users
             ADD COLUMN mfa_pending_secret_encrypted TEXT`
        );

        addColumnIfMissing(
            db,
            "users",
            "mfa_last_verified_step",
            `ALTER TABLE users
             ADD COLUMN mfa_last_verified_step INTEGER`
        );

        addColumnIfMissing(
            db,
            "users",
            "mfa_enabled_at",
            `ALTER TABLE users
             ADD COLUMN mfa_enabled_at TEXT`
        );

        // Owner session security fields

        addColumnIfMissing(
            db,
            "owner_sessions",
            "session_type",
            `ALTER TABLE owner_sessions
             ADD COLUMN session_type TEXT NOT NULL DEFAULT 'legacy'
             CHECK (
                 session_type IN (
                     'legacy',
                     'mfa_setup',
                     'owner_full'
                 )
             )`
        );

        addColumnIfMissing(
            db,
            "owner_sessions",
            "mfa_verified_at",
            `ALTER TABLE owner_sessions
             ADD COLUMN mfa_verified_at TEXT`
        );

        // MFA login challenges

        db.exec(`
            CREATE TABLE IF NOT EXISTS owner_login_challenges (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                token_hash TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0
                    CHECK (attempts BETWEEN 0 AND 10),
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
            idx_owner_login_challenges_user_expiry
            ON owner_login_challenges(user_id, expires_at)
        `);

        db.exec(`
            CREATE INDEX IF NOT EXISTS
            idx_owner_login_challenges_expiry
            ON owner_login_challenges(expires_at)
        `);

        db.exec(`
            CREATE INDEX IF NOT EXISTS
            idx_owner_sessions_type
            ON owner_sessions(session_type)
        `);

        // Revoke legacy sessions

        db.prepare(`
            UPDATE owner_sessions
            SET revoked_at = ?
            WHERE session_type = 'legacy'
              AND revoked_at IS NULL
        `).run(new Date().toISOString());

        // Verify database structure

        verifyColumns(db, "users", [
            "mfa_enabled",
            "mfa_secret_encrypted",
            "mfa_pending_secret_encrypted",
            "mfa_last_verified_step",
            "mfa_enabled_at"
        ]);

        verifyColumns(db, "owner_sessions", [
            "session_type",
            "mfa_verified_at",
            "last_seen_at",
            "revoked_at"
        ]);

        verifyColumns(db, "owner_login_challenges", [
            "user_id",
            "token_hash",
            "created_at",
            "expires_at",
            "attempts",
            "consumed_at",
            "revoked_at"
        ]);
    });

    migrate.immediate();
}

module.exports = {
    version: 2,
    name: "owner_mfa_security_repair",
    up
};
