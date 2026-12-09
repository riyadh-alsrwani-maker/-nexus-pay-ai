"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startMarketSignals } = require("../services/marketSignals");

test("collects public-only market evidence and distinguishes missing markets", async t => {
    const calls = [];
    let outage = false;
    const monitor = startMarketSignals("sa, eg,sa", { fetchImpl: async (url, options) => {
        calls.push(url.href);
        assert.equal(url.origin, "https://api.worldbank.org");
        assert.equal(options.redirect, "error");
        assert.equal(options.headers, undefined);
        const [, , , country, , indicator] = url.pathname.split("/");
        if (outage || country === "EG") return new Response(null, { status: 503 });
        return Response.json([{}, [
            { country: { id: country, value: "Saudi Arabia" }, indicator: { id: indicator }, date: "2022", value: 42 },
            { country: { id: country, value: "Saudi Arabia" }, indicator: { id: indicator }, date: "2024", value: 85 },
            { country: { id: "AE", value: "Other" }, indicator: { id: indicator }, date: "2025", value: 90 }
        ]]);
    } });
    t.after(monitor.close);
    const snapshot = await monitor.refresh();
    assert.equal(calls.length, 4);
    assert.equal(snapshot.status, "partial");
    assert.deepEqual(snapshot.failedCountries, ["EG"]);
    assert.equal(snapshot.opportunities[0].marketEvidence.internetUseYear, "2024");
    assert.equal(snapshot.opportunities[0].marketEvidence.internetUsePercent, 85);
    assert.equal(snapshot.opportunities[0].status, "candidate_for_validation");
    outage = true;
    const stale = await monitor.refresh();
    assert.equal(stale.status, "unavailable");
    assert.equal(stale.opportunities[0].marketEvidence.stale, true);
});

test("rejects malformed country selection before any network call", () => {
    assert.throws(() => startMarketSignals("SA,https://example.test"), /country codes/);
    assert.equal(startMarketSignals().get().status, "unconfigured");
});
