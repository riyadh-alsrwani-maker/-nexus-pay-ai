"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Database = require("better-sqlite3");
const { describeOpportunity, openOpportunityTracking } = require("../services/opportunityTracking");

test("tracks owner-scoped progress across restarts without booking income", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-tracking-"));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    const filename = path.join(dir, "tracking.sqlite");
    const offer = describeOpportunity({
        category: "software services", market: "Dammam", problem: "Unmatched orders",
        offer: "Create synthetic reconciliation demo", effortHours: 8, requiresUpfrontSpend: false
    });
    assert.equal(offer.id, describeOpportunity({ ...offer, market: "  DAMMAM " }).id);
    assert.equal(offer.feasibility.commercialEvidence, "unverified");
    assert.equal(offer.feasibility.financialCommitmentsRequireOwnerApproval, true);

    const store = openOpportunityTracking(filename);
    try {
        assert.equal(store.update(1, offer.id, "researching", offer), 200);
        assert.equal(store.update(1, offer.id, "paid"), 400);
        assert.equal(store.update(2, offer.id, "validated"), 404);
        assert.deepEqual(store.list(2), []);
    } finally { store.close(); }

    const reopened = openOpportunityTracking(filename);
    try {
        assert.equal(reopened.update(1, offer.id, "archived"), 200);
        assert.equal(reopened.list(1)[0].stage, "archived");
        assert.equal(reopened.list(1)[0].opportunity.id, offer.id);
    } finally { reopened.close(); }
});

test("refuses an existing unrelated database and leaves its bytes unchanged", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-ledger-protection-"));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    const filename = path.join(dir, "ledger.sqlite");
    const db = new Database(filename);
    db.exec("CREATE TABLE ledger (amount INTEGER); INSERT INTO ledger VALUES (47)");
    db.close();
    const original = fs.readFileSync(filename);
    assert.throws(() => openOpportunityTracking(filename), /dedicated database/);
    assert.deepEqual(fs.readFileSync(filename), original);
});
