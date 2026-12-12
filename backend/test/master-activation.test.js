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
