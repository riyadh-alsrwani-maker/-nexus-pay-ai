"use strict";
// Miracle Global Marketing Project: management, worldwide marketing, IT,
// accounting and support departments, specialized agents per skill,
// 100% automation for routine work. Dry-run only: no real publishing,
// ads, payments, contracts or deletion; those escalate to the owner.
// No income promises anywhere in generated drafts.

const REGIONS = {
  gulf: { nameAr: "الخليج", countries: ["SA", "AE", "KW", "QA", "BH", "OM"],
    languages: ["ar", "en"], currencies: ["SAR", "AED", "KWD", "QAR", "BHD", "OMR"],
    privacy: "PDPL + موافقة تسويقية صريحة", channels: ["salla", "zid", "snapchat", "tiktok", "instagram", "google"],
    phase: 1, launch: "إطلاق أول: متاجر سلة وزد، محتوى عربي، دفع محلي" },
  europe: { nameAr: "أوروبا", countries: ["GB", "DE", "FR", "NL", "ES", "IT"],
    languages: ["en", "de", "fr", "nl", "es", "it"], currencies: ["GBP", "EUR"],
    privacy: "GDPR + ePrivacy، موافقة مزدوجة للبريد", channels: ["shopify", "google", "meta", "tiktok", "pinterest"],
    phase: 2, launch: "Shopify متعدد اللغات، VAT/OSS، إرجاع 14 يوماً" },
  americas: { nameAr: "أمريكا", countries: ["US", "CA", "MX", "BR"],
    languages: ["en", "es", "pt"], currencies: ["USD", "CAD", "MXN", "BRL"],
    privacy: "CCPA/CPRA + CAN-SPAM + LGPD", channels: ["shopify", "google", "meta", "tiktok", "youtube"],
    phase: 3, launch: "ضرائب مبيعات حسب الولاية، شحن وإرجاع محلي" },
  asia: { nameAr: "آسيا", countries: ["JP", "KR", "SG", "MY", "ID", "IN"],
    languages: ["en", "ja", "ko", "ms", "id", "hi"], currencies: ["JPY", "KRW", "SGD", "MYR", "IDR", "INR"],
    privacy: "PDPA/APPI/PIPA حسب الدولة", channels: ["shopify", "google", "tiktok", "line", "kakao"],
    phase: 4, launch: "توطين كامل ومراجعة ناطق أصلي ووسائل دفع محلية" },
  oceania: { nameAr: "أوقيانوسيا", countries: ["AU", "NZ"],
    languages: ["en"], currencies: ["AUD", "NZD"],
    privacy: "Privacy Act AU/NZ + Spam Act", channels: ["shopify", "google", "meta"],
    phase: 5, launch: "GST وشحن بعيد المدى بمهل واضحة" },
};

// Specialized agent roster: department -> agents with skills.
const AGENT_ROSTER = {
  management: ["GoalAgent", "ProjectManagerAgent", "TaskSchedulerAgent", "ApprovalAgent", "DailyReportAgent"],
  marketing: ["MarketResearchAgent", "AudienceAgent", "ChannelPlannerAgent", "ContentAgent", "StoryVideoAgent",
    "AdsDraftAgent", "SeoAgent", "EmailAgent", "PartnershipAgent", "LocalizationAgent", "AnalyticsAgent", "ImprovementAgent"],
  it: ["ArchitectureAgent", "AutomationAgent", "MonitoringAgent", "SecurityAgent", "BackupAgent",
    "IncidentAgent", "QualityAgent", "IntegrationAgent"],
  accounting: ["BudgetAgent", "InvoiceAgent", "InternationalTaxAgent", "ReconciliationAgent", "ProfitLossAgent", "AlertAgent"],
  support: ["CustomsAgent", "ShippingAgent", "SupplierAgent", "ComplianceAgent", "CustomerSupportAgent"],
};

const BLOCKED_CLAIMS = [/ربح مضمون/, /دخل مضمون/, /guaranteed (profit|income)/i, /100%\s*(ربح|profit)/i, /ثراء سريع/, /get rich quick/i];
const ESCALATE = ["real_money", "real_publishing", "real_ads", "contracts", "deletion", "sensitive_compliance", "permission_change"];

let seq = 0;
const id = (p) => `${p}-${++seq}`;

class AuditLog {
  constructor() { this.events = []; }
  log(agent, action, detail) { this.events.push({ at: new Date().toISOString(), agent, action, detail }); }
}

class ManagementDepartment {
  constructor(audit) { this.audit = audit; this.goals = []; this.projects = []; this.tasks = []; this.approvals = []; }
  addGoal(title, region) { const g = { id: id("GOAL"), title, region: region || "global", status: "active" };
    this.goals.push(g); this.audit.log("GoalAgent", "goal_added", g.id); return g; }
  addProject(title, region, budget) { const p = { id: id("PRJ"), title, region, budget: budget || 0, status: "planning" };
    this.projects.push(p); this.audit.log("ProjectManagerAgent", "project_added", p.id); return p; }
  addTask(title, department, assigneeAgent) {
    const roster = AGENT_ROSTER[department] || [];
    const t = { id: id("TSK"), title, department, assignee: assigneeAgent || roster[0] || "unassigned", status: "queued" };
    this.tasks.push(t); this.audit.log("TaskSchedulerAgent", "task_queued", t.id); return t; }
  requestApproval(kind, detail) {
    const needsOwner = ESCALATE.includes(kind);
    const a = { id: id("APR"), kind, detail, status: needsOwner ? "pending_owner" : "auto_approved_routine" };
    this.approvals.push(a); this.audit.log("ApprovalAgent", a.status, a.id); return a; }
  dailyReport(extra) { return { date: new Date().toISOString().slice(0, 10),
    goals: this.goals.length, projects: this.projects.length,
    tasksQueued: this.tasks.filter(t => t.status === "queued").length,
    pendingOwnerApprovals: this.approvals.filter(a => a.status === "pending_owner").length,
    ...(extra || {}) }; }
}

class MarketingDepartment {
  constructor(audit) { this.audit = audit; this.campaigns = []; }
  region(region) { return REGIONS[region] || null; }
  marketResearch(region) { const r = this.region(region); if (!r) return { ok: false, reason: "unknown_region" };
    this.audit.log("MarketResearchAgent", "research", region);
    return { ok: true, region, countries: r.countries, languages: r.languages, currencies: r.currencies,
      channels: r.channels, privacy: r.privacy, note: "فرضيات طلب تحتاج بيانات سوق حقيقية قبل الإنفاق" }; }
  audience(region, product) { const r = this.region(region); if (!r) return { ok: false, reason: "unknown_region" };
    return { ok: true, segments: r.countries.map(c => ({ country: c, product, language: r.languages[0],
      consent: "opt_in_only", lookalikeFromRealCustomersOnly: true })) }; }
  checkClaims(text) { const hit = BLOCKED_CLAIMS.find(rx => rx.test(String(text || "")));
    return hit ? { ok: false, reason: "misleading_income_claim_blocked" } : { ok: true }; }
  campaignDraft({ region, product, headline, channel, budget } = {}) {
    const r = this.region(region); if (!r) return { ok: false, reason: "unknown_region" };
    const claims = this.checkClaims(headline); if (!claims.ok) return claims;
    if (channel && !r.channels.includes(channel)) return { ok: false, reason: "channel_not_planned_for_region", channels: r.channels };
    const c = { id: id("CMP"), region, product, headline, channel: channel || r.channels[0],
      budget: budget || 0, currency: r.currencies[0], languages: r.languages, status: "draft",
      publish: "requires_owner_approval_and_connected_account" };
    this.campaigns.push(c); this.audit.log("AdsDraftAgent", "campaign_draft", c.id); return { ok: true, campaign: c }; }
  contentPlan(region, product) { const r = this.region(region); if (!r) return { ok: false, reason: "unknown_region" };
    return { ok: true, items: r.languages.map(lang => ({ lang, formats: ["short_video", "story_episode", "product_page", "seo_article"],
      product, rights: "original_or_licensed_only", nativeReview: lang !== "ar" })) }; }
  seoPlan(region, keywords) { const r = this.region(region); if (!r) return { ok: false, reason: "unknown_region" };
    return { ok: true, hreflang: r.languages, keywords: keywords || [], technical: ["sitemap", "schema", "core_web_vitals", "local_currency_pricing"] }; }
  emailDraft({ subscribers, subject } = {}) {
    const optedIn = (subscribers || []).filter(s => s && s.optedIn);
    const claims = this.checkClaims(subject); if (!claims.ok) return claims;
    return { ok: true, recipients: optedIn.length, excludedNotOptedIn: (subscribers || []).length - optedIn.length,
      status: "draft", unsubscribeLinkRequired: true }; }
  partnershipDraft({ partner, commissionRate } = {}) {
    return { ok: true, partner, commissionRate: commissionRate || 0, disclosureRequired: true,
      disclosureAr: "رابط/عمولة مدفوعة معلنة", contract: "requires_owner_approval" }; }
  measure(campaignId, metrics) { const m = metrics || {};
    const spend = m.spend || 0, orders = m.orders || 0, revenue = m.revenue || 0;
    const verdict = spend > 0 && orders === 0 ? "stop_spend_no_orders"
      : orders < 30 ? "insufficient_data_do_not_scale" : "eligible_for_owner_reviewed_scale";
    this.audit.log("AnalyticsAgent", "measure", campaignId);
    return { ok: true, campaignId, roas: spend ? +(revenue / spend).toFixed(2) : null, orders, verdict }; }
  improvementProposal(metrics) { const m = this.measure("proposal", metrics);
    return { ok: true, proposal: m.verdict, appliesAutomatically: false, requiresOwnerApproval: true }; }
  launchPlans() { return Object.entries(REGIONS).sort((a, b) => a[1].phase - b[1].phase)
    .map(([key, r]) => ({ region: key, nameAr: r.nameAr, phase: r.phase, countries: r.countries,
      languages: r.languages, currencies: r.currencies, privacy: r.privacy, plan: r.launch })); }
}

class ItDepartment {
  constructor(audit) { this.audit = audit; this.incidents = []; this.backups = []; }
  health(checks) { const c = checks || {};
    const down = Object.entries(c).filter(([, v]) => v !== "up").map(([k]) => k);
    return { ok: down.length === 0, down, alert: down.length ? "notify_owner_and_open_incident" : null }; }
  backupPlan() { const b = { id: id("BKP"), schedule: "daily", retentionDays: 30, encrypted: true, restoreTest: "monthly" };
    this.backups.push(b); this.audit.log("BackupAgent", "backup_planned", b.id); return b; }
  securityChecklist() { return ["least_privilege_api_keys_in_secure_storage", "mfa_owner", "audit_log",
    "dependency_updates", "no_secrets_in_git", "rate_limits", "input_validation"]; }
  openIncident(title, severity) { const i = { id: id("INC"), title, severity: severity || "medium", status: "open",
      escalateToOwner: severity === "critical" };
    this.incidents.push(i); this.audit.log("IncidentAgent", "incident_opened", i.id); return i; }
  qualityGate(testResults) { const t = testResults || {};
    return { ok: (t.failed || 0) === 0 && (t.passed || 0) > 0, passed: t.passed || 0, failed: t.failed || 0,
      deploy: "owner_approval_for_production" }; }
  integrationDraft(name) { return { ok: true, name, status: "draft", credentials: "secure_storage_only_never_chat_or_git",
    scopes: "least_privilege", dryRunFirst: true }; }
  architecture() { return { layers: ["head_brain", "management", "departments", "executive_arms", "platform_adapters_dry_run"],
    automation: "routine_100_percent_agents", escalation: ESCALATE }; }
}

const TAX_RATES = { SA: 0.15, AE: 0.05, GB: 0.20, DE: 0.19, FR: 0.20, NL: 0.21, ES: 0.21, IT: 0.22, AU: 0.10, NZ: 0.15, JP: 0.10, SG: 0.09 };
class AccountingDepartment {
  constructor(audit) { this.audit = audit; this.entries = []; this.budgets = []; }
  campaignBudget(region, amount, currency) { const b = { id: id("BUD"), region, amount, currency, spent: 0,
      alertAtPercent: 80, realSpend: "requires_owner_approval" };
    this.budgets.push(b); this.audit.log("BudgetAgent", "budget_set", b.id); return b; }
  spendAgainstBudget(budgetId, amount) { const b = this.budgets.find(x => x.id === budgetId);
    if (!b) return { ok: false, reason: "unknown_budget" };
    b.spent += amount; const pct = b.amount ? Math.round(b.spent / b.amount * 100) : 100;
    return { ok: true, spentPercent: pct, alert: pct >= b.alertAtPercent ? "budget_alert_notify_owner" : null }; }
  invoice({ customer, country, items } = {}) { const rate = TAX_RATES[country] ?? 0;
    const subtotal = (items || []).reduce((s, i) => s + (i.qty || 1) * (i.unitPrice || 0), 0);
    const tax = +(subtotal * rate).toFixed(2);
    return { ok: true, invoice: { customer, country, subtotal, taxRate: rate, tax, total: +(subtotal + tax).toFixed(2),
      note: rate === 0 ? "تحقق من ضريبة هذه الدولة/الولاية قبل الإصدار" : undefined } }; }
  record(kind, amount, currency) { const e = { id: id("ACC"), kind, amount, currency: currency || "SAR" };
    this.entries.push(e); return e; }
  reconcile(platformRows, bankRows) { const bank = new Map((bankRows || []).map(r => [r.reference, r.amount]));
    const unmatched = (platformRows || []).filter(r => bank.get(r.reference) !== r.amount);
    return { matched: (platformRows || []).length - unmatched.length, unmatched }; }
  profitLoss() { const revenue = this.entries.filter(e => e.kind === "revenue").reduce((s, e) => s + e.amount, 0);
    const expenses = this.entries.filter(e => e.kind === "expense").reduce((s, e) => s + e.amount, 0);
    return { revenue, expenses, net: revenue - expenses }; }
  pay(amount, ownerApproved) { if (!ownerApproved) return { ok: false, escalateToOwner: true, reason: "real_money" };
    return { ok: false, reason: "dry_run_no_real_payments", amount }; }
}

class SupportDepartments {
  constructor(audit) { this.audit = audit; this.tickets = []; }
  plan() { return { customs: "HS مقترح بمراجعة مخلص، رسوم ومستندات لكل دولة، حظر مقيد/مقلد",
    shipping: "اختيار ناقل وتتبع وإرجاع دولي كمسودات حتى يتصل الناقل",
    suppliers: "تحقق هوية/جودة/حقوق ومقارنة عروض، شراء حقيقي بموافقة مالك",
    compliance: "خصوصية وموافقات تسويقية وحقوق محتوى لكل سوق",
    support: "تذاكر متعددة اللغات بتصعيد بشري عند الحاجة" }; }
  ticket(subject, language) { const t = { id: id("SUP"), subject, language: language || "ar", status: "open" };
    this.tickets.push(t); this.audit.log("CustomerSupportAgent", "ticket_opened", t.id); return t; }
}

function createMiracleGlobalMarketing() {
  const audit = new AuditLog();
  const management = new ManagementDepartment(audit);
  const marketing = new MarketingDepartment(audit);
  const it = new ItDepartment(audit);
  const accounting = new AccountingDepartment(audit);
  const support = new SupportDepartments(audit);
  // Seed the operating structure so the dashboard/report show a real project.
  management.addGoal("بناء مشروع تسويق عالمي مؤتمت بالوكلاء", "global");
  for (const [key, r] of Object.entries(REGIONS)) management.addProject(`إطلاق ${r.nameAr}`, key, 0);
  management.addTask("بحث سوق الخليج", "marketing", "MarketResearchAgent");
  management.addTask("مراقبة ونسخ احتياطي", "it", "MonitoringAgent");
  management.addTask("ميزانيات الحملات", "accounting", "BudgetAgent");

  function runRoutineAutomation() {
    // 100% routine automation: research, drafts, plans, reports.
    const research = Object.keys(REGIONS).map(r => marketing.marketResearch(r));
    const plans = marketing.launchPlans();
    const report = management.dailyReport({ regionsResearched: research.filter(x => x.ok).length });
    audit.log("AutomationAgent", "routine_cycle", report.date);
    return { ok: true, mode: "dry_run", research, launchPlans: plans, dailyReport: report,
      escalations: ESCALATE, note: "لا نشر ولا إعلانات ولا مدفوعات حقيقية دون موافقة مالك وحسابات متصلة" };
  }
  function status() {
    return { mode: "dry_run", project: "Miracle Global Marketing Project",
      departments: Object.fromEntries(Object.entries(AGENT_ROSTER).map(([d, agents]) => [d, { agents, count: agents.length }])),
      totalAgents: Object.values(AGENT_ROSTER).reduce((s, a) => s + a.length, 0),
      regions: marketing.launchPlans(), campaignsDraft: marketing.campaigns.length,
      automationPolicy: { automated100: ["بحث سوق", "مسودات محتوى وحملات", "تقارير وقياس", "مراقبة ونسخ احتياطي", "قيود وفواتير مسودة"],
        escalateToOwner: ESCALATE },
      auditEvents: audit.events.length, incomePromise: false };
  }
  return { audit, management, marketing, it, accounting, support, runRoutineAutomation, status,
    regions: REGIONS, agentRoster: AGENT_ROSTER };
}

module.exports = { createMiracleGlobalMarketing, REGIONS, AGENT_ROSTER, ESCALATE };
