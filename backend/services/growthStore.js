"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");

const version = 1;
const queueColumns = ["id", "owner_id", "input", "status", "attempts", "created_at", "updated_at"];
const growthColumns = {
    growth_schema: ["version", "applied_at"],
    growth_records: ["id", "owner_id", "kind", "payload", "dedup", "created_at"],
    growth_events: ["id", "owner_id", "action", "resource_id", "created_at"],
    growth_settings: ["owner_id", "automatic"],
    growth_runs: ["owner_id", "day"]
};
const queueTables = new Set(["agent_jobs", "agent_controls", "agent_audit", "agent_usage", "agent_daily_runs", ...Object.keys(growthColumns)]);

function checkColumns(db, table, required) {
    const columns = new Set(db.prepare("SELECT name FROM pragma_table_info(?)").all(table).map(column => column.name));
    if (!required.every(column => columns.has(column))) throw new Error("Required database schema is missing");
}

function openQueue(filename, readonly) {
    if (typeof filename !== "string" || !path.isAbsolute(filename)) throw new Error("Use an absolute queue database path");
    const info = fs.lstatSync(filename);
    if (!info.isFile() || info.nlink !== 1) throw new Error("Queue database must be an existing regular file");
    const db = new Database(filename, { readonly, fileMustExist: true, timeout: 5000 });
    try {
        const tables = listTables(db);
        if (!tables.includes("agent_jobs") || tables.some(table => !queueTables.has(table))) {
            throw new Error("Growth storage requires the dedicated agent queue database");
        }
        checkColumns(db, "agent_jobs", queueColumns);
        return db;
    } catch (error) {
        db.close();
        throw error;
    }
}

function listTables(db) {
    return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name")
        .all().map(row => row.name);
}

function verifyGrowthSchema(db) {
    for (const [table, columns] of Object.entries(growthColumns)) checkColumns(db, table, columns);
    if (!db.prepare("SELECT version FROM growth_schema WHERE version = ?").get(version) ||
        db.prepare("SELECT 1 FROM growth_schema WHERE version > ? LIMIT 1").get(version)) {
        throw new Error("Unsupported growth schema version");
    }
}

function openGrowthStore(filename, { readonly = false } = {}) {
    const db = openQueue(filename, readonly);
    try {
        verifyGrowthSchema(db);
        return db;
    } catch (error) {
        db.close();
        throw error;
    }
}

function integrity(db) {
    if (db.pragma("integrity_check", { simple: true }) !== "ok" || db.pragma("foreign_key_check").length) {
        throw new Error("SQLite integrity verification failed");
    }
}

function rowCounts(db, tables) {
    return tables.map(table => db.prepare('SELECT count(*) AS count FROM "' + table.replaceAll('"', '""') + '"')
        .safeIntegers().get().count);
}

function sameCounts(first, second) {
    return first.every((count, i) => count === second[i]);
}

async function migrateGrowthStore({ source, backup, confirmOffline } = {}) {
    if (confirmOffline !== true) throw new Error("Stop all queue writers and confirm the offline migration");
    if (typeof backup !== "string" || !path.isAbsolute(backup)) throw new Error("Use an absolute backup file path");
    const db = openQueue(source, false);
    try {
        const tables = listTables(db);
        if (tables.includes("growth_schema")) {
            verifyGrowthSchema(db);
            integrity(db);
            return { applied: false };
        }
        if (tables.some(table => Object.hasOwn(growthColumns, table))) throw new Error("Partial growth schema found");
        integrity(db);
        const dataVersion = db.pragma("data_version", { simple: true });
        const counts = rowCounts(db, tables);

        // Reserve the destination before SQLite sees it so there is no overwrite path.
        fs.closeSync(fs.openSync(backup, "wx", 0o600));
        await db.backup(backup);
        const snapshot = openQueue(backup, true);
        try {
            integrity(snapshot);
            const copiedTables = listTables(snapshot);
            if (JSON.stringify(copiedTables) !== JSON.stringify(tables) ||
                !sameCounts(counts, rowCounts(snapshot, copiedTables))) throw new Error("Backup does not match queue contents");
        } finally {
            snapshot.close();
        }

        db.transaction(() => {
            if (db.pragma("data_version", { simple: true }) !== dataVersion ||
                !sameCounts(counts, rowCounts(db, tables))) {
                throw new Error("Queue changed after backup; stop writers and use a new backup file");
            }
            db.exec(`
                CREATE TABLE growth_schema (
                    version INTEGER PRIMARY KEY,
                    applied_at TEXT NOT NULL
                );
                CREATE TABLE growth_records (
                    id TEXT PRIMARY KEY NOT NULL,
                    owner_id INTEGER NOT NULL,
                    kind TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    dedup TEXT,
                    created_at TEXT NOT NULL,
                    UNIQUE(owner_id, kind, dedup)
                );
                CREATE TABLE growth_events (
                    id INTEGER PRIMARY KEY,
                    owner_id INTEGER NOT NULL,
                    action TEXT NOT NULL,
                    resource_id TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE growth_settings (
                    owner_id INTEGER PRIMARY KEY,
                    automatic INTEGER NOT NULL CHECK(automatic IN (0, 1))
                );
                CREATE TABLE growth_runs (
                    owner_id INTEGER NOT NULL,
                    day TEXT NOT NULL,
                    PRIMARY KEY(owner_id, day)
                );
                CREATE INDEX growth_records_owner_kind_created ON growth_records(owner_id, kind, created_at);
                CREATE INDEX growth_events_owner_created ON growth_events(owner_id, created_at);
            `);
            db.prepare("INSERT INTO growth_schema (version, applied_at) VALUES (?, ?)")
                .run(version, new Date().toISOString());
            verifyGrowthSchema(db);
            integrity(db);
        }).immediate();
        return { applied: true };
    } finally {
        db.close();
    }
}

module.exports = { migrateGrowthStore, openGrowthStore };

if (require.main === module) {
    const [command, ...flags] = process.argv.slice(2);
    const options = require("node:util").parseArgs({
        args: flags,
        options: { source: { type: "string" }, backup: { type: "string" }, "confirm-offline": { type: "boolean" } }
    }).values;
    if (command !== "migrate") throw new Error("Use migrate --source <absolute queue file> --backup <new absolute file> --confirm-offline");
    migrateGrowthStore({ source: options.source, backup: options.backup, confirmOffline: options["confirm-offline"] })
        .then(({ applied }) => console.log(applied ? "Growth migration applied and backup verified." : "Growth migration already applied."))
        .catch(error => {
            console.error("Growth migration failed (" + (error.code || error.message) + ").");
            process.exitCode = 1;
        });
}
