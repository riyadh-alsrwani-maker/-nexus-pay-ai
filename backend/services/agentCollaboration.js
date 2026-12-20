"use strict";

const { registry, agentById } = require("../agents/registry");

// These links describe review and evidence handoffs. They grant no execution or data access.
const links = [
    ["CENTRAL_ORCHESTRATOR", "GLOBAL_RESEARCH", "planning"],
    ["CENTRAL_ORCHESTRATOR", "SYSTEM_MONITORING", "planning"],
    ["CENTRAL_ORCHESTRATOR", "CHALLENGE_MARKET_RESEARCH", "planning"],
    ["GLOBAL_RESEARCH", "MARKET_INTELLIGENCE", "evidence"],
    ["MARKET_INTELLIGENCE", "MARKET_PAPER_RESEARCH", "evidence"],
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
    // Trading desk: analysts feed the chief strategist; risk and validation review before anything reaches the owner.
    ["CENTRAL_ORCHESTRATOR", "TRADING_CHIEF_STRATEGIST", "planning"],
    ["MARKET_INTELLIGENCE", "TECHNICAL_ANALYST", "evidence"],
    ["TECHNICAL_ANALYST", "TRADING_CHIEF_STRATEGIST", "evidence"],
    ["MOMENTUM_ANALYST", "TRADING_CHIEF_STRATEGIST", "evidence"],
    ["VOLATILITY_REGIME_ANALYST", "TRADING_CHIEF_STRATEGIST", "evidence"],
    ["VOLUME_LIQUIDITY_ANALYST", "TRADING_CHIEF_STRATEGIST", "evidence"],
    ["NEWS_SENTIMENT_ANALYST", "TRADING_CHIEF_STRATEGIST", "evidence"],
    ["MACRO_ANALYST", "TRADING_CHIEF_STRATEGIST", "evidence"],
    ["VOLATILITY_REGIME_ANALYST", "RISK_MANAGER", "evidence"],
    ["VOLATILITY_REGIME_ANALYST", "REGIME_SWITCHING_STRATEGIST", "evidence"],
    ["REGIME_SWITCHING_STRATEGIST", "TRADING_CHIEF_STRATEGIST", "evidence"],
    ["REGIME_SWITCHING_STRATEGIST", "RISK_MANAGER", "review"],
    ["TRADING_CHIEF_STRATEGIST", "QUANT_BACKTEST_VALIDATOR", "review"],
    ["MARKET_PAPER_RESEARCH", "QUANT_BACKTEST_VALIDATOR", "evidence"],
    ["QUANT_BACKTEST_VALIDATOR", "RISK_MANAGER", "review"],
    ["TRADING_CHIEF_STRATEGIST", "RISK_MANAGER", "review"],
    ["RISK_MANAGER", "PORTFOLIO_MANAGER", "review"],
    ["PORTFOLIO_MANAGER", "OWNER_ASSET_MANAGEMENT", "review"]
];

function buildAgentCollaborationGraph() {
    const nodes = registry.map(({ id, description }) => ({ id, description }));
    const edges = links.filter(([from, to]) => agentById.has(from) && agentById.has(to))
        .map(([from, to, kind]) => ({ from, to, kind }));
    return { nodes, edges };
}

module.exports = { buildAgentCollaborationGraph };
