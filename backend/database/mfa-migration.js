"use strict";

module.exports = function migrateMfaDatabase(db) {
    const userColumns = db.prepare(
        "PRAGMA table_info(users)"
    ).all();

    const existingUserColumns = new Set(
        userColumns.map(column => column.name)
    );

    const sessionColumns = db.prepare(
        "PRAGMA table_info(owner_sessions)"
    ).all();

    const existingSessionColumns = new Set(
        sessionColumns.map(column => column.name)
    );

    const migrate = db.transaction(() => {
        const userMigrations = [
            {
                name: "mfa_enabled",
                sql: "ALTER TABLE users ADD COLUMN mfa_enabled INTEGER NOT NULL DEFAULT 0"
            },
            {
                name: "mfa_secret_encrypted",
                sql: "ALTER TABLE users ADD COLUMN mfa_secret_encrypted TEXT"
            },
            {
                name: "mfa_pending_secret_encrypted",
                sql: "ALTER TABLE users ADD COLUMN mfa_pending_secret_encrypted TEXT"
            },
            {
                name: "mfa_last_verified_step",
                sql: "ALTER TABLE users ADD COLUMN mfa_last_verified_step INTEGER"
            }
        ];

        for (const migration of userMigrations) {
            if (!existingUserColumns.has(migration.name)) {
                db.exec(migration.sql);
            }
        }

        if (!existingSessionColumns.has("mfa_setup_only")) {
            db.exec(`
                ALTER TABLE owner_sessions
                ADD COLUMN mfa_setup_only INTEGER NOT NULL DEFAULT 0
            `);
        }

        db.exec(`
            CREATE TABLE IF NOT EXISTS owner_login_challenges (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                token_hash TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                expires_at TEXT NOT NULL,
                used_at TEXT,
                FOREIGN KEY (user_id)
                    REFERENCES users(id)
                    ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS
            idx_owner_login_challenges_expiry
            ON owner_login_challenges(expires_at);
        `);
    });

    migrate();

    console.log("NEXUS MFA database migration completed");
};
