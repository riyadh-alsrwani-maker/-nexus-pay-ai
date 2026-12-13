"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const { createChallengeSchema } = require("./challengeMigration");
const applicationId = 1314410563;

function openCustomerStore(filename) {
    if (!path.isAbsolute(filename)) throw Error("Customer database requires an absolute path");
    const existing = fs.lstatSync(filename, { throwIfNoEntry: false });
    if (existing && (!existing.isFile() || existing.nlink !== 1)) throw Error("Invalid customer database file");
    if (existing) {
        const probe = new Database(filename, { readonly: true, fileMustExist: true });
        try {
            if (probe.pragma("application_id", { simple: true }) !== applicationId ||
                ![1, 2, 3, 4].includes(probe.pragma("user_version", { simple: true }))) throw Error("Unrecognized customer database");
        } finally { probe.close(); }
    } else fs.closeSync(fs.openSync(filename, "wx", 0o600));
    const db = new Database(filename, { fileMustExist: true });
    try {
        db.pragma("foreign_keys = ON");
        db.pragma("busy_timeout = 5000");
        if (!existing) db.transaction(() => {
            db.pragma(`application_id = ${applicationId}`);
            db.pragma("user_version = 1");
            db.exec(`CREATE TABLE customers (
                id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
                name TEXT NOT NULL, language TEXT NOT NULL CHECK(language IN ('ar','en')), verified INTEGER NOT NULL DEFAULT 0,
                secret TEXT, pending_secret TEXT, pending_until INTEGER, last_step INTEGER,
                marketing_consent INTEGER NOT NULL DEFAULT 0 CHECK(marketing_consent IN (0,1))
            );
            CREATE TABLE customer_sessions (hash TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), expires INTEGER NOT NULL);
            CREATE TABLE customer_codes (customer_id INTEGER NOT NULL REFERENCES customers(id), purpose TEXT NOT NULL,
                hash TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL, requested INTEGER NOT NULL, PRIMARY KEY(customer_id,purpose));
            CREATE TABLE customer_events (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
                action TEXT NOT NULL, occurred INTEGER NOT NULL);
            CREATE TABLE customer_portfolios (customer_id INTEGER PRIMARY KEY REFERENCES customers(id), created INTEGER NOT NULL);
            CREATE TABLE customer_tickets (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
                subject TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL);
            CREATE TABLE customer_ticket_messages (id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES customer_tickets(id),
                message TEXT NOT NULL, created INTEGER NOT NULL);
            CREATE INDEX customer_sessions_scope ON customer_sessions(customer_id);
            CREATE INDEX customer_tickets_scope ON customer_tickets(customer_id, id);`);
            createChallengeSchema(db);
            db.pragma("user_version = 2");
        }).immediate();
        return db;
    } catch (error) { db.close(); throw error; }
}

module.exports = { openCustomerStore };
