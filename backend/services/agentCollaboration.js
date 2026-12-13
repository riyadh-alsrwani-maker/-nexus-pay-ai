"use strict";

const { registry, agentById } = require("../agents/registry");

// These links describe review and evidence handoffs. They grant no execution or data access.
const links = [
    ["CENTRAL_ORCHESTRATOR", "GLOBAL_RESEARCH", "planning"],
    ["CENTRAL_ORCHESTRATOR", "SYSTEM_MONITORING", "planning"],
    ["CENTRAL_ORCHESTRATOR", "PROBLEM_SOLVER", "planning"],
    ["CENTRAL_ORCHESTRATOR", "CHALLENGE_MARKET_RESEARCH", "planning"],
    ["GLOBAL_RESEARCH", "MARKET_INTELLIGENCE", "evidence"],
    ["MARKET_INTELLIGENCE", "MARKET_PAPER_RESEARCH", "evidence"],
    ["MARKET_INTELLIGENCE", "BUSINESS_DISCOVERY", "evidence"],
    ["BUSINESS_DISCOVERY", "REVENUE_GENERATION", "feasibility"],
    ["BUSINESS_DISCOVERY", "DIGITAL_PRODUCTS", "feasibility"],
    ["DIGITAL_PRODUCTS", "MARKETING", "planning"],
    ["PROBLEM_SOLVER", "SOFTWARE_DEVELOPMENT", "planning"],
    ["SOFTWARE_DEVELOPMENT", "BACKEND_ENGINEERING", "planning"],
    ["SOFTWARE_DEVELOPMENT", "FRONTEND_DEVELOPMENT", "planning"],
    ["BACKEND_ENGINEERING", "DATABASE_ENGINEERING", "review"],
    ["BACKEND_ENGINEERING", "SECURITY", "review"],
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
    ["OWNER_ASSET_MANAGEMENT", "FINANCIAL_ANALYSIS", "review"],
    ["SYSTEM_MONITORING", "SECURITY", "review"],
    ["CENTRAL_ORCHESTRATOR", "AI_RESEARCH_RADAR", "planning"],
    ["AI_RESEARCH_RADAR", "SPECIALTY_DISCOVERY", "evidence"],
    ["AI_RESEARCH_RADAR", "AI_BENCHMARK_REVIEW", "evidence"],
    ["AI_BENCHMARK_REVIEW", "QUALITY_ASSURANCE", "review"],
    ["SPECIALTY_DISCOVERY", "VENTURE_INNOVATION", "planning"],
    ["GLOBAL_RESEARCH", "COUNTRY_NEEDS_RESEARCH", "evidence"],
    ["COUNTRY_NEEDS_RESEARCH", "INDUSTRY_PARTNERSHIP_RESEARCH", "evidence"],
    ["INDUSTRY_PARTNERSHIP_RESEARCH", "VENTURE_INNOVATION", "feasibility"],
    ["VENTURE_INNOVATION", "REVENUE_GENERATION", "review"],
    ["SECURITY", "DEFENSIVE_CRYPTOGRAPHY", "review"],
    ["CENTRAL_ORCHESTRATOR", "CHALLENGE_CONVERSION_ANALYTICS", "planning"],
    ["CENTRAL_ORCHESTRATOR", "OWNER_ASSET_MANAGEMENT", "planning"]
];

function buildAgentCollaborationGraph() {
    const nodes = registry.map(({ id, description }) => ({ id, description }));
    const edges = links.filter(([from, to]) => agentById.has(from) && agentById.has(to))
        .map(([from, to, kind]) => ({ from, to, kind }));
    return { nodes, edges };
}

module.exports = { buildAgentCollaborationGraph };
