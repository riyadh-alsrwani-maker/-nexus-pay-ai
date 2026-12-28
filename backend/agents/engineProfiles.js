"use strict";

const { registry: defaultRegistry } = require("./registry");

const definitions = [
    ["command", "القيادة", "Command", ["CENTRAL_ORCHESTRATOR"]],
    ["opportunities", "الأسواق والفرص", "Markets and opportunities", ["OPPORTUNITY_SCOUT", "MARKET_INTELLIGENCE"]],
    ["store_studio", "استوديو المتاجر", "Store studio", ["STORE_STRATEGIST", "STORE_STRUCTURE_ANALYST", "OFFER_PRICING_ANALYST", "CUSTOMER_PSYCHOLOGIST", "ARABIC_COPYWRITER", "PURCHASE_ADVISOR", "MENA_LOCALIZATION", "ADS_CREATIVE_STRATEGIST", "CONVERSION_AUDITOR", "COMMERCE_COMPLIANCE_REVIEWER"]],
    ["marketing_team", "فريق التسويق", "Marketing team", ["MARKETING", "CAMPAIGN_PLANNER", "CONTENT_CREATOR", "BRAND_GUARDIAN", "COMPETITIVE_ANALYST", "EMAIL_MARKETER", "SEO_SPECIALIST", "PERFORMANCE_ANALYST"]],
    ["sales_team", "فريق المبيعات", "Sales team", ["SALES_LEAD", "LEAD_RESEARCHER", "ACCOUNT_RESEARCHER", "OUTREACH_WRITER", "CALL_COACH", "DEAL_ANALYST"]],
    ["academy", "أكاديمية التداول", "Trading academy", ["TRADING_PROFESSOR", "MARKET_SCREENER", "TRADE_ANALYST", "ENTRY_TIMER", "MARKET_WATCHER", "TIME_MACHINE", "BUDGET_PLANNER", "RISK_GATEKEEPER", "PAPER_BROKER", "HONEST_AUDITOR"]]
];
const engineProfiles = Object.freeze(definitions.map(([id, ar, en, specialists, localOnly = false]) =>
    Object.freeze({ id, label: Object.freeze({ ar, en }), specialists: Object.freeze(specialists), localOnly })));
const providerOrder = ["local", "openai", "anthropic", "google", "kimi", "external", "simulation"];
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
