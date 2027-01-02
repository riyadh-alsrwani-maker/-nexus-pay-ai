"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { StrategyVideoAgent } = require("../services/miracleMarketing/strategyVideos");

test("strategy video scripts cover 12 languages with risk warning", () => {
  const agent = new StrategyVideoAgent();
  for (const code of ["ar","en","es","zh","fr","de","pt","hi","ja","ko","tr","id"]) {
    const s = agent.script(code);
    assert.equal(s.ok, true, code);
    assert.ok(s.riskWarning.length > 5, code);
    assert.equal(s.scenes.length, 4);
    assert.ok(!/guaranteed profit|ربح مضمون/i.test(s.caption), code);
  }
  assert.equal(agent.script("xx").ok, false);
});

test("publishing drafts: instagram gated, others draft until linked", () => {
  const drafts = new StrategyVideoAgent().drafts();
  assert.deepEqual(drafts.map((d) => d.channel), ["instagram", "tiktok", "youtube", "x"]);
  assert.equal(drafts[0].status, "ready_for_owner_platform_approval");
  for (const d of drafts.slice(1)) assert.equal(d.status, "draft_until_account_linked");
  for (const d of drafts) assert.equal(d.publishingEnabled, false);
});
