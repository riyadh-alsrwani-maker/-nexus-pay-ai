"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createMaster } = require("../agents/master");

test("automatic activation rejects reachable but unauthenticated local models", async t => {
    let probes = 0;
    const provider = { name: "local", status: "reachable_unauthenticated" };
    const orchestrator = {
        status: () => ({ providers: [provider], tasks: [] }),
        probe: async () => { probes++; return { status: 200, provider }; },
        setControls() {},
        submit() { assert.fail("Unauthenticated model must not receive an automatic task"); }
    };
    const master = createMaster({ orchestrator, activeOwnerId: () => 1 });
    t.after(() => master.close());
    const result = await master.command(1, { command: "start-all" });
    assert.equal(result.status, 503);
    assert.equal(probes, 1);
});

test("expired authenticated model health is rechecked before activation", async t => {
    const now = Date.parse("2026-12-12T12:00:00Z");
    let probes = 0;
    const orchestrator = {
        status: () => ({ providers: [{ name: "local", status: "connected", checkedAt: new Date(now - 300001).toISOString() }], tasks: [] }),
        probe: async () => { probes++; return { status: 502 }; },
        setControls() {},
        submit() { assert.fail("Stale connection must not permit a new batch"); }
    };
    const master = createMaster({ orchestrator, activeOwnerId: () => 1, clock: () => now });
    t.after(() => master.close());
    assert.equal((await master.command(1, { command: "start-all" })).status, 503);
    assert.equal(probes, 1);
});

test("restart-failed delegates the actual failed task ID instead of generating a new prompt", async t => {
    const restarted = [];
    const orchestrator = {
        status: () => ({ providers: [], tasks: [{
            id: "later-task", agent: "MARKET_INTELLIGENCE", provider: "simulation", status: "completed", createdAt: "2026-12-12T01:00:00Z"
        }, {
            id: "failed-task", agent: "MARKET_INTELLIGENCE", provider: "simulation", status: "failed", createdAt: "2026-12-12T00:00:00Z"
        }] }),
        retryFailed(owner, id) { restarted.push([owner, id]); return true; },
        submit() { assert.fail("Must not create another task"); }
    };
    const master = createMaster({ orchestrator, activeOwnerId: () => 1 });
    t.after(() => master.close());
    assert.equal((await master.command(1, { command: "restart-failed" })).queued, 1);
    assert.deepEqual(restarted, [[1, "failed-task"]]);
});

test("failed activation leaves a paused worker and its tasks untouched", async t => {
    const saved = [];
    let changes = 0;
    const orchestrator = {
        status: () => ({ providers: [], tasks: [] }),
        probe: async () => ({ status: 502 }),
        setControls() { changes++; },
        submit() { assert.fail("Must not submit work"); }
    };
    const store = { readControls: () => null, writeControls: (_owner, state) => saved.push(state.mode) };
    const master = createMaster({ orchestrator, store, activeOwnerId: () => 1 });
    t.after(() => master.close());
    assert.equal((await master.command(1, { command: "pause" })).mode, "paused");
    const result = await master.command(1, { command: "start-all" });
    assert.equal(result.status, 503);
    assert.equal(result.mode, "paused");
    assert.equal(changes, 1);
    assert.deepEqual(saved, ["paused"]);
});
