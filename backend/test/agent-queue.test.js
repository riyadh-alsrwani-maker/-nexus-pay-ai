"use strict";

const assert = require("node:assert/strict");
const { rmSync, mkdtempSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { openAgentQueue } = require("../agents/queue");
const { collectCheckpoint } = require("../collect-audit-checkpoint");

function queuePath(t) {
    const directory = mkdtempSync(join(tmpdir(), "nexus-agent-queue-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    return join(directory, "jobs.db");
}

test("master controls and sealed queue events survive reopening and detect alteration", t => {
    const path = queuePath(t);
    const auditKey = Buffer.alloc(32, 7);
    const controls = { mode: "maintenance", automatic: true, pausedAgents: ["MARKET_INTELLIGENCE"] };
    let queue = openAgentQueue(path, { auditKey });
    queue.writeControls(1, controls, "maintenance");
    const job = queue.enqueue(1, { agent: "MARKET_INTELLIGENCE" });
    queue.close();
    queue = openAgentQueue(path, { auditKey });
    assert.deepEqual(queue.readControls(1), controls);
    assert.equal(queue.readControls(2), null);
    assert.equal(queue.claim(1, controls.pausedAgents), null);
    assert.equal(queue.claim(1).id, job.id);
    const checkpoint = queue.auditCheckpoint();
    queue.close();
    queue = openAgentQueue(path, { auditKey, checkpoint });
    queue.close();
    const store = new Database(path);
    store.prepare("DELETE FROM agent_audit WHERE id = ?").run(checkpoint.id);
    assert.throws(() => openAgentQueue(path, { auditKey, checkpoint }), /checkpoint missing/);
    store.prepare("UPDATE agent_audit SET action = 'altered' WHERE id = 1").run();
    store.close();
    assert.throws(() => openAgentQueue(path, { auditKey }), /integrity verification failed/);
});

test("collector preserves an external checkpoint when the source loses its audit tail", t => {
    const path = queuePath(t);
    const external = mkdtempSync(join(tmpdir(), "nexus-checkpoint-"));
    t.after(() => rmSync(external, { recursive: true, force: true }));
    const output = join(external, "checkpoint.json");
    const key = Buffer.alloc(32, 3);
    const queue = openAgentQueue(path, { auditKey: key });
    queue.enqueue(1, { agent: "MARKET_INTELLIGENCE" });
    const first = collectCheckpoint(path, output, key);
    queue.enqueue(1, { agent: "MARKET_INTELLIGENCE" });
    const second = collectCheckpoint(path, output, key);
    assert.ok(second.id > first.id);
    queue.close();
    const store = new Database(path);
    store.prepare("DELETE FROM agent_audit WHERE id = ?").run(second.id);
    store.close();
    assert.throws(() => collectCheckpoint(path, output, key), /checkpoint missing/);
    assert.deepEqual(JSON.parse(readFileSync(output, "utf8")), second);
});

test("provider quota reservations and measured tokens survive reopening", t => {
    const path = queuePath(t);
    const day = "2026-12-10";
    let queue = openAgentQueue(path);
    assert.equal(queue.reserveRequest("openai", day, 2), true);
    queue.recordUsage("openai", day, { input: 15, output: 8 });
    queue.close();
    queue = openAgentQueue(path);
    try {
        assert.equal(queue.reserveRequest("openai", day, 2), true);
        assert.equal(queue.reserveRequest("openai", day, 2), false);
        assert.equal(queue.reserveRequest("google", day, 0), false);
        assert.deepEqual(queue.dailyUsage(day), [{ provider: "openai", requests: 2, measured: 1, inputTokens: 15, outputTokens: 8 }]);
    } finally { queue.close(); }
});

test("scheduled roles deduplicate across queue connections and seal expired leases", t => {
    const path = queuePath(t);
    let now = 0;
    const options = { clock: () => now, maxAttempts: 1, leaseMs: 100, auditKey: Buffer.alloc(32, 11) };
    const one = openAgentQueue(path, options);
    const two = openAgentQueue(path, options);
    try {
        const input = { agent: "MARKET_INTELLIGENCE" };
        const job = one.enqueue(1, input, { uniqueActiveAgent: true });
        assert.equal(two.enqueue(1, input, { uniqueActiveAgent: true }), null);
        assert.equal(one.claim(1).id, job.id);
        assert.equal(two.enqueue(1, input, { uniqueActiveAgent: true }), null);
        now = 101;
        assert.equal(two.list(1)[0].status, "failed");
        assert.ok(one.enqueue(1, input, { uniqueActiveAgent: true }));
        const evidence = new Database(path, { readonly: true });
        try {
            assert.equal(evidence.prepare("SELECT action FROM agent_audit WHERE ref = ? ORDER BY id DESC LIMIT 1").get(job.id).action,
                "lease_expired_failed");
        } finally { evidence.close(); }
    } finally { two.close(); one.close(); }
});

test("a daily agent job is scheduled once per owner and day across restarts", t => {
    const path = queuePath(t);
    const input = { agent: "MARKET_INTELLIGENCE" };
    const options = { uniqueActiveAgent: true, scheduleDay: "2026-12-10" };
    let queue = openAgentQueue(path);
    const first = queue.enqueue(1, input, options);
    const leased = queue.claim(1);
    queue.complete(1, first.id, leased.leaseToken, { text: "Fixture" });
    queue.close();
    queue = openAgentQueue(path);
    try {
        assert.equal(queue.enqueue(1, input, options), null);
        assert.ok(queue.enqueue(2, input, options));
        assert.ok(queue.enqueue(1, input, { ...options, scheduleDay: "2026-12-11" }));
    } finally { queue.close(); }
});

test("agent queue persists work, limits each claim to one worker, and scopes queries to the owner", (t) => {
    const path = queuePath(t);
    const input = { category: "market_research" };
    const initial = openAgentQueue(path);
    const job = initial.enqueue(1, input);
    initial.close();

    const queue = openAgentQueue(path);
    const second = openAgentQueue(path);
    try {
        assert.deepEqual(queue.list(1), [job]);
        assert.deepEqual(queue.list(2), []);
        assert.deepEqual(queue.get(1, job.id), job);
        assert.equal(queue.get(2, job.id), null);
        assert.equal(queue.get(1, "missing"), null);
        assert.equal(second.claim(2), null);
        const lease = queue.claim(1);
        assert.equal(lease.id, job.id);
        assert.equal(second.claim(1), null);
        assert.equal(second.complete(2, lease.id, lease.leaseToken, { other: true }), null);
        assert.equal(queue.complete(1, lease.id, "wrong", { other: true }), null);
        assert.equal(queue.list(1)[0].leaseToken, undefined);
        const result = { observations: ["validated local workflow"] };
        assert.equal(second.complete(1, lease.id, lease.leaseToken, result).status, "completed");
        assert.deepEqual(queue.list(1)[0].result, result);
        assert.equal(queue.complete(1, lease.id, lease.leaseToken, { other: true }), null);
    } finally {
        second.close();
        queue.close();
    }
});

test("expired and explicitly failed leases retry within their limit", (t) => {
    let now = Date.UTC(2026, 0, 1);
    const queue = openAgentQueue(queuePath(t), { clock: () => now, maxAttempts: 2, leaseMs: 50 });
    try {
        queue.enqueue(1, { mode: "research" });
        const expired = queue.claim(1);
        now += 50;
        assert.equal(queue.complete(1, expired.id, expired.leaseToken, {}), null);
        const retried = queue.claim(1);
        assert.equal(retried.id, expired.id);
        assert.equal(retried.attempts, 2);
        assert.notEqual(retried.leaseToken, expired.leaseToken);
        assert.equal(queue.fail(1, retried.id, retried.leaseToken, "local source unavailable").status, "failed");
        assert.equal(queue.claim(1), null);

        const another = queue.enqueue(1, { mode: "report" });
        const lease = queue.claim(1);
        assert.equal(queue.fail(1, lease.id, lease.leaseToken, "retryable").status, "queued");
        assert.equal(queue.claim(1).id, another.id);
        now += 50;
        assert.equal(queue.list(1).find(({ id }) => id === another.id).status, "failed");
    } finally {
        queue.close();
    }
});

test("agent queue refuses to add tables to an existing owner database", (t) => {
    const path = queuePath(t);
    const db = new Database(path);
    try {
        db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY)");
        assert.throws(() => openAgentQueue(path), /separate SQLite database/);
        assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'agent_jobs'").get(), undefined);
    } finally {
        db.close();
    }
});

test("remote handoffs reject results saved before provider destination changes", () => {
    const { createOrchestrator } = require("../agents/orchestrator");
    const queue = openAgentQueue(":memory:");
    const owner = 1;
    for (const destinationId of ["old-destination", "new-destination"]) {
        queue.enqueue(owner, { agent: "MARKET_INTELLIGENCE", provider: "openai", destinationId });
        const job = queue.claim(owner);
        queue.complete(owner, job.id, job.leaseToken, { text: "Prior model output" });
    }
    const [current, prior] = queue.list(owner);
    const orchestrator = createOrchestrator({ queue, providers: {
        openai: { destinationId: "new-destination" }
    }, remoteEnabled: true, activeOwnerId: () => null });
    const task = { agent: "MARKET_INTELLIGENCE", provider: "openai", input: "Summarize evidence" };
    try {
        assert.equal(orchestrator.submit(owner, { ...task, contextTaskId: prior.id }).status, 422);
        assert.equal(orchestrator.submit(owner, { ...task, contextTaskId: current.id }).status, 202);
    } finally {
        orchestrator.close();
    }
});

test("opt-in remote failover records the authenticated local provider and keeps its output local", async () => {
    const { createOrchestrator } = require("../agents/orchestrator");
    const queue = openAgentQueue(":memory:");
    const orchestrator = createOrchestrator({ queue, activeOwnerId: () => 1, remoteEnabled: true,
        localFallback: true, providers: {
            openai: { destinationId: "fixture", async generate() { throw Error("Unavailable"); } },
            local: { authenticated: true, async generate() { return "Local review"; } }
        } });
    try {
        const payload = { agent: "MARKET_INTELLIGENCE", provider: "openai", input: "Review evidence" };
        const submitted = orchestrator.submit(1, payload);
        assert.equal(submitted.status, 202);
        await new Promise(resolve => setImmediate(resolve));
        const status = orchestrator.status(1);
        assert.equal(status.tasks[0].result.actualProvider, "local");
        assert.equal(status.providers.find(provider => provider.name === "openai").requestsSinceStartup, 1);
        assert.equal(status.providers.find(provider => provider.name === "local").requestsSinceStartup, 1);
        assert.equal(orchestrator.submit(1, { ...payload, contextTaskId: submitted.task.id }).status, 422);
    } finally {
        orchestrator.close();
    }
});

test("manual retry preserves the failed job input and context and renews the attempt budget", t => {
    const queue = openAgentQueue(":memory:", { maxAttempts: 1 });
    t.after(() => queue.close());
    const input = { agent: "MARKET_INTELLIGENCE", provider: "local", input: "Original report request", contextTaskId: "original-context" };
    const queued = queue.enqueue(1, input);
    const claimed = queue.claim(1);
    assert.equal(queue.fail(1, queued.id, claimed.leaseToken, "fixture failure").status, "failed");
    assert.equal(queue.retryFailed(2, queued.id), null);
    const retried = queue.retryFailed(1, queued.id);
    assert.equal(retried.id, queued.id);
    assert.equal(retried.status, "queued");
    assert.equal(retried.attempts, 0);
    assert.deepEqual(retried.input, input);
    assert.equal(queue.retryFailed(1, queued.id), null);
    assert.equal(queue.claim(1).attempts, 1);
});
