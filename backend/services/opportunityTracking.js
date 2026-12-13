"use strict";

const fs = require("node:fs");
const { createHash } = require("node:crypto");
const Database = require("better-sqlite3");

const stages = new Set(["researching", "validated", "archived"]);
const appId = 1314410576;

function opportunityId(candidate) {
    const identity = [candidate.category, candidate.marketEvidence?.countryCode ?? candidate.market, candidate.problem, candidate.offer]
        .map(value => value.trim().toLowerCase().replace(/\s+/g, " "));
    return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

function describeOpportunity(candidate) {
    return {
        ...candidate,
        id: opportunityId(candidate),
        feasibility: {
            effortHours: candidate.effortHours,
            commercialEvidence: "unverified",
            upfrontSpendApprovalRequired: candidate.requiresUpfrontSpend,
            financialCommitmentsRequireOwnerApproval: true,
            nextStep: "Validate the problem with a potential customer and prototype with synthetic data."
        },
        review: [
            "Confirm data-use consent and source licensing before collecting customer data.",
            "Confirm local legal and tax requirements and document the scope before offering a paid service.",
            "Obtain explicit owner approval before any spending, advertising, contract or financial commitment."
        ]
    };
}

function openOpportunityTracking(filename) {
    let existing;
    try {
        existing = fs.lstatSync(filename);
        if (!existing.isFile() || existing.nlink !== 1) throw new Error("Tracking needs a dedicated file");
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
    if (existing) {
        const probe = new Database(filename, { readonly: true, fileMustExist: true });
        try {
            if (probe.pragma("application_id", { simple: true }) !== appId) {
                throw new Error("Tracking needs a dedicated database");
            }
        } finally {
            probe.close();
        }
    } else {
        fs.closeSync(fs.openSync(filename, "wx", 0o600));
    }
    const store = new Database(filename, { fileMustExist: true });
    try {
        store.pragma("busy_timeout = 5000");
        if (!existing) store.transaction(() => {
            store.pragma("application_id = " + appId);
            store.exec(`CREATE TABLE opportunity_tracking (
                owner_id INTEGER NOT NULL, id TEXT NOT NULL, stage TEXT NOT NULL,
                snapshot TEXT NOT NULL, updated_at TEXT NOT NULL,
                PRIMARY KEY (owner_id, id)
            )`);
        })();
        const list = store.prepare(`SELECT id, stage, snapshot, updated_at AS updatedAt
            FROM opportunity_tracking WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100`);
        const get = store.prepare("SELECT snapshot FROM opportunity_tracking WHERE owner_id = ? AND id = ?");
        const count = store.prepare("SELECT count(*) AS count FROM opportunity_tracking WHERE owner_id = ?");
        const save = store.prepare(`INSERT INTO opportunity_tracking VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(owner_id, id) DO UPDATE SET stage=excluded.stage, snapshot=excluded.snapshot, updated_at=excluded.updated_at`);
        const update = store.transaction((ownerId, id, stage, current) => {
            if (!stages.has(stage)) return 400;
            const previous = get.get(ownerId, id);
            if (!current && !previous) return 404;
            if (!previous && count.get(ownerId).count >= 100) return 409;
            save.run(ownerId, id, stage, current ? JSON.stringify(current) : previous.snapshot, new Date().toISOString());
            return 200;
        });
        return {
            list: ownerId => list.all(ownerId).map(({ snapshot, ...entry }) => ({ ...entry, opportunity: JSON.parse(snapshot) })),
            update: (ownerId, id, stage, current) => update.immediate(ownerId, id, stage, current),
            close: () => store.close()
        };
    } catch (error) {
        store.close();
        throw error;
    }
}

module.exports = { describeOpportunity, openOpportunityTracking };
