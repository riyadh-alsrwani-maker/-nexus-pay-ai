"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { skillContext, skillsFor, catalog, parseSkill, MAX_CONTEXT } = require("../services/tradingSkills");
const { registry } = require("../agents/registry");
const { engineProfiles } = require("../agents/engineProfiles");

const desk = engineProfiles.find(profile => profile.id === "trading_desk").specialists;

test("every trading desk agent gets the shared standards plus a specialist playbook", () => {
    for (const id of desk) {
        const ids = skillsFor(id).map(skill => skill.id);
        assert.equal(ids[0], "desk-standards", id);
        assert.ok(ids.length >= 2, id + " has no specialist skill");
        const context = skillContext(id);
        assert.match(context, /INVALIDATION:/);
        assert.ok(context.length <= MAX_CONTEXT);
    }
});

test("non-trading agents get no trading playbook", () => {
    const extra = ["MARKET_INTELLIGENCE", "OWNER_ASSET_MANAGEMENT", "MARKET_PAPER_RESEARCH"];
    for (const agent of registry.filter(a => !desk.includes(a.id) && !extra.includes(a.id))) {
        assert.equal(skillContext(agent.id), "", agent.id);
    }
});

test("every desk agent also carries at least one Trader skill", () => {
    for (const id of desk) assert.ok(skillsFor(id).some(skill => skill.id.startsWith("trader-")), id);
    const traders = catalog().filter(skill => skill.id.startsWith("trader-"));
    assert.equal(traders.length, 11);
});

test("catalog lists unique skills", () => {
    const ids = catalog().map(skill => skill.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes("risk-and-sizing") && ids.includes("gold-regime-analysis"));
});

test("malformed skill files are rejected", () => {
    assert.throws(() => parseSkill("x.md", "no front matter"), /front matter/);
    assert.throws(() => parseSkill("bad-id.md", "---\nid: other-id\ntitle: T\nagents: [RISK_MANAGER]\n---\nbody"), /id matching/);
    assert.throws(() => parseSkill("ghost.md", "---\nid: ghost\ntitle: T\nagents: [NOT_AN_AGENT]\n---\nbody"), /unknown agent/);
});
