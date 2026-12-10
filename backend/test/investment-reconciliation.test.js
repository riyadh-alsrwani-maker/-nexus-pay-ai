"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const { fetchOwnerInvestments } = require("../services/ownerFinances");
const { reconcileInvestment } = require("../services/investmentReconciliation");

test("investment reconciliation requires an explicit posted, balanced, owner-scoped principal", () => {
    const db = new Database(":memory:");
    try {
        db.exec(readFileSync(path.join(__dirname, "../database/schema.sql"), "utf8"));
        db.exec(`INSERT INTO users (id,email,password_hash) VALUES (1,'one@example.test','fixture'),(2,'two@example.test','fixture');
            INSERT INTO financial_accounts (id,owner_id,account_name,account_type,asset_code) VALUES
                (1,1,'Investments','investment','USDT'),(2,1,'Cash','asset','USDT');
            INSERT INTO investment_positions (id,owner_id,investment_name,asset_code,investment_type,invested_atoms,asset_decimals,investment_status)
                VALUES (1,1,'Recorded position','USDT','fixture','900719925474099300',2,'active');
            INSERT INTO journal_entries (id,reference_code,description,entry_status) VALUES (1,'POSTED-1','Fixture','posted');
            INSERT INTO journal_lines (id,journal_entry_id,account_id,asset_code,amount_atoms,asset_decimals,direction) VALUES
                (1,1,1,'USDT','900719925474099300',2,'debit'),(2,1,2,'USDT','9007199254740993000000',6,'credit');`);
        const [position] = fetchOwnerInvestments(db, 1);
        assert.deepEqual(fetchOwnerInvestments(db, 2), []);
        assert.deepEqual(reconcileInvestment(db, 1, position), { status: "unlinked" });
        const link = { journalEntryId: 1, principalLineId: 1, opportunityId: null };
        assert.deepEqual(reconcileInvestment(db, 1, position, link), { status: "principal_matched", reference: "POSTED-1", opportunityId: null });
        assert.equal(reconcileInvestment(db, 2, position, link).status, "unverified");
        assert.equal(reconcileInvestment(db, 1, { ...position, asset: "USD" }, link).status, "unverified");
        db.pragma("foreign_keys = OFF");
        db.exec("INSERT INTO journal_lines VALUES (3,1,999,'USDT','1',6,'credit')");
        assert.equal(reconcileInvestment(db, 1, position, link).status, "unverified");
        db.exec("DELETE FROM journal_lines WHERE id=3");
        db.pragma("foreign_keys = ON");
        db.exec("UPDATE journal_lines SET amount_atoms='1' WHERE id=2");
        assert.equal(reconcileInvestment(db, 1, position, link).status, "unverified");
        db.exec("UPDATE journal_entries SET entry_status='reversed' WHERE id=1");
        assert.equal(reconcileInvestment(db, 1, position, link).status, "unverified");
    } finally { db.close(); }
});
