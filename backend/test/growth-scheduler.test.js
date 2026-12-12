"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createGrowthScheduler } = require("../services/growthScheduler");

test("growth retry retains the same daily report ID after temporary dispatch failure", async t => {
    const work = { id: "persisted-report-task-id", summary: '[{"countryCode":"ARE"}]' };
    const calls = [];
    const events = [];
    let linked = false;
    const scheduler = createGrowthScheduler({
        listEnabledOwners: () => [1],
        snapshot: () => [],
        prepare: () => linked ? null : work,
        enqueue: (owner, pending) => {
            calls.push([owner, pending.id]);
            if (calls.length === 1) return false;
            linked = true;
            return true;
        },
        audit: event => events.push(event.status)
    });
    t.after(() => scheduler.close());
    await scheduler.tick();
    await scheduler.tick();
    await scheduler.tick();
    assert.deepEqual(calls, [[1, work.id], [1, work.id]]);
    assert.deepEqual(events, ["failed", "enqueued"]);
});
