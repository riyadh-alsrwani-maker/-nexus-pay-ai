"use strict";
// Executive arms: limited-permission executors with rate limits and an
// audit log. Dry-run only: no real external execution without owner
// approval and a separately reviewed integration.
class ExecutiveArm {
  constructor(id, permissions = [], rateLimitPerDay = 10) {
    this.id = id; this.permissions = new Set(permissions);
    this.rateLimitPerDay = rateLimitPerDay; this.usedToday = 0; this.audit = [];
  }
  execute(action, payload = {}, ownerApproved = false) {
    const entry = { arm: this.id, action, at: new Date().toISOString() };
    if (!this.permissions.has(action)) { entry.result = "denied_permission"; this.audit.push(entry); return { ok: false, reason: "permission", ...entry }; }
    if (!ownerApproved) { entry.result = "denied_no_owner_approval"; this.audit.push(entry); return { ok: false, reason: "owner_approval_required", ...entry }; }
    if (this.usedToday >= this.rateLimitPerDay) { entry.result = "denied_rate_limit"; this.audit.push(entry); return { ok: false, reason: "rate_limit", ...entry }; }
    this.usedToday++; entry.result = "dry_run_executed"; entry.payload = payload; this.audit.push(entry);
    return { ok: true, mode: "dry_run", ...entry };
  }
  status() { return { id: this.id, permissions: [...this.permissions], usedToday: this.usedToday, rateLimitPerDay: this.rateLimitPerDay }; }
}
module.exports = { ExecutiveArm };
