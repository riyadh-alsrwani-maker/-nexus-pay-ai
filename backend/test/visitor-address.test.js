"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-visitor-test-"));
Object.assign(process.env, { NODE_ENV: "test", DATABASE_PATH: path.join(dir, "isolated.sqlite"), NEXUS_INIT_NEW_DATABASE: "true",
    MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"), OWNER_SETUP_TOKEN: crypto.randomBytes(32).toString("hex"), RAILWAY_ENVIRONMENT_ID: "test-environment" });
delete process.env.NEXUS_TRUST_LOOPBACK_PROXY;
const app = require("../server");
const db = require("../database/db");

test("on Railway one busy visitor does not use up the allowance of the others, and cannot pose as them", async t => {
    const server = await new Promise(done => { const s = app.listen(0, "127.0.0.1", () => done(s)); });
    const errors = [], original = console.error;
    console.error = (...parts) => errors.push(parts.map(String).join(" "));
    t.after(async () => { console.error = original; await new Promise(done => server.close(done)); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
    let edge = 0; // Railway adds the visitor's address and then the address of its own entry server, which changes
    const visit = async address => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/none`, { headers: { "x-forwarded-for": address + ", 192.0.2." + (++edge % 3) } }); await r.text(); return r.status; };
    for (let n = 0; n < 100; n++) assert.equal(await visit("203.0.113.7"), 404);
    assert.equal(await visit("203.0.113.7"), 429);
    assert.equal(await visit("203.0.113.8"), 404);
    const pass = await fetch(`http://127.0.0.1:${server.address().port}/api/bot-pass/status`, { method: "POST", headers: { "x-forwarded-for": "203.0.113.7, 192.0.2.1" } });
    assert.notEqual(pass.status, 429, "the bot pass page has its own limits");
    assert.equal(await visit("198.51.100.1, 203.0.113.7"), 429, "an address the visitor wrote is ignored");
    assert.doesNotMatch(errors.join("\n"), /X-Forwarded-For/i);
});
