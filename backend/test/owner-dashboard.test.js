"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

test("owner financial dashboard isolates ledger lines and approves owner operations only", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-finances-test-"));
    process.env.NODE_ENV = "test";
    process.env.DATABASE_PATH = path.join(directory, "isolated.sqlite");
    process.env.NEXUS_INIT_NEW_DATABASE = "true";
    const db = require("../database/db");
    const app = require("../server");
    const { hashToken } = require("../security/ownerSessions");
    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
        instance.once("error", reject);
    });
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        db.close();
        fs.rmSync(directory, { recursive: true });
    });
    const expiresAt = new Date(Date.now() + 60000).toISOString();
    const mfaVerifiedAt = new Date(Date.now() - 1000).toISOString();

    function user(email, role) {
        const id = db.prepare(`
            INSERT INTO users (email, password_hash, role, account_status, mfa_enabled, mfa_secret_encrypted)
            VALUES (?, 'test-fixture', ?, 'active', 1, 'test-fixture')
        `).run(email, role).lastInsertRowid;
        const token = crypto.randomBytes(32).toString("hex");
        db.prepare(`
            INSERT INTO owner_sessions (user_id, token_hash, expires_at, session_type, mfa_verified_at)
            VALUES (?, ?, ?, 'owner_full', ?)
        `).run(id, hashToken(token), expiresAt, mfaVerifiedAt);
        return { id, token };
    }

    const owner = user("owner@example.test", "owner");
    const other = user("other@example.test", "user");
    const entry = db.prepare(`
        INSERT INTO journal_entries (reference_code, description, entry_status)
        VALUES (?, 'Cross-account entry', ?)
    `);
    const posted = entry.run("posted-test", "posted").lastInsertRowid;
    const pending = entry.run("pending-test", "pending").lastInsertRowid;
    function line(ownerId, type, amount, direction, { accountName = type, decimals = 2, entryId = posted } = {}) {
        const { lastInsertRowid } = db.prepare(`
            INSERT INTO financial_accounts (owner_id, account_name, account_type, asset_code)
            VALUES (?, ?, ?, 'USD')
        `).run(ownerId, accountName, type);
        db.prepare(`
            INSERT INTO journal_lines (journal_entry_id, account_id, asset_code, amount_atoms, asset_decimals, direction)
            VALUES (?, ?, 'USD', ?, ?, ?)
        `).run(entryId, lastInsertRowid, amount, decimals, direction);
    }
    line(owner.id, "revenue", "900719925474099300", "credit");
    line(owner.id, "expense", "1250", "debit", { decimals: 3 });
    line(owner.id, "wallet", "550", "debit", { accountName: "<script>private owner asset</script>" });
    line(owner.id, "wallet", "110", "credit");
    line(owner.id, "settlement", "500", "debit", { entryId: pending });
    line(owner.id, "revenue", "5000", "credit", { entryId: pending });
    line(other.id, "wallet", "9900", "debit", { accountName: "other private asset" });

    const addApproval = db.prepare(`
        INSERT INTO approval_requests (requested_by, operation_type, operation_details)
        VALUES (?, 'wallet_update', ?)
    `);
    const ownerRequest = addApproval.run(owner.id, "owner pending change").lastInsertRowid;
    const otherRequest = addApproval.run(other.id, "other private change").lastInsertRowid;
    async function call(route = "", token, options = {}) {
        const headers = { ...options.headers };
        if (token) headers.authorization = `Bearer ${token}`;
        return fetch(`http://127.0.0.1:${server.address().port}/api/owner/dashboard${route}`, { ...options, headers });
    }

    const forbidden = await call("", other.token);
    assert.equal(forbidden.status, 403);
    assert.doesNotMatch(await forbidden.text(), /private owner asset|9007199254740993|owner pending change/);
    const response = await call("", owner.token);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const data = await response.json();
    assert.doesNotMatch(JSON.stringify(data), /other private asset|other private change|test-fixture/);
    assert.deepEqual(data.finances.byAsset, [{
        asset: "USD",
        verifiedRevenue: { amount: "9007199254740993.000", amountAtoms: "9007199254740993000", assetDecimals: 3 },
        operatingExpenses: { amount: "1.250", amountAtoms: "1250", assetDecimals: 3 },
        netProfit: { amount: "9007199254740991.750", amountAtoms: "9007199254740991750", assetDecimals: 3 },
        bookAssetBalance: { amount: "4.400", amountAtoms: "4400", assetDecimals: 3 }
    }]);
    assert.deepEqual(data.finances.counts, { incoming: 1, outgoing: 1, settlements: 1, excluded: 0 });
    assert.equal(data.finances.settlements[0].status, "pending");

    const rendered = await call("", owner.token, { headers: { accept: "text/html" } });
    const html = await rendered.text();
    assert.equal(rendered.status, 200);
    assert.match(html, /&lt;script&gt;private owner asset/);
    assert.doesNotMatch(html, /<script>|other private asset/);

    const change = { method: "POST", headers: { "content-type": "application/json" }, body: '{"decision":"approved"}' };
    assert.equal((await call(`/approvals/${ownerRequest}`, other.token, change)).status, 403);
    assert.equal((await call(`/approvals/${otherRequest}`, owner.token, change)).status, 404);
    assert.equal((await call(`/approvals/${ownerRequest}`, owner.token, change)).status, 200);
    assert.equal((await call(`/approvals/${ownerRequest}`, owner.token, change)).status, 409);
    assert.equal(db.prepare("SELECT approval_status FROM approval_requests WHERE id = ?").get(otherRequest).approval_status, "pending");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE resource_type = 'financial_approval'").get().count, 1);
});
