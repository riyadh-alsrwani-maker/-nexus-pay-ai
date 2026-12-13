"use strict";
const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");
const migration = require("./001-owner-security");
const databasePath = path.resolve(process.env.DATABASE_PATH || path.join(__dirname, "nexus.db"));
const schemaPath = path.join(__dirname, "schema.sql");
const exists = fs.existsSync(databasePath);
// Never mutate or initialize an existing unverified database at application startup.
if (exists) {
    const probe = new Database(databasePath, { readonly: true, fileMustExist: true });
    try {
        if (!migration.isApplied(probe)) throw new Error("Security migration is required; use the documented offline migration process");
        migration.verify(probe);
    } finally { probe.close(); }
} else if (process.env.NODE_ENV === "production" || process.env.NEXUS_INIT_NEW_DATABASE !== "true" || !process.env.DATABASE_PATH) {
    throw new Error("Database not found: set DATABASE_PATH and NEXUS_INIT_NEW_DATABASE=true for an explicitly approved non-production new database");
}
// Exclusive creation avoids accidentally initializing a file created after the check.
if (!exists) fs.closeSync(fs.openSync(databasePath, "wx", 0o600));
const db = new Database(databasePath, { fileMustExist: true });
try {
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 5000");
    if (!exists) {
        db.exec(fs.readFileSync(schemaPath, "utf8"));
        migration.up(db);
    }
    migration.verify(db);
} catch (error) { db.close(); throw error; }
module.exports = db;
