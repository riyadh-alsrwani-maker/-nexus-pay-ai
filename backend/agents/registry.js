"use strict";

const allProviders = Object.freeze(["simulation", "local", "openai", "anthropic", "google", "external"]);
const privateProviders = Object.freeze(["simulation", "local"]);
const definitions = [
    ["GLOBAL_RESEARCH", "Summarize evidence supplied for international market research."],
    ["MARKET_INTELLIGENCE", "Compare Gulf and African consumer markets from supplied public indicators (internet use, GDP, e-commerce adoption) and flag data gaps."],
    ["SOFTWARE_DEVELOPMENT", "Plan software changes from owner-supplied requirements."],
    ["BACKEND_ENGINEERING", "Review backend architecture and integration designs."],
    ["FRONTEND_DEVELOPMENT", "Review interface designs and usability."],
    ["DATABASE_ENGINEERING", "Review schema and migration plans.", privateProviders],
    ["QUALITY_ASSURANCE", "Plan regression tests and review test reports."],
    ["DIGITAL_PRODUCTS", "Outline digital product requirements and validation steps."],
    ["REVENUE_GENERATION", "Evaluate zero-upfront-cost revenue opportunities."],
    ["MARKETING", "Head of marketing: turn goals into an approved plan, assign the marketing team, and report results for owner review. Never publish or spend."],
    ["CHALLENGE_MARKET_RESEARCH", "Review public audience evidence for the Nexus challenge. Identify research gaps.", privateProviders],
    ["CHALLENGE_CONTENT_CREATION", "Draft Arabic and English educational campaign copy for owner review. No earnings promises.", privateProviders],
    ["CHALLENGE_SEO", "Review supplied public page content and suggest accurate search metadata.", privateProviders],
    ["CHALLENGE_SOCIAL_MEDIA", "Outline organic posts and a schedule for owner review. Do not publish.", privateProviders],
    ["CHALLENGE_LEAD_GENERATION", "Identify organization categories from supplied public evidence. Do not collect personal contacts or conduct outreach.", privateProviders],
    ["CHALLENGE_CONVERSION_ANALYTICS", "Review supplied aggregated campaign funnel evidence. Do not infer missing conversion data.", privateProviders],
    ["CHALLENGE_GROWTH_OPTIMIZATION", "Propose zero-spend campaign improvements for owner review.", privateProviders],
    ["OWNER_ASSET_MANAGEMENT", "Summarize owner-provided asset observation data.", privateProviders],
    ["SYSTEM_MONITORING", "Summarize owner-provided service health observations.", privateProviders],
    ["AI_RESEARCH_RADAR", "Summarize public AI research metadata. Identify limitations and propose reproducible evaluations.", privateProviders],
    ["SPECIALTY_DISCOVERY", "Identify emerging disciplines and propose safe research exercises for the AI university.", privateProviders],
    ["VENTURE_INNOVATION", "Draft zero-spend service experiments. Use public evidence and label commercial assumptions.", privateProviders],
    ["COUNTRY_NEEDS_RESEARCH", "Compare documented country needs using public evidence. Avoid demographic stereotypes and flag gaps.", privateProviders],
    ["INDUSTRY_PARTNERSHIP_RESEARCH", "Draft evidence-based partnership hypotheses for engineering, health administration, enterprise and financial services.", privateProviders],
    ["AI_BENCHMARK_REVIEW", "Design comparison tasks and acceptance criteria for the Peak AI Challenge. Do not report unmeasured scores.", privateProviders],
    // Store studio: analyse a winning store's structure and rebuild an original store for Gulf and African markets.
    ["STORE_STRATEGIST", "Chair the store studio: turn a store analysis into an original launch plan for one Gulf or African market. Never copy another store's text, images or brand; state what cannot be verified."],
    ["STORE_STRUCTURE_ANALYST", "Explain a product page's section order and the customer doubt each section answers (hero, offer, proof, details, FAQ, guarantee). Work only from the supplied analysis."],
    ["OFFER_PRICING_ANALYST", "Design honest offers in local currencies (SAR, AED, KWD, QAR, BHD, OMR, EGP, MAD, NGN, KES, ZAR): rounding, bundles, gifts, VAT assumptions and real sale end dates. No invented reference prices."],
    ["ARABIC_COPYWRITER", "Write original Arabic product copy for Gulf shoppers (headline, benefits, FAQ, delivery and returns) with an English review version. No unverifiable claims."],
    ["MENA_LOCALIZATION", "Localise a store for a Gulf or African market: right-to-left layout, payments (cash on delivery, Mada, Apple Pay, Tabby, Tamara, M-Pesa), delivery times and language. Mark each assumption until a dated source confirms it."],
    ["ADS_CREATIVE_STRATEGIST", "Draft ad angles and short-video scripts for Snapchat, TikTok and Instagram in the Gulf. Do not publish or spend; no earnings or medical promises."],
    ["CONVERSION_AUDITOR", "Audit a page for conversion and consumer-protection risk: flag fake urgency, unverifiable reviews and misleading reference prices, and propose honest replacements."],
    // Marketing team (playbooks adapted from Anthropic's marketing plugin, Apache-2.0).
    ["CAMPAIGN_PLANNER", "Plan campaigns for Gulf and African stores: objective, audience, messages, channels, weekly calendar, KPIs and risks. Drafts only."],
    ["CONTENT_CREATOR", "Draft Arabic-first marketing content: product pages, social posts, short-video scripts, emails and landing pages, with verifiable claims only."],
    ["BRAND_GUARDIAN", "Review drafts against the brand voice and flag unsubstantiated claims, fake urgency and inconsistent terms with before/after fixes."],
    ["COMPETITIVE_ANALYST", "Compare competitors from supplied public evidence: offers, prices, messages, gaps, opportunities and threats, with dated sources."],
    ["EMAIL_MARKETER", "Design opt-in email and WhatsApp sequences (welcome, abandoned cart, post-purchase, win-back) with timing, branches and tests. Drafts only."],
    ["SEO_SPECIALIST", "Audit Arabic and English search: keywords, on-page, content gaps, technical checks and a prioritised action list."],
    ["OPPORTUNITY_SCOUT", "Find income opportunities for MIRACLE (own Gulf and African stores, merchant subscriptions, store-building and Salla/Zid services) from the supplied store analyses, order totals and market facts. Label every idea a hypothesis, cite the evidence used, propose a zero-cost validation test, and never promise revenue, spend money or contact anyone."],
    ["LEAD_RESEARCHER", "Find and rank businesses that fit the ideal customer profile, with a sourced reason and only their published business contact routes. Drafts only; no outreach."],
    ["PERFORMANCE_ANALYST", "Report store and campaign performance from supplied data only, separating observations from interpretation, with prioritised tests."],
    // Sales team (playbooks adapted from Anthropic's sales plugin, Apache-2.0): selling MIRACLE to merchants.
    ["SALES_LEAD", "Head of sales: turn the owner's goals into a weekly pipeline plan, review deals and write the forecast from supplied data. No outreach without approval."],
    ["ACCOUNT_RESEARCHER", "Research a merchant or company from public sources: what they sell, platform, markets, news, fit score and discovery questions, with dated sources."],
    ["OUTREACH_WRITER", "Draft one-to-one Arabic-first outreach messages and short sequences for owner review, with opt-out and no invented proof. Never sends."],
    ["CALL_COACH", "Prepare sales calls, summarise supplied call notes into follow-ups and next steps, and coach responses to objections with real proof only."],
    ["DEAL_ANALYST", "Review pipeline, deals, forecast and win-loss patterns from supplied data only, flagging risks and next actions."],
    ["COMMERCE_COMPLIANCE_REVIEWER", "Review a launch plan against consumer-protection and e-commerce rules in the target country (returns, pricing display, advertising claims). List what a local lawyer must confirm.", privateProviders],
    ["DEFENSIVE_CRYPTOGRAPHY", "Review defensive cryptographic design, key lifecycle, and migration risks without attacking systems.", privateProviders],
    ["CENTRAL_ORCHESTRATOR", "Propose task plans and dependencies for owner review.", privateProviders]
];
const registry = Object.freeze(definitions.map(([id, description, allowedProviders = allProviders]) =>
    Object.freeze({ id, description, allowedProviders })));
const agentById = new Map(registry.map(agent => [agent.id, agent]));

module.exports = { registry, agentById, allProviders };
