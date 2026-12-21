"use strict";
// Production entrypoint: persistent stores on NEXUS_DATA_DIR (a mounted volume), no synthetic fixtures.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const Database = require("better-sqlite3");

process.umask(0o077);
const fail = (message) => { console.error(`FATAL: ${message}`); process.exit(1); };
if (process.env.NEXUS_CLOUD_STAGING === "true") fail("staging marker must not be set in production");
if (!/^[a-f0-9]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY ?? "")) fail("MFA_ENCRYPTION_KEY (64 hex) is required");
if (process.env.NEXUS_CUSTOMER_MFA_KEY && process.env.NEXUS_CUSTOMER_MFA_KEY === process.env.MFA_ENCRYPTION_KEY) fail("customer MFA key must differ from owner key");

const dataDir = path.resolve(process.env.NEXUS_DATA_DIR || "/railway-data");
const backupDir = path.join(dataDir, "backups");
try {
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    fs.accessSync(dataDir, fs.constants.W_OK);
} catch { fail(`data directory ${dataDir} is missing or not writable (is the volume mounted?)`); }

const paths = {
    owner: path.join(dataDir, "owner.sqlite"),
    customers: path.join(dataDir, "customers.sqlite"),
    queue: path.join(dataDir, "queue.sqlite")
};
const childEnv = { PATH: process.env.PATH, NODE_PATH: process.env.NODE_PATH };
const run = (label, code, args, env = {}) => {
    const result = spawnSync(process.execPath, ["-e", code, ...args], { env: { ...childEnv, ...env }, stdio: "inherit" });
    if (result.status !== 0) fail(`${label} failed`);
};

// First start only: create missing stores. Existing files are never initialized or rewritten here.
if (!fs.existsSync(paths.owner)) {
    console.log("Creating new owner database");
    run("owner database initialization", "require(process.argv[1]).close()", [require.resolve("../backend/database/db")],
        { NODE_ENV: "development", DATABASE_PATH: paths.owner, NEXUS_INIT_NEW_DATABASE: "true" });
}
if (!fs.existsSync(paths.queue)) {
    console.log("Creating new operations queue");
    run("growth migration", `
        const [q, g, source, backup] = process.argv.slice(1);
        require(q).openAgentQueue(source).close();
        require(g).migrateGrowthStore({ source, backup, confirmOffline: true }).catch(() => { process.exitCode = 1; });
    `, [require.resolve("../backend/agents/queue"), require.resolve("../backend/services/growthStore"), paths.queue, path.join(backupDir, "before-growth.sqlite")]);
}
if (!fs.existsSync(paths.customers)) {
    console.log("Creating new customer store");
    run("customer migrations", `
        const [store, migration, source, dir] = process.argv.slice(1);
        const { join } = require("node:path");
        require(store).openCustomerStore(source).close();
        const { migrateEnterprise } = require(migration);
        (async () => {
            await migrateEnterprise({ source, backup: join(dir, "before-enterprise.sqlite"), confirmOffline: true });
            await migrateEnterprise({ source, backup: join(dir, "before-university.sqlite"), confirmOffline: true, universityNetwork: true });
        })().catch(() => { process.exitCode = 1; });
    `, [require.resolve("../backend/services/customerStore"), require.resolve("../backend/services/enterpriseMigration"), paths.customers, backupDir]);
}

Object.assign(process.env, {
    NODE_ENV: "production", HOST: "0.0.0.0", PORT: process.env.PORT ?? "8080",
    DATABASE_PATH: paths.owner, NEXUS_INIT_NEW_DATABASE: "false",
    NEXUS_CUSTOMER_DB_PATH: paths.customers, NEXUS_AI_QUEUE_PATH: paths.queue,
    NEXUS_TRUST_LOOPBACK_PROXY: process.env.NEXUS_TRUST_LOOPBACK_PROXY ?? "false",
    NEXUS_AI_REMOTE_ENABLED: process.env.NEXUS_AI_REMOTE_ENABLED ?? "false",
    NEXUS_AI_EXTERNAL_AUTHORIZED: process.env.NEXUS_AI_EXTERNAL_AUTHORIZED ?? "false",
    // Modules the owner portal relies on (agents' operations queue, university); on by default, switchable by variable.
    NEXUS_GROWTH_ENABLED: process.env.NEXUS_GROWTH_ENABLED ?? "true",
    NEXUS_UNIVERSITY_ENABLED: process.env.NEXUS_UNIVERSITY_ENABLED ?? "true",
    NEXUS_AI_RESEARCH_RADAR: process.env.NEXUS_AI_RESEARCH_RADAR ?? "false"
});

// Online backups (SQLite backup API), verified, with retention.
const keep = Number(process.env.NEXUS_BACKUP_KEEP ?? 28);
async function backupAll() {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    for (const [name, file] of Object.entries(paths)) {
        const target = path.join(backupDir, `${name}-${stamp}.sqlite`);
        const source = new Database(file, { readonly: true, fileMustExist: true });
        try { await source.backup(target); } finally { source.close(); }
        const copy = new Database(target, { readonly: true });
        try {
            if (copy.pragma("integrity_check", { simple: true }) !== "ok") throw new Error(`backup of ${name} failed integrity check`);
        } finally { copy.close(); }
        const old = fs.readdirSync(backupDir).filter((f) => f.startsWith(`${name}-`)).sort().slice(0, -keep);
        for (const f of old) fs.rmSync(path.join(backupDir, f), { force: true });
    }
    console.log("Backup completed");
}
const runBackup = () => backupAll().catch((error) => console.error("BACKUP FAILED:", error.message));

const app = require("../backend/server");
const db = require("../backend/database/db");
const server = app.listen(process.env.PORT, process.env.HOST, () => console.log("MIRACLE production listening"));
runBackup();
const timers = [setInterval(runBackup, Number(process.env.NEXUS_BACKUP_INTERVAL_MS ?? 6 * 3600 * 1000))];

// Self-healing: if the database stops answering, exit so the platform restarts the service.
let failures = 0;
timers.push(setInterval(() => {
    try { db.prepare("SELECT 1").get(); failures = 0; }
    catch { if (++failures >= 3) { console.error("Database health check failed 3 times; exiting for restart"); process.exit(1); } }
}, 30000));
timers.forEach((t) => t.unref());

process.once("SIGTERM", () => server.close(() => {
    app.locals.closeRevenue?.(); app.locals.closeGrowth?.(); app.locals.closeUniversity?.();
    app.locals.closeCustomers?.(); app.locals.closeAgentQueue?.(); db.close();
}));
