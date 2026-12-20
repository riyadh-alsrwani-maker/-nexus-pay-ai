"use strict";

const { chownSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { basename, isAbsolute, join } = require("node:path");
const { spawnSync } = require("node:child_process");

if (process.env.NEXUS_CLOUD_STAGING !== "true" || !/^[a-f0-9]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY ?? "")) {
    throw new Error("Staging marker and independent staging MFA key are required");
}
let volume = process.env.NEXUS_STAGING_VOLUME;
if (process.getuid?.() === 0 && process.env.RAILWAY_VOLUME_MOUNT_PATH) {
    const mount = "/railway-data";
    if (volume !== mount || process.env.RAILWAY_VOLUME_MOUNT_PATH !== mount || !lstatSync(mount).isDirectory()) {
        throw new Error("Unexpected Railway staging volume configuration");
    }
    volume = join(mount, "nexus");
    if (!existsSync(volume)) {
        mkdirSync(volume, { mode: 0o700 });
        chownSync(volume, 1000, 1000);
    }
    const storage = lstatSync(volume);
    if (!storage.isDirectory() || storage.uid !== 1000 || storage.gid !== 1000 || (storage.mode & 0o077)) {
        throw new Error("Railway staging volume has unexpected permissions");
    }
    process.setgroups([]);
    process.setgid(1000);
    process.setuid(1000);
}
if (volume && (!isAbsolute(volume) || !lstatSync(volume).isDirectory())) {
    throw new Error("NEXUS_STAGING_VOLUME must point to an existing mounted directory");
}
const durableDirectory = volume && join(volume, "nexus-synthetic-v1");
const readyMarker = "synthetic-staging-v1";
function verifyDurableDirectory(directory) {
    if (!lstatSync(directory).isDirectory() ||
        !["owner.sqlite", "customers.sqlite", "queue.sqlite", ".nexus-staging"].every(
            name => existsSync(join(directory, name)) && lstatSync(join(directory, name)).isFile()) ||
        readFileSync(join(directory, ".nexus-staging"), "utf8") !== readyMarker) {
        throw new Error("Refusing to start with an incomplete or unrecognized staging directory");
    }
}
const reuseStores = Boolean(durableDirectory && existsSync(durableDirectory));
if (reuseStores) verifyDurableDirectory(durableDirectory);
const directory = reuseStores ? durableDirectory : mkdtempSync(join(volume || tmpdir(), "nexus-cloud-staging-"));
const bankReviewEnabled = process.env.NEXUS_STAGING_BANK_REVIEW === "true";
const settings = {
    NODE_ENV: "production", HOST: process.env.NEXUS_STAGING_LOOPBACK === "true" ? "127.0.0.1" : "0.0.0.0", PORT: process.env.PORT ?? "8080",
    DATABASE_PATH: join(directory, "owner.sqlite"), NEXUS_CUSTOMER_DB_PATH: join(directory, "customers.sqlite"), NEXUS_INIT_NEW_DATABASE: "false",
    NEXUS_AI_QUEUE_PATH: join(directory, "queue.sqlite"), NEXUS_AI_REMOTE_ENABLED: "false",
    NEXUS_AI_EXTERNAL_AUTHORIZED: "false", NEXUS_AI_LOCAL_URL: "", NEXUS_AI_LOCAL_MODEL: "",
    NEXUS_AI_LOCAL_API_KEY: "", NEXUS_REVENUE_WORLD_BANK_COUNTRIES: process.env.NEXUS_REVENUE_WORLD_BANK_COUNTRIES ?? "ARE,EGY", NEXUS_REVENUE_INPUT_DIR: "",
    NEXUS_REVENUE_TRACKING_PATH: "", NEXUS_WORLD_BANK_STATE_PATH: "", NEXUS_OWNER_OTP_CHANNEL: "email",
    NEXUS_OWNER_BANK_IBAN: bankReviewEnabled ? process.env.NEXUS_OWNER_BANK_IBAN ?? "" : "",
    NEXUS_OWNER_BANK_EMAIL: bankReviewEnabled ? process.env.NEXUS_OWNER_BANK_EMAIL ?? "" : "",
    NEXUS_AI_RESEARCH_RADAR: process.env.NEXUS_AI_RESEARCH_RADAR ?? "true",
    // Read-only public gold candles (PAXG/USDT) for the 3D command center and the agents' demo account.
    NEXUS_MARKET_DATA_ENABLED: process.env.NEXUS_MARKET_DATA_ENABLED ?? "true",
    NEXUS_OWNER_SMS_AUTH: "false", NEXUS_WALLET_BALANCE_SNAPSHOT: "", NEXUS_OWNER_INVESTMENT_LINKS_PATH: "",
    NEXUS_OWNER_WALLET_REGISTRY: join(directory, "no-owner-wallets.json"), NEXUS_AI_AUDIT_CHECKPOINT_PATH: ""
};
if (!reuseStores) {
    const setup = spawnSync(process.execPath, ["-e", "require(process.argv[1]).close()", require.resolve("../backend/database/db")], {
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_PATH: process.env.NODE_PATH, NODE_ENV: "development",
            DATABASE_PATH: settings.DATABASE_PATH, NEXUS_INIT_NEW_DATABASE: "true" }, stdio: "inherit"
    });
    if (setup.status !== 0) throw new Error("Could not initialize dedicated synthetic staging database");

    const growth = spawnSync(process.execPath, ["-e", `
        const [queueModule, growthModule, source, backup] = process.argv.slice(1);
        require(queueModule).openAgentQueue(source).close();
        require(growthModule).migrateGrowthStore({ source, backup, confirmOffline: true })
            .catch(() => { process.exitCode = 1; });
    `, require.resolve("../backend/agents/queue"), require.resolve("../backend/services/growthStore"),
        settings.NEXUS_AI_QUEUE_PATH, join(directory, "before-growth.sqlite")],
    { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_PATH: process.env.NODE_PATH }, stdio: "inherit" });
    if (growth.status !== 0) throw new Error("Synthetic growth migration failed");

    const customers = spawnSync(process.execPath, ["-e", `
        const [store, migration, source, directory] = process.argv.slice(1);
        const { join } = require("node:path");
        require(store).openCustomerStore(source).close();
        const { migrateEnterprise } = require(migration);
        (async () => {
            await migrateEnterprise({ source, backup: join(directory, "before-enterprise.sqlite"), confirmOffline: true });
            await migrateEnterprise({ source, backup: join(directory, "before-university.sqlite"), confirmOffline: true, universityNetwork: true });
        })().catch(() => { process.exitCode = 1; });
    `, require.resolve("../backend/services/customerStore"), require.resolve("../backend/services/enterpriseMigration"),
        settings.NEXUS_CUSTOMER_DB_PATH, directory],
    { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_PATH: process.env.NODE_PATH }, stdio: "inherit" });
    if (customers.status !== 0) throw new Error("Synthetic customer migrations failed");

    if (durableDirectory) {
        writeFileSync(join(directory, ".nexus-staging"), readyMarker, { flag: "wx", mode: 0o600 });
        renameSync(directory, durableDirectory);
        verifyDurableDirectory(durableDirectory);
        for (const key of ["DATABASE_PATH", "NEXUS_CUSTOMER_DB_PATH", "NEXUS_AI_QUEUE_PATH", "NEXUS_OWNER_WALLET_REGISTRY"]) {
            settings[key] = join(durableDirectory, basename(settings[key]));
        }
    }
}
try {
    writeFileSync(settings.NEXUS_OWNER_WALLET_REGISTRY, "[]\n", { flag: "wx", mode: 0o600 });
} catch (error) {
    if (error.code !== "EEXIST") throw error;
}
Object.assign(process.env, settings);
process.env.NEXUS_GROWTH_ENABLED = "true";
process.env.NEXUS_UNIVERSITY_ENABLED = "true";
const modelRequested = process.env.NEXUS_STAGING_LOCAL_MODEL === "true";
const modelFilesPresent = modelRequested && [process.env.NEXUS_MODEL_EXECUTABLE, process.env.NEXUS_MODEL_WEIGHTS]
    .every(file => file && isAbsolute(file) && existsSync(file) && lstatSync(file).isFile());
if (modelRequested && !modelFilesPresent) {
    console.warn("Local model files unavailable; starting staging portal without inference");
}
if (modelFilesPresent) {
    process.env.NEXUS_AI_LOCAL_URL = "http://127.0.0.1:8091/v1/chat/completions";
    process.env.NEXUS_AI_LOCAL_MODEL = "nexus-smollm2";
    process.env.NEXUS_AI_LOCAL_API_KEY = require("node:crypto").randomBytes(32).toString("hex");
    process.env.NEXUS_AI_LOCAL_PROTOCOL = "openai";
    require("../backend/supervise-local");
    return;
}
const app = require("../backend/server");
const db = require("../backend/database/db");
const server = app.listen(settings.PORT, settings.HOST, () => console.log("Synthetic staging portal listening"));
process.once("SIGTERM", () => server.close(() => {
    app.locals.closeRevenue();
    app.locals.closeGrowth();
    app.locals.closeUniversity();
    app.locals.closeCustomers();
    app.locals.closeAgentQueue();
    db.close();
}));
