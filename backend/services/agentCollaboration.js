"use strict";

const { registry, agentById } = require("../agents/registry");

// These links describe review and evidence handoffs. They grant no execution or data access.
const links = [
    ["CENTRAL_ORCHESTRATOR", "OPPORTUNITY_SCOUT", "planning"],
    ["CENTRAL_ORCHESTRATOR", "MARKETING", "planning"],
    ["CENTRAL_ORCHESTRATOR", "SALES_LEAD", "planning"],
    ["OPPORTUNITY_SCOUT", "CENTRAL_ORCHESTRATOR", "review"],
    // Store studio: analysts feed the strategist; conversion and compliance review before anything reaches the owner.
    ["CENTRAL_ORCHESTRATOR", "STORE_STRATEGIST", "planning"],
    ["MARKET_INTELLIGENCE", "STORE_STRATEGIST", "evidence"],
    ["MARKET_INTELLIGENCE", "OPPORTUNITY_SCOUT", "evidence"],
    ["OPPORTUNITY_SCOUT", "STORE_STRATEGIST", "planning"],
    ["STORE_STRUCTURE_ANALYST", "STORE_STRATEGIST", "evidence"],
    ["OFFER_PRICING_ANALYST", "STORE_STRATEGIST", "evidence"],
    ["MENA_LOCALIZATION", "STORE_STRATEGIST", "evidence"],
    ["STORE_STRATEGIST", "ARABIC_COPYWRITER", "planning"],
    ["CUSTOMER_PSYCHOLOGIST", "ARABIC_COPYWRITER", "evidence"],
    ["CUSTOMER_PSYCHOLOGIST", "ADS_CREATIVE_STRATEGIST", "evidence"],
    ["ARABIC_COPYWRITER", "PURCHASE_ADVISOR", "evidence"],
    ["PURCHASE_ADVISOR", "CONVERSION_AUDITOR", "review"],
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
    ["SALES_LEAD", "MARKETING", "planning"],
    // Academy: the professor teaches; compliance reviews what he says before it is marketed.
    ["CENTRAL_ORCHESTRATOR", "TRADING_PROFESSOR", "planning"],
    ["TRADING_PROFESSOR", "COMMERCE_COMPLIANCE_REVIEWER", "review"],
    ["MARKET_SCREENER", "TRADE_ANALYST", "evidence"],
    ["TRADE_ANALYST", "ENTRY_TIMER", "evidence"],
    ["ENTRY_TIMER", "MARKET_WATCHER", "evidence"],
    ["MARKET_WATCHER", "TIME_MACHINE", "evidence"],
    ["TIME_MACHINE", "BUDGET_PLANNER", "evidence"],
    ["BUDGET_PLANNER", "RISK_GATEKEEPER", "review"],
    ["RISK_GATEKEEPER", "PAPER_BROKER", "review"],
    ["PAPER_BROKER", "TRADING_PROFESSOR", "evidence"],
    ["PAPER_BROKER", "HONEST_AUDITOR", "evidence"],
    ["HONEST_AUDITOR", "RISK_GATEKEEPER", "review"],
    ["HONEST_AUDITOR", "MARKETING", "review"]
];

function buildAgentCollaborationGraph() {
    const nodes = registry.map(({ id, description }) => ({ id, description }));
    const edges = links.filter(([from, to]) => agentById.has(from) && agentById.has(to))
        .map(([from, to, kind]) => ({ from, to, kind }));
    return { nodes, edges };
}

module.exports = { buildAgentCollaborationGraph };
