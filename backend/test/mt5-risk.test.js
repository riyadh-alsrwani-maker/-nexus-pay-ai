"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const Database = require("better-sqlite3");
const { createMt5Risk } = require("../services/mt5Risk");

const sample = {
    server: "Tickmill-Live", accountId: "12345678", accountMode: "real",
    equity: 10000, sentAt: Date.parse("2026-01-01T23:59:50Z") / 1000
};

test("UTC loss baseline and halt survive reopening, recovery and concurrent connections", t => {
    const directory = mkdtempSync(join(tmpdir(), "mt5-risk-"));
    const open = [];
    t.after(() => {
        for (const db of open) db.close();
        rmSync(directory, { recursive: true, force: true });
    });
    function connect() {
        const db = new Database(join(directory, "risk.db"));
        open.push(db);
        return { db, record: createMt5Risk(db) };
    }
    const first = connect();
    assert.deepEqual(first.record(sample), { halted: false, lossPct: 0, day: "2026-01-01" });
    first.db.close();
    const second = connect(), other = connect();
    const at = (seconds, equity) => ({ ...sample, sentAt: sample.sentAt + seconds, equity });
    assert.equal(second.record(at(1, 9801)).halted, false);
    assert.deepEqual(other.record(at(2, 9800)), { halted: true, lossPct: 2, day: "2026-01-01" });
    assert.throws(() => second.record(at(2, 12000)), { code: "MT5_REPLAY" });
    second.db.close();
    other.db.close();
    const { record } = connect();
    assert.equal(record(at(9, 10200)).halted, true);
    assert.deepEqual(record(at(10, 9000)), { halted: false, lossPct: 0, day: "2026-01-02" });
    assert.throws(() => record(at(8, 10000)), { code: "MT5_REPLAY" });
    assert.equal(record(at(11, 8820)).halted, true);
});

test("invalid reports cannot pin or replace a terminal, even after midnight", t => {
    const db = new Database(":memory:");
    t.after(() => db.close());
    const record = createMt5Risk(db);
    for (const change of [{ equity: NaN }, { equity: Infinity }, { accountId: "0" },
        { server: "Invalid/Server" }, { accountMode: "unknown" }, { sentAt: 1.5 }]) {
        assert.throws(() => record({ ...sample, ...change }), { code: "MT5_INVALID" });
    }
    assert.equal(record(sample).halted, false);
    for (const change of [{ accountId: "5678" }, { server: "Tickmill-Other" }, { accountMode: "demo" }]) {
        assert.throws(() => record({ ...sample, sentAt: sample.sentAt + 100, ...change }),
            { code: "MT5_ACCOUNT_MISMATCH" });
    }
    assert.equal(record({ ...sample, sentAt: sample.sentAt + 1, equity: 0 }).halted, true);
    assert.equal(record({ ...sample, sentAt: sample.sentAt + 100, equity: -1 }).halted, true);
    assert.equal(record({ ...sample, sentAt: sample.sentAt + 110 }).halted, true);
});

test("a decimal price on the exact 2% boundary trips the latch", t => {
    const db = new Database(":memory:");
    t.after(() => db.close());
    const record = createMt5Risk(db);
    record({ ...sample, equity: 3.50 });
    assert.equal(record({ ...sample, sentAt: sample.sentAt + 1, equity: 3.43 }).halted, true);
});

test("an account that was never funded is not a loss, and its first deposit becomes the baseline", t => {
    const db = new Database(":memory:");
    t.after(() => db.close());
    const record = createMt5Risk(db);
    const at = (seconds, equity) => ({ ...sample, sentAt: Date.parse("2026-01-02T10:00:00Z") / 1000 + seconds, equity });
    assert.deepEqual(record(at(0, 0)), { halted: false, lossPct: 0, day: "2026-01-02" });
    assert.equal(record(at(60, 0)).halted, false);
    assert.deepEqual(record(at(120, 100)), { halted: false, lossPct: 0, day: "2026-01-02" });
    assert.equal(record(at(180, 98)).halted, true);
    assert.equal(record(at(240, 0)).halted, true);
});

test("a negative balance halts even on an account that started empty", t => {
    const db = new Database(":memory:");
    t.after(() => db.close());
    const record = createMt5Risk(db);
    assert.equal(record({ ...sample, equity: 0 }).halted, false);
    assert.equal(record({ ...sample, sentAt: sample.sentAt + 1, equity: -1 }).halted, true);
});
