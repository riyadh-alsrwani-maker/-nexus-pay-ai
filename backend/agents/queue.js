"use strict";

const { createHmac, randomUUID } = require("node:crypto");
const Database = require("better-sqlite3");

function requireOwner(ownerId) {
    if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new TypeError("Invalid owner ID");
}

function encode(value) {
    const json = JSON.stringify(value);
    if (typeof json !== "string" || Buffer.byteLength(json) > 256 * 1024) {
        throw new TypeError("Queue payload must be JSON no larger than 256 KiB");
    }
    return json;
}

function jobFromRow(row) {
    return row && {
        id: row.id,
        ownerId: row.owner_id,
        input: JSON.parse(row.input),
        status: row.status,
        attempts: row.attempts,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
        result: row.result === null ? null : JSON.parse(row.result),
        error: row.error
    };
}

function verifyAudit(db, auditKey, checkpoint) {
    let previous = "";
    let head = null;
    let matchedCheckpoint = checkpoint === undefined;
    if (checkpoint !== undefined && (!Number.isSafeInteger(checkpoint?.id) || checkpoint.id < 1 ||
        !/^[a-f0-9]{64}$/.test(checkpoint.seal ?? ""))) throw new Error("Invalid agent audit checkpoint");
    for (const row of db.prepare("SELECT id, owner_id, action, ref, at, seal FROM agent_audit ORDER BY id").iterate()) {
        if (!auditKey || auditSeal(auditKey, previous, row.owner_id, row.action, row.ref, row.at) !== row.seal) {
            throw new Error("Agent audit integrity verification failed");
        }
        if (checkpoint?.id === row.id && checkpoint.seal === row.seal) matchedCheckpoint = true;
        previous = row.seal;
        head = { id: row.id, seal: row.seal };
    }
    if (!matchedCheckpoint) throw new Error("Agent audit checkpoint missing or altered");
    return head;
}

function auditSeal(key, previous, ownerId, action, ref, at) {
    return createHmac("sha256", key).update(JSON.stringify(["nexus-agent-audit-v1", previous, ownerId, action, ref, at])).digest("hex");
}

function openAgentQueue(dbPath, { clock = Date.now, maxAttempts = 3, leaseMs = 60_000, auditKey, checkpoint } = {}) {
    if (typeof dbPath !== "string" || !dbPath) throw new TypeError("Queue database path is required");
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10 ||
        !Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 3_600_000) {
        throw new RangeError("Invalid queue lease or retry configuration");
    }

    const db = new Database(dbPath);
    try {
        db.pragma("busy_timeout = 5000");
        db.transaction(() => {
            const unexpected = db.prepare(
                `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN
                ('agent_jobs', 'agent_controls', 'agent_audit', 'agent_usage', 'agent_daily_runs', 'sqlite_sequence',
                 'growth_records', 'growth_events', 'growth_settings', 'growth_runs', 'growth_schema') LIMIT 1`
            ).get();
            if (unexpected) throw new Error("Agent queue requires a separate SQLite database");
            db.exec(`
                CREATE TABLE IF NOT EXISTS agent_jobs (
                    id TEXT PRIMARY KEY,
                    owner_id INTEGER NOT NULL,
                    input TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'completed', 'failed')),
                    attempts INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL,
                    lease_token TEXT,
                    lease_until INTEGER,
                    result TEXT,
                    error TEXT
                );
                CREATE INDEX IF NOT EXISTS agent_jobs_owner_status_created
                    ON agent_jobs(owner_id, status, created_at);
                CREATE TABLE IF NOT EXISTS agent_controls (
                    owner_id INTEGER PRIMARY KEY,
                    state TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS agent_audit (
                    id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, action TEXT NOT NULL,
                    ref TEXT NOT NULL, at INTEGER NOT NULL, seal TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS agent_usage (
                    provider TEXT NOT NULL, day TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 0,
                    measured INTEGER NOT NULL DEFAULT 0, input_tokens INTEGER NOT NULL DEFAULT 0,
                    output_tokens INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(provider, day)
                );
                CREATE TABLE IF NOT EXISTS agent_daily_runs (
                    owner_id INTEGER NOT NULL, agent TEXT NOT NULL, day TEXT NOT NULL,
                    PRIMARY KEY(owner_id, agent, day)
                );
            `);
        }).immediate();
        verifyAudit(db, auditKey, checkpoint);
    } catch (error) {
        db.close();
        throw error;
    }

    const get = db.prepare("SELECT * FROM agent_jobs WHERE owner_id = ? AND id = ?");
    const readControls = db.prepare("SELECT state FROM agent_controls WHERE owner_id = ?");
    const writeControls = db.prepare(`INSERT INTO agent_controls (owner_id, state) VALUES (?, ?)
        ON CONFLICT(owner_id) DO UPDATE SET state = excluded.state`);
    const auditHead = db.prepare("SELECT id, seal FROM agent_audit ORDER BY id DESC LIMIT 1");
    const reserveRequest = db.prepare(`INSERT INTO agent_usage (provider, day, requests) VALUES (?, ?, 1)
        ON CONFLICT(provider, day) DO UPDATE SET requests = requests + 1 WHERE requests < ?`);
    const releaseRequest = db.prepare("UPDATE agent_usage SET requests = requests - 1 WHERE provider = ? AND day = ? AND requests > 0");
    const recordUsage = db.prepare(`UPDATE agent_usage SET measured = measured + 1,
        input_tokens = input_tokens + ?, output_tokens = output_tokens + ? WHERE provider = ? AND day = ?`);
    const dailyUsage = db.prepare(`SELECT provider, requests, measured, input_tokens AS inputTokens,
        output_tokens AS outputTokens FROM agent_usage WHERE day = ? ORDER BY provider`);
    const insertAudit = db.prepare("INSERT INTO agent_audit (owner_id, action, ref, at, seal) VALUES (?, ?, ?, ?, ?)");
    function audit(ownerId, action, ref, at) {
        if (!auditKey) return;
        insertAudit.run(ownerId, action, ref, at, auditSeal(auditKey, auditHead.get()?.seal ?? "", ownerId, action, ref, at));
    }
    const saveControls = db.transaction((ownerId, state, action) => {
        writeControls.run(ownerId, encode(state));
        audit(ownerId, "control_" + action, encode(state), clock());
    });
    const insert = db.prepare(`
        INSERT INTO agent_jobs (id, owner_id, input, status, created_at, updated_at)
        VALUES (?, ?, ?, 'queued', ?, ?)
    `);
    const listJobs = db.prepare(`
        SELECT * FROM agent_jobs WHERE owner_id = ?
        ORDER BY created_at DESC, rowid DESC LIMIT 100
    `);
    const recover = db.prepare(`
        UPDATE agent_jobs SET
            status = CASE WHEN attempts >= @maxAttempts THEN 'failed' ELSE 'queued' END,
            error = 'Worker lease expired',
            lease_token = NULL, lease_until = NULL, updated_at = @now
        WHERE owner_id = @ownerId AND status = 'running' AND lease_until <= @now
        RETURNING id, status
    `);
    const activeAgent = db.prepare(`SELECT 1 FROM agent_jobs WHERE owner_id = ?
        AND status IN ('queued','running') AND json_extract(input,'$.agent') = ? LIMIT 1`);
    const pick = db.prepare(`
        SELECT id FROM agent_jobs WHERE owner_id = ? AND status = 'queued' AND attempts < ?
        AND NOT EXISTS (SELECT 1 FROM json_each(?) WHERE value = json_extract(agent_jobs.input, '$.agent'))
        AND (? IS NULL OR (json_type(input, '$.decisionRisks') IS NOT NULL) = ?)
        ORDER BY created_at, rowid LIMIT 1
    `);
    const acquire = db.prepare(`
        UPDATE agent_jobs SET status = 'running', attempts = attempts + 1, error = NULL,
            lease_token = ?, lease_until = ?, updated_at = ?
        WHERE owner_id = ? AND id = ?
    `);
    const finish = db.prepare(`
        UPDATE agent_jobs SET status = 'completed', lease_token = NULL, lease_until = NULL,
            result = @result, error = NULL, updated_at = @now
        WHERE owner_id = @ownerId AND id = @id AND status = 'running'
            AND lease_token = @leaseToken AND lease_until > @now
        RETURNING *
    `);
    const recordFailure = db.prepare(`
        UPDATE agent_jobs SET
            status = CASE WHEN @final OR attempts >= @maxAttempts THEN 'failed' ELSE 'queued' END,
            lease_token = NULL, lease_until = NULL, error = @reason, updated_at = @now
        WHERE owner_id = @ownerId AND id = @id AND status = 'running'
            AND lease_token = @leaseToken AND lease_until > @now
        RETURNING *
    `);
    const restartFailed = db.prepare(`
        UPDATE agent_jobs SET status='queued', attempts=0, error=NULL, updated_at=@now
        WHERE owner_id=@ownerId AND id=@id AND status='failed'
        RETURNING *
    `);
    const retryJob = db.transaction((ownerId, id, now) => {
        const row = get.get(ownerId, id);
        if (!row || row.status !== "failed") return null;
        const job = jobFromRow(row);
        if (activeAgent.get(ownerId, job.input.agent)) return null;
        const restarted = restartFailed.get({ ownerId, id, now });
        if (restarted) audit(ownerId, "manually_requeued", id, now);
        return jobFromRow(restarted) || null;
    });
    const claimNext = db.transaction((ownerId, pausedAgents, decisions) => {
        const now = clock();
        recoverLeases(ownerId, now);
        const job = pick.get(ownerId, maxAttempts, JSON.stringify(pausedAgents), decisions, decisions);
        if (!job) return null;
        const leaseToken = randomUUID();
        acquire.run(leaseToken, now + leaseMs, now, ownerId, job.id);
        audit(ownerId, "claimed", job.id, now);
        return { ...jobFromRow(get.get(ownerId, job.id)), leaseToken };
    });
    const reserveDailyRun = db.prepare("INSERT OR IGNORE INTO agent_daily_runs (owner_id, agent, day) VALUES (?, ?, ?)");
    const enqueueJob = db.transaction((id, ownerId, input, now, uniqueActiveAgent, scheduleDay) => {
        const existing = get.get(ownerId, id);
        if (existing) return jobFromRow(existing);
        if (uniqueActiveAgent && activeAgent.get(ownerId, input.agent)) return null;
        if (scheduleDay && !reserveDailyRun.run(ownerId, input.agent, scheduleDay).changes) return null;
        insert.run(id, ownerId, encode(input), now, now);
        audit(ownerId, "queued", id, now);
        return jobFromRow(get.get(ownerId, id));
    });
    function recoverLeases(ownerId, now) {
        for (const job of recover.all({ ownerId, maxAttempts, now })) {
            audit(ownerId, "lease_expired_" + job.status, job.id, now);
        }
    }
    const inspectJobs = db.transaction((ownerId) => {
        recoverLeases(ownerId, clock());
        return listJobs.all(ownerId).map(jobFromRow);
    });
    const transition = db.transaction((statement, parameters) => {
        const row = statement.get(parameters);
        if (row) audit(parameters.ownerId, row.status, parameters.id, parameters.now);
        return jobFromRow(row) || null;
    });

    return {
        reserveRequest(provider, day, limit) {
            return Number.isSafeInteger(limit) && limit > 0 && reserveRequest.run(provider, day, limit).changes === 1;
        },
        // Gives a reserved request back, for one that the provider refused.
        releaseRequest(provider, day) {
            releaseRequest.run(provider, day);
        },
        recordUsage(provider, day, usage) {
            recordUsage.run(usage.input, usage.output, provider, day);
        },
        dailyUsage(day) {
            return dailyUsage.all(day);
        },
        auditCheckpoint() {
            return auditHead.get() ?? null;
        },
        readControls(ownerId) {
            requireOwner(ownerId);
            const row = readControls.get(ownerId);
            return row ? JSON.parse(row.state) : null;
        },
        writeControls(ownerId, state, action) {
            requireOwner(ownerId);
            saveControls.immediate(ownerId, state, action);
        },
        enqueue(ownerId, input, { uniqueActiveAgent = false, scheduleDay, taskId } = {}) {
            requireOwner(ownerId);
            const id = taskId ?? randomUUID();
            const now = clock();
            return enqueueJob.immediate(id, ownerId, input, now, uniqueActiveAgent, scheduleDay);
        },
        get(ownerId, id) {
            requireOwner(ownerId);
            return jobFromRow(get.get(ownerId, id)) || null;
        },
        list(ownerId) {
            requireOwner(ownerId);
            return inspectJobs.immediate(ownerId);
        },
        retryFailed(ownerId, id) {
            requireOwner(ownerId);
            return retryJob.immediate(ownerId, id, clock());
        },
        // decisions: true takes only trading decisions, false only other tasks. Without it, whichever is oldest.
        claim(ownerId, pausedAgents = [], { decisions } = {}) {
            requireOwner(ownerId);
            return claimNext.immediate(ownerId, pausedAgents, decisions === undefined ? null : Number(decisions));
        },
        complete(ownerId, id, leaseToken, result) {
            requireOwner(ownerId);
            return transition.immediate(finish, { ownerId, id, leaseToken, result: encode(result), now: clock() });
        },
        fail(ownerId, id, leaseToken, reason, { final = false } = {}) {
            requireOwner(ownerId);
            if (typeof reason !== "string" || !reason.trim() || reason.length > 500) {
                throw new TypeError("Queue failure reason must contain 1 to 500 characters");
            }
            return transition.immediate(recordFailure, { ownerId, id, leaseToken, reason, maxAttempts, final: final ? 1 : 0, now: clock() });
        },
        close() {
            db.close();
        }
    };
}

module.exports = { openAgentQueue, verifyAudit };
