"use strict";
const agents = require("./agents");
const channels = require("./channels");
const { checkContent } = require("./compliance");

function createMiracleMarketing(config = {}) {
  const ownerApprovalRequired = config.ownerApprovalRequired !== false;
  const strategy = new agents.StrategyAgent();
  const copy = new agents.CopyAgent();
  const design = new agents.DesignAgent();
  const story = new agents.StoryAgent();
  const clip = new agents.ClipAgent();
  const scheduler = new agents.SchedulerAgent(config.limits);
  const analytics = new agents.AnalyticsAgent();
  const improvement = new agents.ImprovementAgent();
  const email = new agents.EmailCampaignAgent();
  const drafts = new Map(); const auditLog = []; let seq = 0;
  const log = (event, detail) => auditLog.push({ at: new Date().toISOString(), event, detail });

  function addDraft(draft) {
    const gate = checkContent(draft);
    const id = `draft-${++seq}`;
    const record = { id, ...draft, compliance: gate, status: gate.ok ? "pending_approval" : "rejected_compliance" };
    drafts.set(id, record); log("draft_created", { id, ok: gate.ok });
    return record;
  }
  return {
    mode: "dry_run", publishingEnabled: false, ownerApprovalRequired,
    generateCampaign(topic, count = 5) {
      return strategy.ideas(topic, count).map((idea) => addDraft({ ...copy.draft(idea), design: design.template(copy.draft(idea)) }));
    },
    createSeries(premise, episodes = 5) {
      return story.outline(premise, episodes).map((ep) => addDraft({
        ...story.metadata(ep), body: ep.logline, sourceType: "original",
        storyboard: story.storyboard(ep), financialContent: false,
      }));
    },
    planClips: (media, segments) => clip.planClips(media, segments),
    approve(id) {
      const d = drafts.get(id); if (!d || d.status !== "pending_approval") return { ok: false };
      d.status = "approved"; log("approved", { id }); return { ok: true, id };
    },
    schedule(id, platform, day) {
      const d = drafts.get(id);
      if (!d || (ownerApprovalRequired && d.status !== "approved")) return { ok: false, reason: "owner_approval_required" };
      if (!d.compliance.ok) return { ok: false, reason: "compliance" };
      const slot = scheduler.schedule(platform, day);
      if (slot.ok) { d.status = "scheduled_dry_run"; log("scheduled_dry_run", { id, platform, day }); }
      return slot;
    },
    social: channels.createSocialChannels(),
    prepareEmail: (subscribers, draft) => email.prepare(subscribers, draft),
    analyze: (posts) => analytics.summarize(posts),
    proposeImprovements: (metrics) => improvement.propose(metrics),
    status: () => ({ mode: "dry_run", publishingEnabled: false, drafts: drafts.size, auditLog: auditLog.length }),
    auditLog: () => [...auditLog],
  };
}
module.exports = { createMiracleMarketing, ...agents, ...channels, checkContent };
