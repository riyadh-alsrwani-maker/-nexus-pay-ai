"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { fetchOwnerFinances } = require("../services/ownerFinances");

test("same-owner internal transfers do not inflate external flows", () => {
    const line = { asset: "USD", accountAsset: "USD", accountType: "wallet", createdAt: new Date().toISOString(), status: "posted" };
    const rows = [
        { ...line, id: 4, entryId: 2, accountId: 1, direction: "debit", amountAtoms: "1625", assetDecimals: 2 },
        { ...line, id: 3, entryId: 2, accountId: 2, direction: "credit", amountAtoms: "15", assetDecimals: 0 },
        { ...line, id: 2, entryId: 1, accountId: 1, direction: "credit", amountAtoms: "1500", assetDecimals: 2 },
        { ...line, id: 1, entryId: 1, accountId: 2, direction: "debit", amountAtoms: "15", assetDecimals: 0 }
    ];
    const db = { prepare: () => ({ iterate: owner => { assert.equal(owner, 17); return rows; } }) };
    const result = fetchOwnerFinances(db, 17);
    assert.equal(result.counts.incoming, 1);
    assert.equal(result.counts.outgoing, 0);
    assert.equal(result.incoming[0].amount, "1.25");
    assert.equal(result.incoming[0].accountId, null);
    assert.equal(result.byAsset[0].bookAssetBalance.amount, "1.25");
});
