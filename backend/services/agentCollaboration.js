"use strict";

const { registry, agentById } = require("../agents/registry");

// These links describe review and evidence handoffs. They grant no execution or data access.
const links = [
    ["CENTRAL_ORCHESTRATOR", "GLOBAL_RESEARCH", "planning"],
    ["CENTRAL_ORCHESTRATOR", "SYSTEM_MONITORING", "planning"],
    ["CENTRAL_ORCHESTRATOR", "CHALLENGE_MARKET_RESEARCH", "planning"],
    ["GLOBAL_RESEARCH", "MARKET_INTELLIGENCE", "evidence"],
    ["DIGITAL_PRODUCTS", "MARKETING", "planning"],
    ["SOFTWARE_DEVELOPMENT", "BACKEND_ENGINEERING", "planning"],
    ["SOFTWARE_DEVELOPMENT", "FRONTEND_DEVELOPMENT", "planning"],
    ["BACKEND_ENGINEERING", "DATABASE_ENGINEERING", "review"],
    ["BACKEND_ENGINEERING", "QUALITY_ASSURANCE", "review"],
    ["FRONTEND_DEVELOPMENT", "QUALITY_ASSURANCE", "review"],
    ["DATABASE_ENGINEERING", "QUALITY_ASSURANCE", "review"],
    ["CHALLENGE_MARKET_RESEARCH", "CHALLENGE_CONTENT_CREATION", "evidence"],
    ["CHALLENGE_MARKET_RESEARCH", "CHALLENGE_LEAD_GENERATION", "evidence"],
    ["CHALLENGE_CONTENT_CREATION", "CHALLENGE_SEO", "review"],
    ["CHALLENGE_CONTENT_CREATION", "CHALLENGE_SOCIAL_MEDIA", "planning"],
    ["CHALLENGE_CONVERSION_ANALYTICS", "CHALLENGE_GROWTH_OPTIMIZATION", "evidence"],
    ["CHALLENGE_SEO", "CHALLENGE_GROWTH_OPTIMIZATION", "review"],
    ["CHALLENGE_GROWTH_OPTIMIZATION", "MARKETING", "review"],
    ["CENTRAL_ORCHESTRATOR", "AI_RESEARCH_RADAR", "planning"],
    ["AI_RESEARCH_RADAR", "SPECIALTY_DISCOVERY", "evidence"],
    ["AI_RESEARCH_RADAR", "AI_BENCHMARK_REVIEW", "evidence"],
    ["AI_BENCHMARK_REVIEW", "QUALITY_ASSURANCE", "review"],
    ["SPECIALTY_DISCOVERY", "VENTURE_INNOVATION", "planning"],
    ["GLOBAL_RESEARCH", "COUNTRY_NEEDS_RESEARCH", "evidence"],
    ["COUNTRY_NEEDS_RESEARCH", "INDUSTRY_PARTNERSHIP_RESEARCH", "evidence"],
    ["INDUSTRY_PARTNERSHIP_RESEARCH", "VENTURE_INNOVATION", "feasibility"],
    ["VENTURE_INNOVATION", "REVENUE_GENERATION", "review"],
    ["CENTRAL_ORCHESTRATOR", "CHALLENGE_CONVERSION_ANALYTICS", "planning"],
    ["CENTRAL_ORCHESTRATOR", "OWNER_ASSET_MANAGEMENT", "planning"],
    ["CENTRAL_ORCHESTRATOR", "SOFTWARE_DEVELOPMENT", "planning"],
    ["BACKEND_ENGINEERING", "DEFENSIVE_CRYPTOGRAPHY", "review"],
    ["MARKET_INTELLIGENCE", "DIGITAL_PRODUCTS", "evidence"],
    // Store studio: analysts feed the strategist; conversion and compliance review before anything reaches the owner.
    ["CENTRAL_ORCHESTRATOR", "STORE_STRATEGIST", "planning"],
    ["MARKET_INTELLIGENCE", "STORE_STRATEGIST", "evidence"],
    ["MARKET_INTELLIGENCE", "OPPORTUNITY_SCOUT", "evidence"],
    ["OPPORTUNITY_SCOUT", "STORE_STRATEGIST", "planning"],
    ["STORE_STRUCTURE_ANALYST", "STORE_STRATEGIST", "evidence"],
    ["OFFER_PRICING_ANALYST", "STORE_STRATEGIST", "evidence"],
    ["MENA_LOCALIZATION", "STORE_STRATEGIST", "evidence"],
    ["STORE_STRATEGIST", "ARABIC_COPYWRITER", "planning"],
    ["STORE_STRATEGIST", "ADS_CREATIVE_STRATEGIST", "planning"],
    ["ARABIC_COPYWRITER", "CONVERSION_AUDITOR", "review"],
    ["OFFER_PRICING_ANALYST", "CONVERSION_AUDITOR", "review"],
    ["ADS_CREATIVE_STRATEGIST", "CONVERSION_AUDITOR", "review"],
    ["CONVERSION_AUDITOR", "COMMERCE_COMPLIANCE_REVIEWER", "review"],
    ["COMMERCE_COMPLIANCE_REVIEWER", "MARKETING", "review"],
    // Marketing team: the head of marketing plans; drafts pass brand review; results come back as reports.
    ["STORE_STRATEGIST", "MARKETING", "planning"],
    ["MARKETING", "CAMPAIGN_PLANNER", "planning"],
    ["COMPETITIVE_ANALYST", "CAMPAIGN_PLANNER", "evidence"],
    ["SEO_SPECIALIST", "CONTENT_CREATOR", "evidence"],
    ["CAMPAIGN_PLANNER", "CONTENT_CREATOR", "planning"],
    ["CAMPAIGN_PLANNER", "EMAIL_MARKETER", "planning"],
    ["CONTENT_CREATOR", "BRAND_GUARDIAN", "review"],
    ["EMAIL_MARKETER", "BRAND_GUARDIAN", "review"],
    ["BRAND_GUARDIAN", "COMMERCE_COMPLIANCE_REVIEWER", "review"],
    ["PERFORMANCE_ANALYST", "MARKETING", "evidence"],
    ["COMPETITIVE_ANALYST", "LEAD_RESEARCHER", "evidence"],
    ["LEAD_RESEARCHER", "EMAIL_MARKETER", "evidence"],
    ["LEAD_RESEARCHER", "MARKETING", "review"],
    // Sales team: leads become researched accounts, drafted outreach, prepared calls and reviewed deals.
    ["LEAD_RESEARCHER", "ACCOUNT_RESEARCHER", "evidence"],
    ["ACCOUNT_RESEARCHER", "OUTREACH_WRITER", "evidence"],
    ["ACCOUNT_RESEARCHER", "CALL_COACH", "evidence"],
    ["OUTREACH_WRITER", "BRAND_GUARDIAN", "review"],
    ["CALL_COACH", "DEAL_ANALYST", "evidence"],
    ["DEAL_ANALYST", "SALES_LEAD", "evidence"],
    ["SALES_LEAD", "MARKETING", "planning"]
];

function buildAgentCollaborationGraph() {
    const nodes = registry.map(({ id, description }) => ({ id, description }));
    const edges = links.filter(([from, to]) => agentById.has(from) && agentById.has(to))
        .map(([from, to, kind]) => ({ from, to, kind }));
    return { nodes, edges };
}

module.exports = { buildAgentCollaborationGraph };
