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
    process.env.NEXUS_REVENUE_TRACKING_PATH = path.join(directory, "tracking.sqlite");
    process.env.NEXUS_REVENUE_INPUT_DIR = directory;
    process.env.NEXUS_REVENUE_WORLD_BANK_COUNTRIES = "";
    process.env.NEXUS_OWNER_WALLET_REGISTRY = path.join(directory, "wallets.json");
    fs.writeFileSync(process.env.NEXUS_OWNER_WALLET_REGISTRY, JSON.stringify([
        { asset: "USDT", network: "TRON TRC20", address: "T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb" }
    ]));
    fs.writeFileSync(path.join(directory, "observations.json"), JSON.stringify([{
        category: "software services", market: "Riyadh", problem: "Manual reconciliation",
        offer: "Build sample report", source: "Fixture", requiresUpfrontSpend: false, effortHours: 8
    }]));
    const db = require("../database/db");
    const app = require("../server");
    const { hashToken } = require("../security/ownerSessions");
    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
        instance.once("error", reject);
    });
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        app.locals.closeRevenue();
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

    const { normalizeSaudiIban } = require("../services/ownerBank");
    const bban = "99NEXUSAUDIT00000000";
    const numeric = (bban + "SA00").replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
    const fixtureIban = "SA" + String(98n - BigInt(numeric) % 97n).padStart(2, "0") + bban;
    assert.equal(normalizeSaudiIban(fixtureIban), fixtureIban);
    assert.equal(normalizeSaudiIban(fixtureIban.slice(0, -1) + "1"), null);
    process.env.NEXUS_OWNER_BANK_IBAN = fixtureIban;
    process.env.NEXUS_OWNER_BANK_EMAIL = "owner@example.test";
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
    line(owner.id, "wallet", "110", "credit", { entryId: entry.run("separate-outflow", "posted").lastInsertRowid });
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
    assert.equal(data.finances.history.length, 1);
    assert.equal(data.finances.history[0].asset, "USD");
    assert.equal(data.finances.history[0].revenue.amount, "9007199254740993.00");
    assert.equal(data.finances.history[0].assetMovement.amount, "4.40");
    assert.equal(data.finances.settlements[0].status, "pending");
    await t.test("private bank channel is identity-bound and records requests without posting money", async () => {
        assert.equal((await call("/bank")).status, 401);
        assert.equal((await call("/bank", other.token)).status, 403);
        process.env.NEXUS_OWNER_BANK_EMAIL = "another-owner@example.test";
        assert.equal((await (await call("/bank", owner.token)).json()).account, null);
        process.env.NEXUS_OWNER_BANK_EMAIL = "owner@example.test";
        const response = await call("/bank", owner.token);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal((await response.json()).account.iban, fixtureIban);
        const journalCount = db.prepare("SELECT count(*) AS n FROM journal_entries").get().n;
        const submit = (body, token = owner.token) => call("/bank/requests", token, {
            method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
        });
        for (const action of ["deposit", "transfer", "receive"]) {
            const request = { action, amount: "5.00", requestId: crypto.randomUUID() };
            assert.equal((await submit(request, other.token)).status, 403);
            const saved = await submit(request);
            assert.equal(saved.status, 201);
            assert.equal((await saved.json()).execution, "review_only");
            assert.equal((await submit({ ...request, amount: "5" })).status, 200);
            assert.equal((await submit({ ...request, amount: "6" })).status, 409);
        }
        assert.equal(db.prepare("SELECT count(*) AS n FROM journal_entries").get().n, journalCount);
        assert.equal(db.prepare("SELECT count(*) AS n FROM approval_requests WHERE operation_details LIKE ?").get("%" + fixtureIban + "%").n, 0);
    });
    const conversion = { sourceAsset: "USD", amount: "5.005", targetAsset: "USDT", targetNetwork: "TRON TRC20", requestId: crypto.randomUUID() };
    const quote = (token, body) => call("/profit-conversion", token, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
    });
    assert.equal((await quote(other.token, conversion)).status, 403);
    assert.equal((await quote(owner.token, { ...conversion, targetNetwork: "BITCOIN" })).status, 422);
    assert.equal((await quote(owner.token, { ...conversion, amount: "99999999999999999" })).status, 422);
    const request = await quote(owner.token, conversion);
    assert.equal(request.status, 201);
    const recorded = await request.json();
    assert.equal(recorded.execution, "review_only");
    assert.equal(recorded.status, "pending");
    assert.equal((await (await quote(owner.token, conversion)).json()).id, recorded.id);
    const registry = process.env.NEXUS_OWNER_WALLET_REGISTRY;
    process.env.NEXUS_OWNER_WALLET_REGISTRY = path.join(directory, "missing-wallets.json");
    assert.equal((await (await quote(owner.token, { ...conversion, requestId: conversion.requestId.toUpperCase() })).json()).id, recorded.id);
    process.env.NEXUS_OWNER_WALLET_REGISTRY = registry;
    assert.equal((await quote(owner.token, { ...conversion, amount: "6.005" })).status, 409);
    assert.equal(db.prepare("SELECT amount_atoms FROM approval_requests WHERE id = ?").get(recorded.id).amount_atoms, "5005");
    assert.deepEqual((await (await call("", owner.token)).json()).finances, data.finances);

    const revenueUrl = `http://127.0.0.1:${server.address().port}/api/owner/revenue`;
    const ownerHeaders = { authorization: `Bearer ${owner.token}`, "content-type": "application/json" };
    assert.equal((await fetch(revenueUrl, { headers: { authorization: `Bearer ${other.token}` } })).status, 403);
    const revenue = await fetch(revenueUrl, { headers: ownerHeaders });
    assert.equal(revenue.headers.get("cache-control"), "no-store");
    const report = await revenue.json();
    assert.equal(report.ledger.attributedToOpportunities, false);
    assert.deepEqual(report.ledger.verifiedRevenue, [{ asset: "USD", ...data.finances.byAsset[0].verifiedRevenue }]);
    const id = report.opportunities[0].id;
    const stageUrl = revenueUrl + "/opportunities/" + id + "/stage";
    const stageBody = JSON.stringify({ stage: "validated" });
    assert.equal((await fetch(stageUrl, { method: "POST", headers: { "content-type": "application/json" }, body: stageBody })).status, 401);
    assert.equal((await fetch(stageUrl, { method: "POST", headers: ownerHeaders, body: stageBody })).status, 200);
    const tracked = await (await fetch(revenueUrl, { headers: ownerHeaders })).json();
    assert.equal(tracked.tracked[0].stage, "validated");
    assert.deepEqual(tracked.ledger, report.ledger);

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
    assert.deepEqual(db.prepare("SELECT action FROM audit_logs WHERE resource_type = 'financial_approval' ORDER BY id").all(),
        [{ action: "bank_request_created" }, { action: "bank_request_created" }, { action: "bank_request_created" }, { action: "profit_conversion_requested" }, { action: "approved" }]);
});
