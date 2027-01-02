"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { OWNER_ROUTES, mountOwnerRoutes } = require("../routes");

test("route manifest covers every owner route file exactly once", () => {
  const files = fs.readdirSync(path.join(__dirname, "..", "routes"))
    .filter((f) => f.startsWith("owner") && f.endsWith(".js"))
    .map((f) => "./" + f.replace(/\.js$/, ""))
    .sort();
  assert.deepStrictEqual(OWNER_ROUTES.map((r) => r.module).sort(), files);
  assert.strictEqual(new Set(OWNER_ROUTES.map((r) => r.path)).size, OWNER_ROUTES.length);
  for (const r of OWNER_ROUTES) assert.ok(r.path.startsWith("/api/owner/"), r.path);
});

test("mountOwnerRoutes validates inputs and mounts a subset lazily", () => {
  assert.throws(() => mountOwnerRoutes(null, () => {}), TypeError);
  assert.throws(() => mountOwnerRoutes({ use() {} }, null), TypeError);
  const mounted = [];
  const app = { use: (p) => mounted.push(p) };
  const auth = (req, res, next) => next();
  const result = mountOwnerRoutes(app, auth, {
    only: ["/api/owner/languages"],
    load: () => (ownerAuth) => ({ ownerAuth }),
  });
  assert.deepStrictEqual(result, ["/api/owner/languages"]);
  assert.deepStrictEqual(mounted, result);
});
