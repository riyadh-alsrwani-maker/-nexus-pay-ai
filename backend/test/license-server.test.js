"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createLicenseServer } = require("../services/licensing/server");

test("license server: admin issue, activate binds, validate, reuse rejected, persistence", async () => {
  const dbPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lic-")), "db.json");
  const opts = { pepper: "test-pepper", signingKey: "test-signing", adminToken: "test-admin", dbPath };
  const { server } = createLicenseServer(opts);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, body, admin) => {
    const res = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(admin ? { authorization: "Bearer test-admin" } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  try {
    assert.equal((await (await fetch(base + "/health")).json()).ok, true);
    assert.equal((await post("/admin/issue", { orderId: "o1", customerRef: "c1", paymentConfirmed: true })).status, 401);
    const issued = await post("/admin/issue", { orderId: "o1", customerRef: "c1", paymentConfirmed: true }, true);
    assert.equal(issued.json.ok, true);
    const code = issued.json.codeOnce;
    assert.ok(code.startsWith("NGAI-"));
    const act = await post("/license/activate", { code, mt5Account: "123", deviceFingerprint: "dev-a" });
    assert.equal(act.json.ok, true);
    assert.equal((await post("/license/validate", { code, mt5Account: "123", deviceFingerprint: "dev-a" })).json.ok, true);
    assert.equal((await post("/license/validate", { code, mt5Account: "999", deviceFingerprint: "dev-a" })).json.ok, false);
    assert.equal((await post("/license/validate", { code, mt5Account: "123", deviceFingerprint: "dev-b" })).json.ok, false);
  } finally { server.close(); }
  // persistence: new server instance restores licenses from db file
  const again = createLicenseServer(opts);
  assert.equal(again.system.snapshot().licenses.length, 1);
});
