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
    ["FINANCIAL_ANALYSIS", "Summarize owner-provided financial figures.", privateProviders],
    ["OWNER_ASSET_MANAGEMENT", "Summarize owner-provided asset observation data.", privateProviders],
    ["SECURITY", "Review defensive controls and configuration supplied by the owner.", privateProviders],
    ["SYSTEM_MONITORING", "Summarize owner-provided service health observations.", privateProviders],
    ["CENTRAL_ORCHESTRATOR", "Propose task plans and dependencies for owner review.", privateProviders]
];
const registry = Object.freeze(definitions.map(([id, description, allowedProviders = allProviders]) =>
    Object.freeze({ id, description, allowedProviders })));
const agentById = new Map(registry.map(agent => [agent.id, agent]));

module.exports = { registry, agentById, allProviders };
