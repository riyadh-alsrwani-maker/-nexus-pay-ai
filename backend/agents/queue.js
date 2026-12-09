"use strict";

const { randomUUID } = require("node:crypto");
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

function openAgentQueue(dbPath, { clock = Date.now, maxAttempts = 3, leaseMs = 60_000 } = {}) {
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
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('agent_jobs', 'sqlite_sequence') LIMIT 1"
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
            `);
        }).immediate();
    } catch (error) {
        db.close();
        throw error;
    }

    const get = db.prepare("SELECT * FROM agent_jobs WHERE owner_id = ? AND id = ?");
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
    `);
    const pick = db.prepare(`
        SELECT id FROM agent_jobs WHERE owner_id = ? AND status = 'queued' AND attempts < ?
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
            status = CASE WHEN attempts >= @maxAttempts THEN 'failed' ELSE 'queued' END,
            lease_token = NULL, lease_until = NULL, error = @reason, updated_at = @now
        WHERE owner_id = @ownerId AND id = @id AND status = 'running'
            AND lease_token = @leaseToken AND lease_until > @now
        RETURNING *
    `);
    const claimNext = db.transaction((ownerId) => {
        const now = clock();
        recover.run({ ownerId, maxAttempts, now });
        const job = pick.get(ownerId, maxAttempts);
        if (!job) return null;
        const leaseToken = randomUUID();
        acquire.run(leaseToken, now + leaseMs, now, ownerId, job.id);
        return { ...jobFromRow(get.get(ownerId, job.id)), leaseToken };
    });

    return {
        enqueue(ownerId, input) {
            requireOwner(ownerId);
            const id = randomUUID();
            const now = clock();
            insert.run(id, ownerId, encode(input), now, now);
            return jobFromRow(get.get(ownerId, id));
        },
        get(ownerId, id) {
            requireOwner(ownerId);
            return jobFromRow(get.get(ownerId, id)) || null;
        },
        list(ownerId) {
            requireOwner(ownerId);
            recover.run({ ownerId, maxAttempts, now: clock() });
            return listJobs.all(ownerId).map(jobFromRow);
        },
        claim(ownerId) {
            requireOwner(ownerId);
            return claimNext.immediate(ownerId);
        },
        complete(ownerId, id, leaseToken, result) {
            requireOwner(ownerId);
            const row = finish.get({ ownerId, id, leaseToken, result: encode(result), now: clock() });
            return jobFromRow(row) || null;
        },
        fail(ownerId, id, leaseToken, reason) {
            requireOwner(ownerId);
            if (typeof reason !== "string" || !reason.trim() || reason.length > 500) {
                throw new TypeError("Queue failure reason must contain 1 to 500 characters");
            }
            const row = recordFailure.get({ ownerId, id, leaseToken, reason, maxAttempts, now: clock() });
            return jobFromRow(row) || null;
        },
        close() {
            db.close();
        }
    };
}

module.exports = { openAgentQueue };
