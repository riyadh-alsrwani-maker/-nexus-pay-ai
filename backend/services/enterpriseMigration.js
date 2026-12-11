"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");

function createEnterpriseSchema(db) {
    db.exec(`CREATE TABLE enterprises (
        id TEXT PRIMARY KEY, founder INTEGER UNIQUE NOT NULL REFERENCES customers(id),
        name TEXT NOT NULL, industry TEXT NOT NULL, region TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','verified','rejected')),
        verification_ref TEXT, created INTEGER NOT NULL
    );
    CREATE TABLE enterprise_requests (
        id TEXT PRIMARY KEY, enterprise_id TEXT NOT NULL REFERENCES enterprises(id),
        specialty TEXT NOT NULL, description TEXT NOT NULL, plan TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('quality_review','approval_required')),
        created INTEGER NOT NULL
    );
    CREATE INDEX enterprise_requests_scope ON enterprise_requests(enterprise_id,created);
    CREATE TABLE enterprise_audit (
        id INTEGER PRIMARY KEY, enterprise_id TEXT NOT NULL REFERENCES enterprises(id),
        actor TEXT NOT NULL, action TEXT NOT NULL, resource TEXT NOT NULL, created INTEGER NOT NULL
    );`);
}

function verifyEnterpriseSchema(db) {
    db.prepare("SELECT id,founder,name,industry,region,status,verification_ref,created FROM enterprises LIMIT 0");
    db.prepare("SELECT id,enterprise_id,specialty,description,plan,status,created FROM enterprise_requests LIMIT 0");
    db.prepare("SELECT id,enterprise_id,actor,action,resource,created FROM enterprise_audit LIMIT 0");
}

function check(db, version) {
    if (db.pragma("application_id", { simple: true }) !== 1314410563 ||
        db.pragma("user_version", { simple: true }) !== version ||
        db.pragma("quick_check", { simple: true }) !== "ok" || db.pragma("foreign_key_check").length) {
        throw Error("Unexpected or inconsistent customer schema");
    }
    require("./challengeMigration").verifyChallengeSchema(db);
}

async function migrateEnterprise({ source, backup, confirmOffline }) {
    if (!confirmOffline || !path.isAbsolute(source ?? "") || !path.isAbsolute(backup ?? "")) throw Error("Confirm offline migration with absolute paths");
    const stat = fs.lstatSync(source);
    if (!stat.isFile() || stat.nlink !== 1) throw Error("Customer database must be an existing regular file");
    const db = new Database(source, { fileMustExist: true });
    try {
        db.pragma("foreign_keys=ON");
        if (db.pragma("user_version", { simple: true }) === 3) {
            check(db, 3);
            verifyEnterpriseSchema(db);
            return false;
        }
        check(db, 2);
        const revision = db.pragma("data_version", { simple: true });
        fs.closeSync(fs.openSync(backup, "wx", 0o600));
        await db.backup(backup);
        const copy = new Database(backup, { readonly: true, fileMustExist: true });
        try { check(copy, 2); } finally { copy.close(); }
        db.transaction(() => {
            if (db.pragma("data_version", { simple: true }) !== revision) throw Error("Customer database changed during backup");
            createEnterpriseSchema(db);
            verifyEnterpriseSchema(db);
            db.pragma("user_version=3");
            check(db, 3);
        }).immediate();
        return true;
    } finally { db.close(); }
}

if (require.main === module) {
    const { values } = require("node:util").parseArgs({ options: { source: { type: "string" },
        backup: { type: "string" }, "confirm-offline": { type: "boolean" } } });
    migrateEnterprise({ source: values.source, backup: values.backup, confirmOffline: values["confirm-offline"] })
        .then(applied => console.log(applied ? "Enterprise migration applied after verified backup" : "Enterprise migration already applied"))
        .catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { migrateEnterprise, verifyEnterpriseSchema };
