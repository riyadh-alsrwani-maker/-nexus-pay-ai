"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createMiracleMarketing, checkContent } = require("../services/miracleMarketing");

test("campaign drafts are dry-run and need owner approval before scheduling", () => {
  const m = createMiracleMarketing();
  const drafts = m.generateCampaign("عقل التداول", 3);
  assert.equal(m.status().publishingEnabled, false);
  assert.equal(drafts.length, 3);
  assert.equal(m.schedule(drafts[0].id, "youtube", "2027-01-03").ok, false);
  assert.equal(m.approve(drafts[0].id).ok, true);
  assert.equal(m.schedule(drafts[0].id, "youtube", "2027-01-03").ok, true);
});

test("rate limits are enforced per platform per day", () => {
  const m = createMiracleMarketing({ limits: { youtube: { postsPerDay: 1 } } });
  const [a, b] = m.generateCampaign("Miracle", 2);
  m.approve(a.id); m.approve(b.id);
  assert.equal(m.schedule(a.id, "youtube", "2027-01-03").ok, true);
  assert.equal(m.schedule(b.id, "youtube", "2027-01-03").ok, false);
});

test("compliance rejects profit promises and unlicensed film clips", () => {
  assert.equal(checkContent({ title: "ربح مضمون", financialContent: true, riskDisclosure: "x" }).ok, false);
  const m = createMiracleMarketing();
  assert.equal(m.planClips({ sourceType: "film_or_series" }, [{ start: 0, end: 30 }]).ok, false);
  assert.equal(m.planClips({ sourceType: "film_or_series", rightsLicense: "owned_or_licensed" }, [{ start: 0, end: 30 }]).ok, true);
});

test("series episodes get storyboard and metadata; email is opt-in only", () => {
  const m = createMiracleMarketing();
  const episodes = m.createSeries("رحلة متداول", 4);
  assert.equal(episodes.length, 4);
  assert.ok(episodes[0].storyboard.length >= 4);
  const email = m.prepareEmail([{ optedIn: true }, { optedIn: false }, {}], { title: "نشرة" });
  assert.equal(email.recipients, 1);
  assert.equal(email.sent, false);
});

test("analytics and improvement proposals require owner approval", () => {
  const m = createMiracleMarketing();
  const metrics = m.analyze([{ views: 1000, clicks: 5, conversions: 0 }]);
  assert.ok(metrics.ctr < 0.01);
  for (const p of m.proposeImprovements(metrics)) assert.equal(p.requiresOwnerApproval, true);
});
