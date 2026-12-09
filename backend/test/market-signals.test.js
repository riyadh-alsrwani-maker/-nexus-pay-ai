"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startMarketSignals } = require("../services/marketSignals");

test("collects public-only market evidence and distinguishes missing markets", async t => {
    const calls = [];
    let outage = false;
    const monitor = startMarketSignals("AE, eg,ARE,SAU", { fetchImpl: async (url, options) => {
        calls.push(url.href);
        assert.equal(url.origin, "https://api.worldbank.org");
        assert.equal(options.redirect, "error");
        assert.equal(options.headers, undefined);
        const [, , , country, , indicator] = url.pathname.split("/");
        if (outage || country === "EGY") return new Response(null, { status: 503 });
        return Response.json([{}, [
            { countryiso3code: country, indicator: { id: indicator }, date: "2022", value: 42 },
            { countryiso3code: country, indicator: { id: indicator }, date: "2024", value: 85 },
            { countryiso3code: "SAU", indicator: { id: indicator }, date: "2025", value: 90 }
        ]]);
    } });
    t.after(monitor.close);
    const snapshot = await monitor.refresh();
    assert.equal(calls.length, 4);
    assert.equal(snapshot.status, "partial");
    assert.equal(snapshot.countryStatus.ARE.status, "verified");
    assert.equal(snapshot.countryStatus.EGY.status, "unavailable");
    assert.ok(snapshot.countryStatus.ARE.checkedAt);
    assert.ok(calls.every(url => !url.includes("/SAU/") && url.includes("per_page=100")));
    assert.deepEqual(snapshot.failedCountries, ["EGY"]);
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
    assert.equal(startMarketSignals("").get().status, "unconfigured");
});

test("default scans exactly twenty configured countries and only HTTP 200 with data verifies them", async t => {
    const markets = new Set();
    const monitor = startMarketSignals(undefined, { fetchImpl: async url => {
        const market = url.pathname.split("/")[3];
        markets.add(market);
        return market === "ARE" ? Response.json([{}, []], { status: 200 }) : new Response(null, { status: 204 });
    } });
    t.after(monitor.close);
    const snapshot = await monitor.refresh();
    assert.equal(markets.size, 20);
    assert.equal(markets.has("SAU"), false);
    assert.equal(snapshot.status, "unavailable");
    assert.equal(Object.keys(snapshot.countryStatus).length, 20);
    assert.equal(snapshot.countryStatus.ARE.status, "unavailable");
});
