"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createMiracleMarketing, createSocialChannels, CHANNELS } = require("../services/miracleMarketing");

test("channels: instagram connected, tiktok/youtube require owner link", () => {
  const s = createSocialChannels();
  const byId = Object.fromEntries(s.channels().map((c) => [c.id, c]));
  assert.equal(byId.instagram.connected, true);
  assert.equal(byId.instagram.handle, "alsrwaniriyadh31");
  assert.equal(byId.tiktok.connected, false);
  assert.equal(byId.tiktok.connectionStatus, "requires_owner_link");
  assert.equal(byId.youtube.connected, false);
  assert.equal(s.publishingEnabled, false);
});

test("drafts per platform carry script, production, metadata, disclosures", () => {
  const s = createSocialChannels();
  for (const platform of ["tiktok", "instagram", "youtube"]) {
    const d = s.draft("nexusgridai_pro", platform);
    assert.equal(d.ok, true, platform);
    assert.equal(d.status, "draft_dry_run");
    assert.ok(d.script.scenes.length >= 4);
    assert.match(d.production.music, /مرخصة/);
    assert.ok(d.hashtags.length <= CHANNELS[platform].limits.hashtags);
    assert.match(d.description, /#إعلان/);
    assert.match(d.riskDisclosure, /مخاطر خسارة/);
    assert.equal(d.compliance.ok, true);
    assert.equal(d.requiresOwnerApproval, true);
  }
  const long = s.draft("miracle_agents_dashboard", "youtube", "long");
  assert.equal(long.kind, "long");
  assert.ok(long.script.chapters.length >= 5);
  assert.equal(s.draft("nope", "tiktok").ok, false);
  assert.equal(s.draft("miracle_content_pack", "nope").ok, false);
});

test("repurpose makes native drafts for all three platforms", () => {
  const drafts = createSocialChannels().repurpose("miracle_content_pack");
  assert.deepEqual(drafts.map((d) => d.platform), ["tiktok", "instagram", "youtube"]);
  assert.equal(new Set(drafts.map((d) => d.script.format)).size, 3);
});

test("weekly schedule is dry-run, within limits, gated by link/approval", () => {
  const week = createSocialChannels().weeklySchedule("2027-01-04");
  assert.equal(week.length, 10);
  for (const item of week) {
    assert.equal(item.status, "scheduled_dry_run");
    assert.equal(item.withinPlatformLimit, true);
    assert.equal(item.timezone, "Asia/Riyadh");
    if (item.platform === "instagram") assert.equal(item.publishGate, "owner_approval_of_text_and_media");
    else assert.equal(item.publishGate, "link_owner_account_then_owner_approval");
    assert.equal(item.draft.compliance.ok, true);
  }
});

test("community replies never promise profit and never send", () => {
  const s = createSocialChannels();
  const profit = s.replyDraft("هل الربح مضمون؟", "nexusgridai_pro");
  assert.match(profit.draft, /لا نعد بأي ربح/);
  assert.equal(profit.sent, false);
  const price = s.replyDraft("كم السعر؟", "nexusgridai_pro");
  assert.match(price.draft, /500 USD/);
  assert.equal(s.replyDraft("عندي مشكلة استرداد", "miracle_content_pack").escalate, true);
});

test("performance analysis computes rates and gates changes", () => {
  const m = createSocialChannels().analyze("tiktok", [{ views: 10000, likes: 100, comments: 20, shares: 10, clicks: 50, orders: 2 }]);
  assert.ok(Math.abs(m.engagementRate - 0.013) < 1e-9);
  assert.ok(Math.abs(m.ctr - 0.005) < 1e-9);
  assert.equal(m.requiresOwnerApprovalForChanges, true);
});

test("marketing system exposes social channels dry-run", () => {
  const m = createMiracleMarketing();
  assert.equal(m.social.channels().length, 3);
  assert.equal(m.social.publishingEnabled, false);
  assert.equal(m.status().publishingEnabled, false);
});
