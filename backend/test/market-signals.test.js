"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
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

test("restores verified observations across restarts and preserves GDP on a partial outage", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-world-bank-state-"));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const statePath = path.join(directory, "world_bank_state.json");
    const fetchImpl = async url => Response.json([{}, [{
        countryiso3code: "ARE", indicator: { id: url.pathname.split("/").at(-1) }, date: "2024", value: 85
    }]]);
    const first = startMarketSignals("ARE,SAU", { statePath, fetchImpl });
    t.after(first.close);
    const initial = await first.refresh();
    first.close();
    assert.equal(initial.cache, "available");
    assert.equal(initial.countryStatus.ARE.status, "verified");
    const verifiedAt = initial.opportunities[0].marketEvidence.gdpLastVerifiedAt;

    const reopened = startMarketSignals("ARE", {
        statePath,
        fetchImpl: url => url.pathname.endsWith("NY.GDP.MKTP.CD") ? new Response(null, { status: 503 }) : fetchImpl(url)
    });
    t.after(reopened.close);
    assert.equal(reopened.get().opportunities[0].marketEvidence.stale, true);
    assert.equal(reopened.get().countryStatus.ARE.checkedAt, initial.countryStatus.ARE.checkedAt);
    const result = await reopened.refresh();
    assert.equal(result.status, "partial");
    assert.deepEqual(result.countryStatus.ARE.indicators, { internetUse: true, gdp: false });
    assert.equal(result.opportunities[0].marketEvidence.gdpUsd, 85);
    assert.equal(result.opportunities[0].marketEvidence.gdpLastVerifiedAt, verifiedAt);
    assert.equal(result.opportunities[0].marketEvidence.stale, true);
    const stored = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.deepEqual(Object.keys(stored.countries), ["ARE"]);
    assert.deepEqual(fs.readdirSync(directory), ["world_bank_state.json"]);
});

test("an unrelated state file is preserved and the scan continues", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-world-bank-invalid-"));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const statePath = path.join(directory, "existing.json");
    fs.writeFileSync(statePath, '{"unrelated":true}');
    const monitor = startMarketSignals("ARE", { statePath, fetchImpl: async () => new Response(null, { status: 503 }) });
    t.after(monitor.close);
    const report = await monitor.refresh();
    assert.equal(report.cache, "unavailable");
    assert.equal(report.countryStatus.ARE.status, "unavailable");
    assert.equal(fs.readFileSync(statePath, "utf8"), '{"unrelated":true}');
});

test("older observations cannot overwrite newer observations or appear fresh", async t => {
    let year = "2024";
    const monitor = startMarketSignals("ARE", { fetchImpl: async url => {
        const id = url.pathname.split("/").at(-1);
        return Response.json([{}, [{ countryiso3code: "ARE", indicator: { id }, date: year, value: 50 }]]);
    } });
    t.after(monitor.close);
    assert.equal((await monitor.refresh()).countryStatus.ARE.status, "verified");
    year = "2020";
    const latest = await monitor.refresh();
    assert.equal(latest.countryStatus.ARE.status, "unavailable");
    assert.equal(latest.opportunities[0].marketEvidence.internetUseYear, "2024");
    assert.equal(latest.opportunities[0].marketEvidence.stale, true);
});
