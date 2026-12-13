"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createKnowledgeRadar } = require("../services/knowledgeRadar");

test("public research sweeps are opt-in, rate-bounded, and retain an honest stale status", async () => {
    let now = 10_000;
    let fail = false;
    const calls = [];
    const read = async topic => {
        calls.push(topic);
        if (fail) throw Error("fixture unavailable");
        return { topic, checkedAt: new Date(now).toISOString(), items: topic === "ai" ? [{ title: "Fixture" }] : [] };
    };
    const disabled = createKnowledgeRadar({ enabled: false, read });
    await disabled.refreshAll();
    assert.equal(disabled.status()[0].state, "disabled");
    assert.equal(calls.length, 0);
    const radar = createKnowledgeRadar({ enabled: true, read, clock: () => now });
    const pending = radar.refreshAll();
    assert.equal(radar.refreshAll(), pending);
    await pending;
    assert.equal(calls.length, 3);
    assert.equal(radar.status()[0].state, "available");
    assert.equal(radar.status()[1].state, "empty");
    fail = true;
    now += 3600000;
    await radar.refreshAll();
    assert.equal(radar.status()[0].state, "unavailable");
    assert.deepEqual(radar.status()[0].items, [{ title: "Fixture" }]);
    assert.equal(calls.length, 6);
});
