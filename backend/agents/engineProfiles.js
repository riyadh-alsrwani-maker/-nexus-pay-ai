"use strict";

const { registry: defaultRegistry } = require("./registry");

const definitions = [
    ["store_studio", "استوديو المتاجر", "Store studio", ["STORE_STRATEGIST", "OPPORTUNITY_SCOUT", "STORE_STRUCTURE_ANALYST", "OFFER_PRICING_ANALYST", "ARABIC_COPYWRITER", "MENA_LOCALIZATION", "ADS_CREATIVE_STRATEGIST", "CONVERSION_AUDITOR", "COMMERCE_COMPLIANCE_REVIEWER"]],
    ["marketing_team", "فريق التسويق", "Marketing team", ["MARKETING", "CAMPAIGN_PLANNER", "CONTENT_CREATOR", "BRAND_GUARDIAN", "COMPETITIVE_ANALYST", "EMAIL_MARKETER", "SEO_SPECIALIST", "LEAD_RESEARCHER", "PERFORMANCE_ANALYST"]],
    ["sales_team", "فريق المبيعات", "Sales team", ["SALES_LEAD", "ACCOUNT_RESEARCHER", "OUTREACH_WRITER", "CALL_COACH", "DEAL_ANALYST", "LEAD_RESEARCHER"]],
    ["markets", "ذكاء الأسواق", "Market intelligence", ["MARKET_INTELLIGENCE", "GLOBAL_RESEARCH", "COUNTRY_NEEDS_RESEARCH"]],
    ["opportunities", "الفرص والإيرادات", "Opportunities and revenue", ["REVENUE_GENERATION", "DIGITAL_PRODUCTS", "VENTURE_INNOVATION", "INDUSTRY_PARTNERSHIP_RESEARCH"]],
    ["financial_analysis", "التحليل المالي", "Financial analysis", ["OWNER_ASSET_MANAGEMENT"]],
    ["enterprise", "عمليات المؤسسة", "Enterprise operations", ["CENTRAL_ORCHESTRATOR", "BACKEND_ENGINEERING", "DATABASE_ENGINEERING"]],
    ["university", "جامعة الوكلاء", "Agent university", ["GLOBAL_RESEARCH", "QUALITY_ASSURANCE", "FRONTEND_DEVELOPMENT", "SPECIALTY_DISCOVERY"], true],
    ["ai_research_innovation", "أبحاث وابتكار الذكاء الاصطناعي", "AI research and innovation", ["GLOBAL_RESEARCH", "DIGITAL_PRODUCTS", "AI_RESEARCH_RADAR", "AI_BENCHMARK_REVIEW"]],
    ["software", "هندسة البرمجيات", "Software engineering", ["SOFTWARE_DEVELOPMENT", "BACKEND_ENGINEERING", "FRONTEND_DEVELOPMENT", "DATABASE_ENGINEERING", "QUALITY_ASSURANCE"]],
    ["growth_marketing", "النمو والتسويق", "Growth and marketing", ["MARKETING", "CHALLENGE_MARKET_RESEARCH", "CHALLENGE_CONTENT_CREATION", "CHALLENGE_SEO", "CHALLENGE_SOCIAL_MEDIA", "CHALLENGE_LEAD_GENERATION", "CHALLENGE_CONVERSION_ANALYTICS", "CHALLENGE_GROWTH_OPTIMIZATION"]],
    ["defensive_security", "الأمن الدفاعي والتشفير", "Defensive security and cryptography", ["DEFENSIVE_CRYPTOGRAPHY"]],
    ["monitoring", "المراقبة التشغيلية", "Operational monitoring", ["SYSTEM_MONITORING", "CENTRAL_ORCHESTRATOR"]]
];
const engineProfiles = Object.freeze(definitions.map(([id, ar, en, specialists, localOnly = false]) =>
    Object.freeze({ id, label: Object.freeze({ ar, en }), specialists: Object.freeze(specialists), localOnly })));
const providerOrder = ["local", "openai", "anthropic", "google", "external", "simulation"];
const providerStates = new Set(["connected", "simulated", "reachable_unauthenticated", "unverified", "unconfigured", "disabled", "failed"]);

function describeEngineProfiles({ registry = defaultRegistry, providers = [] } = {}) {
    const agents = new Map(registry.map(agent => [agent.id, agent]));
    const health = new Map(providers.map(provider => [provider.name, provider]));
    return engineProfiles.map(profile => ({
        id: profile.id,
        label: profile.label,
        specialists: profile.specialists.filter(id => agents.has(id)).map(id => {
            const agent = agents.get(id);
            const candidates = providerOrder.filter(name => agent.allowedProviders.includes(name) && (!profile.localOnly || name === "local"))
                .map(name => {
                    const provider = health.get(name);
                    const checkedAt = typeof provider?.checkedAt === "string" && Number.isFinite(Date.parse(provider.checkedAt)) ? provider.checkedAt : null;
                    let status = providerStates.has(provider?.status) ? provider.status : "unconfigured";
                    if (name === "simulation") status = "simulated";
                    else if (status === "simulated" || (status === "connected" && !checkedAt)) status = "unverified";
                    return { name, model: provider?.model ?? null, status, checkedAt };
                });
            return { id, providers: candidates, preferredVerifiedProvider: candidates.find(provider => provider.status === "connected")?.name ?? null };
        })
    }));
}

module.exports = { engineProfiles, describeEngineProfiles };
