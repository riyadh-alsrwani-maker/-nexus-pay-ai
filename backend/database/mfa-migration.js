"use strict";

module.exports = function migrateMfaDatabase(db) {
    const columns = db.prepare(
        "PRAGMA table_info(users)"
    ).all();

    const existingColumns = new Set(
        columns.map(column => column.name)
    );

    const migrations = [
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

    const migrate = db.transaction(() => {
        for (const migration of migrations) {
            if (!existingColumns.has(migration.name)) {
                db.exec(migration.sql);
            }
        }
    });

    migrate();

    console.log("NEXUS MFA database migration completed");
};
