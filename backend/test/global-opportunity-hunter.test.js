"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildHunterMission } = require("../services/globalOpportunityHunter");

test("Global Opportunity Hunter constrains discovery and review to supplied evidence", () => {
    assert.equal(buildHunterMission("execute", null, []), null);
    assert.equal(buildHunterMission("evaluate", null, []), null);
    const candidates = ["ARE", "EGY", "USA", "SAU", "KEN", "NGA", "CAN"].map(countryCode => ({ countryCode }));
    const discovery = buildHunterMission("discover", null, candidates);
    assert.match(discovery, /MIRACLE OPPORTUNITY HUNTER/);
    assert.match(discovery, /Do not approve or execute/);
    assert.match(discovery, /"countryCode":"ARE"/);
    assert.doesNotMatch(discovery, /"countryCode":"CAN"/);
    const opportunity = { id: "candidate", problem: "Inventory delays", privateAmount: 5555 };
    assert.match(buildHunterMission("evaluate", opportunity, []), /Inventory delays/);
    assert.doesNotMatch(buildHunterMission("plan", opportunity, []), /5555/);
    assert.match(buildHunterMission("learn", opportunity, []), /Actual results have not been supplied/);
});
