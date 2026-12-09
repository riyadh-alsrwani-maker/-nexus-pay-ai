"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { discover, startDiscovery } = require("../revenue");

const service = {
    category: "business automation",
    market: "Riyadh",
    problem: "Manual inventory reconciliation",
    offer: "Automate reconciliation from existing CSV exports",
    source: "Local interview record",
    requiresUpfrontSpend: false,
    effortHours: 5
};

test("ranks zero-cost offers, deduplicates evidence and flags conflicting cost estimates", t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-discovery-"));
    t.after(() => fs.rmSync(directory, { recursive: true }));
    fs.writeFileSync(path.join(directory, "observations.json"), JSON.stringify([
        service,
        { ...service, market: "riyadh", source: "Local survey", effortHours: 6 },
        { ...service, offer: "Paid service", requiresUpfrontSpend: false },
        { ...service, offer: "Paid service", requiresUpfrontSpend: true, effortHours: 1 },
        { problem: "Invalid row" }
    ]));
    fs.writeFileSync(path.join(directory, "invalid.json"), "{");

    const report = discover(directory);
    assert.equal(report.status, "partial");
    assert.equal(report.errors.length, 2);
    assert.equal(report.opportunities.length, 2);
    assert.equal(report.opportunities[0].status, "candidate_for_validation");
    assert.equal(report.opportunities[0].effortHours, 6);
    assert.deepEqual(report.opportunities[0].sources, ["Local interview record", "Local survey"]);
    assert.equal(report.opportunities[1].status, "requires_owner_approval");
});

test("reports unconfigured and unavailable inputs honestly", () => {
    assert.equal(discover().status, "unconfigured");
    assert.equal(discover(__filename).status, "unavailable");
});

test("discovers newly supplied observations on the next scan", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-rescan-"));
    t.after(() => fs.rmSync(directory, { recursive: true }));
    const getReport = startDiscovery(directory, 10);
    assert.equal(getReport().opportunities.length, 0);
    fs.writeFileSync(path.join(directory, "new.json"), JSON.stringify([service]));
    for (let attempt = 0; attempt < 20 && !getReport().opportunities.length; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(getReport().opportunities.length, 1);
});
