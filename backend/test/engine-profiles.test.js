"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { registry, agentById } = require("../agents/registry");
const { engineProfiles, describeEngineProfiles } = require("../agents/engineProfiles");

test("engine profiles cover all registered specialists and retain bilingual labels", () => {
    const ids = new Set(engineProfiles.map(engine => engine.id));
    assert.equal(ids.size, 10);
    const specialists = new Set(engineProfiles.flatMap(engine => engine.specialists));
    assert.deepEqual(specialists, new Set(registry.map(agent => agent.id)));
    for (const engine of describeEngineProfiles()) {
        assert.ok(engine.label.ar);
        assert.ok(engine.label.en);
        for (const specialist of engine.specialists) {
            assert.equal(specialist.preferredVerifiedProvider, null);
            assert.ok(specialist.providers.every(provider => agentById.get(specialist.id).allowedProviders.includes(provider.name)));
        }
    }
});

test("selection distinguishes verified providers from simulations and enforces local university and private routes", () => {
    const checkedAt = "2026-12-12T00:00:00.000Z";
    const providers = [
        { name: "local", status: "reachable_unauthenticated", checkedAt },
        { name: "openai", model: "fixture-openai", status: "connected", checkedAt, apiKey: "fixture-credential" },
        { name: "anthropic", status: "connected" },
        { name: "google", status: "disabled", checkedAt },
        { name: "external", status: "connected", checkedAt },
        { name: "simulation", status: "connected", checkedAt }
    ];
    const profiles = describeEngineProfiles({ providers });
    const specialist = id => profiles.find(engine => engine.id === id).specialists[0];
    const market = specialist("markets");
    assert.equal(market.preferredVerifiedProvider, "openai");
    assert.equal(market.providers.find(provider => provider.name === "anthropic").status, "unverified");
    assert.equal(market.providers.find(provider => provider.name === "simulation").status, "simulated");
    assert.deepEqual(market.providers.find(provider => provider.name === "openai"), {
        name: "openai", model: "fixture-openai", status: "connected", checkedAt
    });
    assert.deepEqual(specialist("university").providers.map(provider => provider.name), ["local"]);
    for (const id of ["university", "financial_analysis", "defensive_security", "monitoring"]) {
        assert.equal(specialist(id).preferredVerifiedProvider, null);
        assert.ok(specialist(id).providers.every(provider => ["local", "simulation"].includes(provider.name)));
    }
    const localVerified = describeEngineProfiles({ providers: [{ name: "local", status: "connected", checkedAt }, ...providers.slice(1)] });
    assert.equal(localVerified.find(engine => engine.id === "markets").specialists[0].preferredVerifiedProvider, "local");
});
