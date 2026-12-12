"use strict";

const allProviders = Object.freeze(["simulation", "local", "openai", "anthropic", "google", "external"]);
const privateProviders = Object.freeze(["simulation", "local"]);
const definitions = [
    ["GLOBAL_RESEARCH", "Summarize evidence supplied for international market research."],
    ["MARKET_INTELLIGENCE", "Compare markets and identify evidence gaps."],
    ["BUSINESS_DISCOVERY", "Identify legitimate, low-cost business opportunities."],
    ["PROBLEM_SOLVER", "Propose technical solutions to described problems."],
    ["SOFTWARE_DEVELOPMENT", "Plan software changes from owner-supplied requirements."],
    ["BACKEND_ENGINEERING", "Review backend architecture and integration designs."],
    ["FRONTEND_DEVELOPMENT", "Review interface designs and usability."],
    ["DATABASE_ENGINEERING", "Review schema and migration plans.", privateProviders],
    ["QUALITY_ASSURANCE", "Plan regression tests and review test reports."],
    ["DIGITAL_PRODUCTS", "Outline digital product requirements and validation steps."],
    ["REVENUE_GENERATION", "Evaluate zero-upfront-cost revenue opportunities."],
    ["MARKETING", "Draft marketing plans and copy for owner review."],
    ["CHALLENGE_MARKET_RESEARCH", "Review public audience evidence for the Nexus challenge. Identify research gaps.", privateProviders],
    ["CHALLENGE_CONTENT_CREATION", "Draft Arabic and English educational campaign copy for owner review. No earnings promises.", privateProviders],
    ["CHALLENGE_SEO", "Review supplied public page content and suggest accurate search metadata.", privateProviders],
    ["CHALLENGE_SOCIAL_MEDIA", "Outline organic posts and a schedule for owner review. Do not publish.", privateProviders],
    ["CHALLENGE_LEAD_GENERATION", "Identify organization categories from supplied public evidence. Do not collect personal contacts or conduct outreach.", privateProviders],
    ["CHALLENGE_CONVERSION_ANALYTICS", "Review supplied aggregated campaign funnel evidence. Do not infer missing conversion data.", privateProviders],
    ["CHALLENGE_GROWTH_OPTIMIZATION", "Propose zero-spend campaign improvements for owner review.", privateProviders],
    ["FINANCIAL_ANALYSIS", "Summarize owner-provided financial figures.", privateProviders],
    ["OWNER_ASSET_MANAGEMENT", "Summarize owner-provided asset observation data.", privateProviders],
    ["SECURITY", "Review defensive controls and configuration supplied by the owner.", privateProviders],
    ["SYSTEM_MONITORING", "Summarize owner-provided service health observations.", privateProviders],
    ["AI_RESEARCH_RADAR", "Summarize public AI research metadata. Identify limitations and propose reproducible evaluations.", privateProviders],
    ["SPECIALTY_DISCOVERY", "Identify emerging disciplines and propose safe research exercises for the AI university.", privateProviders],
    ["VENTURE_INNOVATION", "Draft zero-spend service experiments. Use public evidence and label commercial assumptions.", privateProviders],
    ["COUNTRY_NEEDS_RESEARCH", "Compare documented country needs using public evidence. Avoid demographic stereotypes and flag gaps.", privateProviders],
    ["INDUSTRY_PARTNERSHIP_RESEARCH", "Draft evidence-based partnership hypotheses for engineering, health administration, enterprise and financial services.", privateProviders],
    ["AI_BENCHMARK_REVIEW", "Design comparison tasks and acceptance criteria for the Peak AI Challenge. Do not report unmeasured scores.", privateProviders],
    ["MARKET_PAPER_RESEARCH", "Study historical market indicators and paper execution assumptions. Propose reproducible tests without trade recommendations.", privateProviders],
    ["DEFENSIVE_CRYPTOGRAPHY", "Review defensive cryptographic design, key lifecycle, and migration risks without attacking systems.", privateProviders],
    ["CENTRAL_ORCHESTRATOR", "Propose task plans and dependencies for owner review.", privateProviders]
];
const registry = Object.freeze(definitions.map(([id, description, allowedProviders = allProviders]) =>
    Object.freeze({ id, description, allowedProviders })));
const agentById = new Map(registry.map(agent => [agent.id, agent]));

module.exports = { registry, agentById, allProviders };
