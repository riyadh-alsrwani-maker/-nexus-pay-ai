"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { playbookContext, catalog } = require("../services/agentPlaybooks");
const { agentById } = require("../agents/registry");

test("marketing playbooks load, target real agents and stay within the prompt budget", () => {
    const books = catalog();
    assert.equal(books.length, 38);
    for (const book of books) {
        assert.match(book.title, /Apache-2\.0|MIT|original MIRACLE/);
        for (const agent of book.agents) assert.ok(agentById.has(agent), agent);
    }
    for (const id of ["CAMPAIGN_PLANNER", "CONTENT_CREATOR", "BRAND_GUARDIAN", "COMPETITIVE_ANALYST", "EMAIL_MARKETER", "SEO_SPECIALIST", "PERFORMANCE_ANALYST", "MARKETING", "LEAD_RESEARCHER", "SALES_LEAD", "ACCOUNT_RESEARCHER", "OUTREACH_WRITER", "CALL_COACH", "DEAL_ANALYST"]) {
        const context = playbookContext(id);
        assert.ok(context.length > 200 && context.length <= 7000, id);
    }
    assert.match(playbookContext("EMAIL_MARKETER"), /opted in/);
    assert.equal(playbookContext("GLOBAL_RESEARCH"), "");
    assert.match(playbookContext("OUTREACH_WRITER"), /Harvey: email frameworks/);
    assert.match(playbookContext("CALL_COACH"), /Harvey: objection handling/);
});
