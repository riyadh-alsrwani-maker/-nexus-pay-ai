"use strict";
// Social channel agents: TikTok, Instagram, YouTube.
// Dry-run only. Instagram is linked to the owner's account; TikTok and
// YouTube require the owner to link their accounts before any publishing.
// Nothing here publishes, and every draft needs owner approval of text/media.
const { checkContent } = require("./compliance");

const CHANNELS = {
  tiktok: {
    id: "tiktok", nameAr: "تيك توك", connected: false, handle: null,
    connectionStatus: "requires_owner_link",
    formats: ["short_video_9_16", "live"],
    limits: { postsPerDay: 3, captionChars: 2200, hashtags: 8 },
    bestTimesRiyadh: ["13:00", "19:00", "21:30"],
  },
  instagram: {
    id: "instagram", nameAr: "إنستغرام", connected: true, handle: "alsrwaniriyadh31",
    connectionStatus: "connected",
    formats: ["reel_9_16", "carousel_4_5", "story_9_16", "live"],
    limits: { postsPerDay: 3, captionChars: 2200, hashtags: 15 },
    bestTimesRiyadh: ["12:30", "19:30", "21:00"],
  },
  youtube: {
    id: "youtube", nameAr: "يوتيوب", connected: false, handle: null,
    connectionStatus: "requires_owner_link",
    formats: ["short_9_16", "long_16_9", "live", "community_post"],
    limits: { postsPerDay: 3, titleChars: 100, descriptionChars: 5000, hashtags: 5 },
    bestTimesRiyadh: ["14:00", "20:00"],
  },
};

const PRODUCTS = {
  miracle_content_pack: { nameAr: "حزمة قوالب محتوى وقصص Miracle", price: "149 SAR", financial: false },
  miracle_agents_dashboard: { nameAr: "لوحة متابعة وكلاء وأقسام Miracle", price: "299 SAR", financial: false },
  miracle_agents_guide: { nameAr: "دليل بناء نظام وكلاء ذكاء اصطناعي للأعمال", price: "199 SAR", financial: false },
  miracle_series_pack: { nameAr: "حزمة مسلسلات قصيرة أصلية Miracle", price: "249 SAR", financial: false },
  nexusgridai_pro: { nameAr: "NexusGridAI Pro — بوت تداول AI لـ MetaTrader 5", price: "500 USD", financial: true },
};

const RISK_DISCLOSURE = "محتوى تعليمي وتسويقي فقط، ليس نصيحة مالية. التداول ينطوي على مخاطر خسارة، ولا توجد وعود أو ضمانات ربح.";
const AD_DISCLOSURE = "#إعلان — منتج من متجرنا Miracle.";

class TrendResearchAgent {
  research(platform, topic) {
    const ch = CHANNELS[platform];
    if (!ch) return { ok: false, reason: "unknown_platform" };
    return {
      ok: true, platform, topic, mode: "dry_run",
      angles: ["خطأ شائع", "قبل/بعد", "شرح في 30 ثانية", "خلف الكواليس", "أسئلة الجمهور", "مقارنة صادقة"],
      hooks: [`أكبر خطأ في ${topic}`, `${topic} خطوة بخطوة`, `كيف نبني ${topic} فعلياً`],
      note: "اتجاهات مقترحة للبحث اليدوي في المنصة قبل التصوير؛ لا سحب آلي مخالف لشروط المنصة.",
    };
  }
}

class ScriptAgent {
  shortScript(product, platform) {
    return {
      format: platform === "youtube" ? "short_9_16" : platform === "instagram" ? "reel_9_16" : "short_video_9_16",
      durationSec: 40,
      scenes: [
        { t: "0-3s", visual: "وجه/شاشة المنتج", voice: `مشكلة يعرفها كل صاحب عمل… والحل عندنا في ${product.nameAr}` },
        { t: "3-15s", visual: "عرض المنتج فعلياً", voice: "نعرض المنتج كما هو، بلا مبالغة وبلا وعود." },
        { t: "15-32s", visual: "ثلاث فوائد على الشاشة", voice: "ثلاث فوائد عملية تلمسها من أول استخدام." },
        { t: "32-40s", visual: "السعر ورابط المتجر", voice: `السعر ${product.price}. الرابط في الوصف/البايو، واسألنا في التعليقات.` },
      ],
      captionsAr: true, captionsEn: true,
    };
  }
  longScript(product) {
    return {
      format: "long_16_9", durationMin: 8,
      chapters: [
        { t: "0:00", title: "المشكلة ولماذا بنينا المنتج" },
        { t: "1:00", title: `جولة كاملة داخل ${product.nameAr}` },
        { t: "3:30", title: "تطبيق عملي خطوة بخطوة" },
        { t: "6:00", title: "الحدود والعيوب بصراحة" },
        { t: "7:15", title: "السعر وكيف تشتري وأسئلة شائعة" },
      ],
      pinnedComment: "اكتب سؤالك وسنرد. رابط المنتج في الوصف.",
    };
  }
}

class ProductionPlanAgent {
  plan(format) {
    return {
      format,
      shooting: format.includes("9_16") ? "عمودي 1080x1920، إضاءة أمامية، خلفية نظيفة بهوية Miracle" : "أفقي 1920x1080، لقطة شاشة + وجه",
      editing: "قص سريع، ترجمة عربية كبيرة، إبراز الكلمات المفتاحية، غلاف واضح بثلاث كلمات",
      music: "موسيقى مرخصة فقط من مكتبة المنصة أو ترخيص موثق؛ لا مقاطع محمية",
      rights: "كل اللقطات أصلية أو مرخصة؛ لا قص من أفلام/مسلسلات محمية",
      thumbnail: "وجه/منتج + ثلاث كلمات كبيرة + تباين عالٍ",
    };
  }
}

class MetadataAgent {
  metadata(product, platform) {
    const baseTags = ["#Miracle", "#ذكاء_اصطناعي", "#أتمتة", "#ريادة_أعمال"];
    const tags = product.financial ? [...baseTags, "#تداول", "#MetaTrader5"] : [...baseTags, "#صناعة_المحتوى"];
    const limit = CHANNELS[platform].limits.hashtags;
    const disclosure = product.financial ? `\n${RISK_DISCLOSURE}` : "";
    return {
      title: `${product.nameAr} — عرض عملي بلا مبالغة`.slice(0, CHANNELS[platform].limits.titleChars || 100),
      description: `${product.nameAr} بسعر ${product.price}. عرض عملي لما يقدمه المنتج وحدوده بصراحة.\n${AD_DISCLOSURE}${disclosure}`,
      hashtags: tags.slice(0, limit),
      adDisclosure: AD_DISCLOSURE,
      riskDisclosure: product.financial ? RISK_DISCLOSURE : null,
    };
  }
}

class CommunityAgent {
  replyDraft(question, product) {
    const q = String(question || "");
    if (/ربح|مضمون|guarantee|profit/i.test(q)) {
      return { draft: "لا نعد بأي ربح. المنتج أداة، والنتائج تختلف والمخاطر قائمة. نشرح الحدود بصراحة قبل الشراء.", escalate: false, requiresOwnerApproval: true, sent: false };
    }
    if (/سعر|كم|price/i.test(q)) {
      return { draft: `سعر ${product.nameAr} هو ${product.price}. التفاصيل ورابط الشراء في الوصف/البايو.`, escalate: false, requiresOwnerApproval: true, sent: false };
    }
    if (/استرداد|refund|مشكلة|عطل/i.test(q)) {
      return { draft: "نأسف للإزعاج، سنراجع طلبك ونرد عليك هنا.", escalate: true, requiresOwnerApproval: true, sent: false };
    }
    return { draft: "شكراً لسؤالك، سنرد عليك بالتفاصيل قريباً.", escalate: false, requiresOwnerApproval: true, sent: false };
  }
}

class PerformanceAgent {
  analyze(platform, posts = []) {
    const totals = posts.reduce((a, p) => ({
      views: a.views + (p.views || 0), likes: a.likes + (p.likes || 0),
      comments: a.comments + (p.comments || 0), shares: a.shares + (p.shares || 0),
      clicks: a.clicks + (p.clicks || 0), orders: a.orders + (p.orders || 0),
    }), { views: 0, likes: 0, comments: 0, shares: 0, clicks: 0, orders: 0 });
    const engagement = totals.likes + totals.comments + totals.shares;
    return {
      platform, ...totals,
      engagementRate: totals.views ? engagement / totals.views : 0,
      ctr: totals.views ? totals.clicks / totals.views : 0,
      conversionRate: totals.clicks ? totals.orders / totals.clicks : 0,
      recommendation: totals.views && engagement / totals.views < 0.02
        ? "حسّن أول 3 ثوانٍ والغلاف قبل زيادة النشر"
        : "كرر الزوايا الأعلى تفاعلاً بحدود المنصة",
      requiresOwnerApprovalForChanges: true,
    };
  }
}

class RepurposeAgent {
  // One master idea -> native draft per platform (never identical spam copies).
  repurpose(productKey) {
    return Object.keys(CHANNELS).map((platform) => createChannelDraft(productKey, platform));
  }
}

function createChannelDraft(productKey, platform, kind = "short") {
  const product = PRODUCTS[productKey];
  const channel = CHANNELS[platform];
  if (!product) return { ok: false, reason: "unknown_product" };
  if (!channel) return { ok: false, reason: "unknown_platform" };
  const script = new ScriptAgent();
  const meta = new MetadataAgent().metadata(product, platform);
  const isLong = kind === "long" && platform === "youtube";
  const draft = {
    ok: true, product: productKey, platform, kind: isLong ? "long" : "short",
    status: "draft_dry_run", publishingEnabled: false,
    account: { handle: channel.handle, connected: channel.connected, connectionStatus: channel.connectionStatus },
    script: isLong ? script.longScript(product) : script.shortScript(product, platform),
    production: new ProductionPlanAgent().plan(isLong ? "long_16_9" : channel.formats[0]),
    ...meta,
    sourceType: "original",
    financialContent: product.financial,
    requiresOwnerApproval: true,
    publishGate: channel.connected
      ? "owner_approval_of_text_and_media"
      : "link_owner_account_then_owner_approval",
  };
  draft.compliance = checkContent({
    title: draft.title, body: draft.description, sourceType: "original",
    financialContent: product.financial, riskDisclosure: draft.riskDisclosure,
  });
  if (!draft.compliance.ok) draft.status = "rejected_compliance";
  return draft;
}

// Weekly dry-run schedule (Riyadh time). Nothing publishes automatically.
function weeklySchedule(startDate = "2027-01-04") {
  const plan = [
    { dayOffset: 0, platform: "instagram", product: "miracle_content_pack", kind: "short", time: "19:30" },
    { dayOffset: 0, platform: "tiktok", product: "miracle_content_pack", kind: "short", time: "21:30" },
    { dayOffset: 1, platform: "youtube", product: "nexusgridai_pro", kind: "short", time: "20:00" },
    { dayOffset: 2, platform: "instagram", product: "nexusgridai_pro", kind: "short", time: "19:30" },
    { dayOffset: 2, platform: "tiktok", product: "miracle_agents_guide", kind: "short", time: "21:30" },
    { dayOffset: 3, platform: "youtube", product: "miracle_agents_dashboard", kind: "long", time: "20:00" },
    { dayOffset: 4, platform: "instagram", product: "miracle_series_pack", kind: "short", time: "19:30" },
    { dayOffset: 4, platform: "tiktok", product: "nexusgridai_pro", kind: "short", time: "21:30" },
    { dayOffset: 5, platform: "youtube", product: "miracle_content_pack", kind: "short", time: "14:00" },
    { dayOffset: 6, platform: "instagram", product: "miracle_agents_guide", kind: "short", time: "12:30" },
  ];
  const start = new Date(`${startDate}T00:00:00+03:00`);
  const perDay = {};
  return plan.map((item) => {
    const date = new Date(start.getTime() + item.dayOffset * 86400000);
    const day = date.toISOString().slice(0, 10);
    const key = `${item.platform}:${day}`;
    perDay[key] = (perDay[key] || 0) + 1;
    const withinLimit = perDay[key] <= CHANNELS[item.platform].limits.postsPerDay;
    return {
      ...item, date: day, timezone: "Asia/Riyadh", status: "scheduled_dry_run",
      withinPlatformLimit: withinLimit,
      publishGate: CHANNELS[item.platform].connected
        ? "owner_approval_of_text_and_media"
        : "link_owner_account_then_owner_approval",
      draft: createChannelDraft(item.product, item.platform, item.kind),
    };
  });
}

function createSocialChannels() {
  return {
    mode: "dry_run", publishingEnabled: false,
    channels: () => Object.values(CHANNELS).map((c) => ({
      id: c.id, nameAr: c.nameAr, connected: c.connected, handle: c.handle,
      connectionStatus: c.connectionStatus, formats: c.formats, limits: c.limits,
    })),
    products: () => ({ ...PRODUCTS }),
    trend: (platform, topic) => new TrendResearchAgent().research(platform, topic),
    draft: createChannelDraft,
    repurpose: (productKey) => new RepurposeAgent().repurpose(productKey),
    weeklySchedule,
    replyDraft: (question, productKey) => new CommunityAgent().replyDraft(question, PRODUCTS[productKey] || PRODUCTS.miracle_content_pack),
    analyze: (platform, posts) => new PerformanceAgent().analyze(platform, posts),
  };
}

module.exports = {
  CHANNELS, PRODUCTS, RISK_DISCLOSURE, AD_DISCLOSURE,
  TrendResearchAgent, ScriptAgent, ProductionPlanAgent, MetadataAgent,
  CommunityAgent, PerformanceAgent, RepurposeAgent,
  createChannelDraft, weeklySchedule, createSocialChannels,
};
