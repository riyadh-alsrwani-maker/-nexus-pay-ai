"use strict";
// Standalone NexusGridAI Pro license server. No dependencies.
// Required env in production: LICENSE_PEPPER, LICENSE_SIGNING_KEY,
// LICENSE_ADMIN_TOKEN. Optional: PORT, LICENSE_DB_PATH.
// Admin endpoints require Authorization: Bearer <LICENSE_ADMIN_TOKEN>.
// EA endpoints: POST /license/activate, POST /license/validate.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createLicenseSystem } = require("./licenseSystem");

function createLicenseServer(opts = {}) {
  const dbPath = opts.dbPath || process.env.LICENSE_DB_PATH || "";
  const adminToken = opts.adminToken ?? process.env.LICENSE_ADMIN_TOKEN ?? "";
  const { system } = createLicenseSystem(opts);
  if (dbPath && fs.existsSync(dbPath)) {
    try { system.restore(JSON.parse(fs.readFileSync(dbPath, "utf8"))); } catch { /* start clean, audit via logs */ }
  }
  const save = () => {
    if (!dbPath) return;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const tmp = `${dbPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(system.snapshot(), null, 2));
    fs.renameSync(tmp, dbPath);
  };
  const hits = new Map();
  const rateLimited = (ip) => {
    const now = Date.now(); const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
    arr.push(now); hits.set(ip, arr); return arr.length > 60;
  };
  const send = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const isAdmin = (req) => {
    if (!adminToken) return false;
    const got = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    return got.length === adminToken.length &&
      crypto.timingSafeEqual(Buffer.from(got), Buffer.from(adminToken));
  };
  const server = http.createServer((req, res) => {
    if (rateLimited(req.socket.remoteAddress || "unknown")) return send(res, 429, { ok: false, reason: "rate_limited" });
    if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, service: "nexus-license" });
    if (req.method !== "POST") return send(res, 404, { ok: false, reason: "not_found" });
    let raw = "";
    req.on("data", (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
    req.on("end", () => {
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { ok: false, reason: "invalid_json" }); }
      const routes = {
        "/license/activate": () => system.activate(body),
        "/license/validate": () => system.validate(body),
        "/admin/issue": () => system.issue(body),
        "/admin/revoke": () => system.revoke(body),
        "/admin/renew": () => system.renew(body),
        "/admin/reset-seat": () => system.resetSeat(body),
      };
      const fn = routes[req.url];
      if (!fn) return send(res, 404, { ok: false, reason: "not_found" });
      if (req.url.startsWith("/admin/") && !isAdmin(req)) return send(res, 401, { ok: false, reason: "admin_auth_required" });
      const result = fn(); save();
      return send(res, result.ok ? 200 : 400, result);
    });
  });
  return { server, system };
}
if (require.main === module) {
  for (const k of ["LICENSE_PEPPER", "LICENSE_SIGNING_KEY", "LICENSE_ADMIN_TOKEN"]) {
    if (!process.env[k]) { console.error(`Missing required env ${k}`); process.exit(1); }
  }
  const port = Number(process.env.PORT || 8787);
  createLicenseServer().server.listen(port, () => console.log(`nexus-license listening on ${port}`));
}
module.exports = { createLicenseServer };
