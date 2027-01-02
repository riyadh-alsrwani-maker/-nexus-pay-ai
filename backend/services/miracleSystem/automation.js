"use strict";
// Automation Orchestrator: 100% agent automation for routine work.
// Scheduling, department-agent runs, bounded retries, alerts, reports.
// Escalates to the owner ONLY for sensitive decisions: real money,
// real publishing, deletion, and permission changes (safety/legal).
const SENSITIVE_KINDS = new Set(["real_money", "real_publishing", "deletion", "permission_change", "live_trading", "payment"]);
class AutomationOrchestrator {
  constructor({ maxRetries = 2 } = {}) {
    this.name = "منسق الأتمتة Automation Orchestrator";
    this.maxRetries = maxRetries;
    this.jobs = []; this.alerts = []; this.escalations = []; this.runs = [];
    this.handlers = {};
  }
  registerHandler(kind, fn) { this.handlers[kind] = fn; return { kind, registered: true }; }
  schedule({ id, kind, department = "operations", intervalMinutes = 60, payload = {} }) {
    if (!id || !kind) return { ok: false, reason: "invalid_job" };
    const job = { id, kind, department, intervalMinutes, payload, enabled: true,
      sensitive: SENSITIVE_KINDS.has(kind), lastRunAt: null, nextRunAt: new Date(Date.now() + intervalMinutes * 60000).toISOString() };
    this.jobs.push(job); return { ok: true, job };
  }
  async runJob(job, { ownerApproved = false } = {}) {
    const run = { jobId: job.id, kind: job.kind, at: new Date().toISOString(), attempts: 0 };
    if (job.sensitive && !ownerApproved) {
      run.result = "escalated_to_owner";
      this.escalations.push({ ...run, reason: "sensitive_decision" });
      this.alerts.push({ level: "owner_action", message: `قرار حساس بانتظار المالك: ${job.kind}`, at: run.at });
      this.runs.push(run); return { ok: false, escalated: true, run };
    }
    const handler = this.handlers[job.kind];
    if (!handler) { run.result = "no_handler"; this.runs.push(run); return { ok: false, run }; }
    let lastError = null;
    while (run.attempts <= this.maxRetries) {
      run.attempts += 1;
      try {
        run.output = await handler(job.payload, job);
        run.result = "completed"; job.lastRunAt = run.at;
        job.nextRunAt = new Date(Date.now() + job.intervalMinutes * 60000).toISOString();
        this.runs.push(run); return { ok: true, run };
      } catch (e) { lastError = e; }
    }
    run.result = "failed_after_retries"; run.error = String(lastError && lastError.message || lastError);
    this.alerts.push({ level: "error", message: `فشلت مهمة ${job.id} بعد ${run.attempts} محاولات`, at: run.at });
    this.runs.push(run); return { ok: false, run };
  }
  async runDue(now = new Date(), opts = {}) {
    const due = this.jobs.filter((j) => j.enabled && new Date(j.nextRunAt) <= now);
    const results = [];
    for (const job of due) results.push(await this.runJob(job, opts));
    return { due: due.length, results };
  }
  report() {
    return { jobs: this.jobs.length, runs: this.runs.length,
      completed: this.runs.filter((r) => r.result === "completed").length,
      escalations: this.escalations.length, alerts: this.alerts,
      automationPolicy: "routine_100_percent_agents_sensitive_owner_only" };
  }
  status() { return { name: this.name, jobs: this.jobs.length, alerts: this.alerts.length, escalations: this.escalations.length }; }
}
module.exports = { AutomationOrchestrator, SENSITIVE_KINDS };
