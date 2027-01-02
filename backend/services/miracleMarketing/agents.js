"use strict";
// Miracle Marketing agents: legitimate content automation for the owner's
// official accounts only. No spam, no fake-account farms, no platform-limit
// evasion, no mass misleading posting. Publishing is dry-run by default.
const { checkContent } = require("./compliance");

const PLATFORM_LIMITS = { // conservative defaults, within official API limits
  youtube: { postsPerDay: 3 }, tiktok: { postsPerDay: 3 },
  instagram: { postsPerDay: 3 }, x: { postsPerDay: 10 },
  facebook: { postsPerDay: 3 }, email: { postsPerDay: 1 },
};

class StrategyAgent {
  ideas(topic, count = 5) {
    const angles = ["شرح مبسط", "خطأ شائع", "قبل/بعد", "دراسة حالة", "أسئلة الجمهور", "خلف الكواليس", "مقارنة صادقة"];
    return Array.from({ length: count }, (_, i) => ({ topic, angle: angles[i % angles.length], hook: `${topic}: ${angles[i % angles.length]}` }));
  }
}
class CopyAgent {
  draft(idea, { financialContent = true } = {}) {
    return {
      title: idea.hook,
      body: `${idea.hook}\nمحتوى تعليمي من مشروع Miracle يشرح الفكرة خطوة بخطوة بأمثلة عملية.`,
      caption: `${idea.hook} #Miracle #NEXUSPAYAI #تداول #تعليم`,
      financialContent,
      riskDisclosure: financialContent ? "محتوى تعليمي فقط، ليس نصيحة مالية، والتداول ينطوي على مخاطر خسارة." : null,
      sourceType: "original",
    };
  }
}
class DesignAgent {
  template(draft) {
    return { format: "short_video_9_16", durationSec: 45, scenes: [
      { t: "0-3s", text: draft.title }, { t: "3-35s", text: "شرح بصري بخطوات" },
      { t: "35-45s", text: "خلاصة ودعوة لمتابعة المشروع" }], brand: "Miracle" };
  }
}
// Stories, films and series: original writing and licensed-media clipping only.
class StoryAgent {
  outline(premise, episodes = 5) {
    return Array.from({ length: episodes }, (_, i) => ({
      episode: i + 1, title: `${premise} — الحلقة ${i + 1}`,
      logline: `تطور جديد في ${premise} ينتهي بسؤال مفتوح للحلقة التالية.`,
      scenes: ["افتتاحية", "تصاعد", "ذروة", "خاتمة مشوقة"],
    }));
  }
  storyboard(episode) {
    return episode.scenes.map((scene, i) => ({ shot: i + 1, scene, visual: `لوحة مشهد: ${scene}`, dialogue: "" }));
  }
  metadata(episode) {
    return { title: episode.title, description: episode.logline, hashtags: ["#Miracle", "#قصة", "#مسلسل_قصير"] };
  }
}
class ClipAgent {
  // Only media the owner owns or has licensed. Protected films/series are rejected.
  planClips(media, segments = []) {
    const gate = checkContent({ sourceType: media.sourceType, rightsLicense: media.rightsLicense });
    if (!gate.ok) return { ok: false, violations: gate.violations, clips: [] };
    return { ok: true, clips: segments.map((s) => ({ start: s.start, end: s.end, title: s.title || "مقطع", sourceType: media.sourceType, rightsLicense: media.rightsLicense })) };
  }
}
class SchedulerAgent {
  constructor(limits = PLATFORM_LIMITS) { this.limits = limits; this.counts = {}; }
  canSchedule(platform, day) {
    const limit = (this.limits[platform] || { postsPerDay: 1 }).postsPerDay;
    return (this.counts[`${platform}:${day}`] || 0) < limit;
  }
  schedule(platform, day) {
    if (!this.canSchedule(platform, day)) return { ok: false, reason: "rate_limit" };
    const key = `${platform}:${day}`; this.counts[key] = (this.counts[key] || 0) + 1;
    return { ok: true, platform, day, slot: this.counts[key] };
  }
}
class AnalyticsAgent {
  summarize(posts = []) {
    const totals = posts.reduce((a, p) => ({ views: a.views + (p.views || 0), clicks: a.clicks + (p.clicks || 0), conversions: a.conversions + (p.conversions || 0) }), { views: 0, clicks: 0, conversions: 0 });
    return { ...totals, ctr: totals.views ? totals.clicks / totals.views : 0, conversionRate: totals.clicks ? totals.conversions / totals.clicks : 0 };
  }
}
class ImprovementAgent {
  propose(metrics) {
    const proposals = [];
    if (metrics.ctr < 0.01) proposals.push({ change: "تحسين العناوين والثواني الثلاث الأولى", requiresOwnerApproval: true, approved: false });
    if (metrics.conversionRate < 0.02) proposals.push({ change: "تحسين صفحة المنتج والدعوة لاتخاذ إجراء", requiresOwnerApproval: true, approved: false });
    return proposals;
  }
}
class EmailCampaignAgent {
  // Opt-in subscribers only; never purchased or scraped lists.
  prepare(subscribers = [], draft) {
    const optedIn = subscribers.filter((s) => s.optedIn === true);
    return { recipients: optedIn.length, draft, requiresOwnerApproval: true, sent: false };
  }
}
module.exports = { PLATFORM_LIMITS, StrategyAgent, CopyAgent, DesignAgent, StoryAgent, ClipAgent, SchedulerAgent, AnalyticsAgent, ImprovementAgent, EmailCampaignAgent };
