"use strict";

const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");

if (process.env.NEXUS_CLOUD_STAGING !== "true" || !/^[a-f0-9]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY ?? "")) {
    throw new Error("Staging marker and independent staging MFA key are required");
}
const directory = mkdtempSync(join(tmpdir(), "nexus-cloud-staging-"));
const settings = {
    NODE_ENV: "production", HOST: process.env.NEXUS_STAGING_LOOPBACK === "true" ? "127.0.0.1" : "0.0.0.0", PORT: process.env.PORT ?? "8080",
    DATABASE_PATH: join(directory, "owner.sqlite"), NEXUS_CUSTOMER_DB_PATH: join(directory, "customers.sqlite"), NEXUS_INIT_NEW_DATABASE: "false",
    NEXUS_AI_QUEUE_PATH: join(directory, "queue.sqlite"), NEXUS_TRADING_LEDGER_PATH: join(directory, "trading.sqlite"), NEXUS_EXECUTION_LEDGER_PATH: join(directory, "execution.sqlite"), NEXUS_AI_REMOTE_ENABLED: "false",
    NEXUS_AI_EXTERNAL_AUTHORIZED: "false", NEXUS_AI_LOCAL_URL: "", NEXUS_AI_LOCAL_MODEL: "",
    NEXUS_AI_LOCAL_API_KEY: "", NEXUS_REVENUE_WORLD_BANK_COUNTRIES: "", NEXUS_REVENUE_INPUT_DIR: "",
    NEXUS_REVENUE_TRACKING_PATH: "", NEXUS_WORLD_BANK_STATE_PATH: "", NEXUS_OWNER_OTP_CHANNEL: "email",
    NEXUS_OWNER_BANK_IBAN: "", NEXUS_OWNER_BANK_EMAIL: "", NEXUS_AI_RESEARCH_RADAR: "false",
    NEXUS_OWNER_SMS_AUTH: "false", NEXUS_WALLET_BALANCE_SNAPSHOT: "", NEXUS_OWNER_INVESTMENT_LINKS_PATH: "",
    NEXUS_OWNER_WALLET_REGISTRY: join(directory, "no-owner-wallets.json"), NEXUS_AI_AUDIT_CHECKPOINT_PATH: ""
};
Object.assign(process.env, settings);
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
process.env.NEXUS_GROWTH_ENABLED = "true";
process.env.NEXUS_UNIVERSITY_ENABLED = "true";
const app = require("../backend/server");
const db = require("../backend/database/db");
const server = app.listen(settings.PORT, settings.HOST, () => console.log("Synthetic staging portal listening"));
process.once("SIGTERM", () => server.close(() => {
    app.locals.closeRevenue();
    app.locals.closeGrowth();
    app.locals.closeUniversity();
    app.locals.closeTrading();
    app.locals.closeExecution();
    app.locals.closeMarket();
    app.locals.closeCustomers();
    app.locals.closeAgentQueue();
    db.close();
}));
