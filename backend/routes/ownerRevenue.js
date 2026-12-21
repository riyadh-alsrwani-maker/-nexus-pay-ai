"use strict";

const express = require("express");
const db = require("../database/db");
const ownerAuth = require("../security/ownerAuth");
const { fetchOwnerFinances } = require("../services/ownerFinances");
const { startDiscovery } = require("../revenue");
const { startMarketSignals } = require("../services/marketSignals");
const { describeOpportunity, openOpportunityTracking } = require("../services/opportunityTracking");

const { buildHunterMission } = require("../services/globalOpportunityHunter");
const router = express.Router();
const getReport = startDiscovery(process.env.NEXUS_REVENUE_INPUT_DIR);
let market;
let tracking;
try {
    market = startMarketSignals(process.env.NEXUS_REVENUE_WORLD_BANK_COUNTRIES ??
        (process.env.NODE_ENV === "test" ? "" : undefined),
        { statePath: process.env.NEXUS_WORLD_BANK_STATE_PATH });
} catch {
    console.error("Invalid public market data configuration");
}
if (process.env.NEXUS_REVENUE_TRACKING_PATH) {
    try {
        tracking = openOpportunityTracking(process.env.NEXUS_REVENUE_TRACKING_PATH);
    } catch {
        console.error("Opportunity tracking unavailable");
    }
}

function discovery() {
    const local = getReport();
    const publicMarket = market?.get();
    return {
        ...local,
        opportunities: [...local.opportunities, ...(publicMarket?.opportunities ?? [])]
            .map(describeOpportunity)
            .sort((a, b) => Number(a.requiresUpfrontSpend) - Number(b.requiresUpfrontSpend)),
        publicMarket: publicMarket
            ? { status: publicMarket.status, checkedAt: publicMarket.checkedAt, failedCountries: publicMarket.failedCountries,
                countryStatus: publicMarket.countryStatus, cache: publicMarket.cache }
            : { status: "misconfigured" }
    };
}

router.use(ownerAuth);
router.get("/", (req, res) => {
    const ownerId = req.owner.id;
    const verifiedRevenue = fetchOwnerFinances(db, ownerId).byAsset.map(({ asset, verifiedRevenue }) =>
        ({ asset, ...verifiedRevenue }));
    const report = discovery();
    const currentById = new Map(report.opportunities.map(opportunity => [opportunity.id, opportunity]));
    return res.json({
        ...report,
        tracking: tracking ? "available" : "unavailable",
        tracked: tracking?.list(ownerId).map(entry => ({
            ...entry,
            opportunity: currentById.get(entry.id) ?? entry.opportunity
        })) ?? [],
        ledger: { basis: "posted_owner_journal", attributedToOpportunities: false, verifiedRevenue }
    });
});

router.post("/hunter", async (req, res, next) => {
    const { mode, id } = req.body ?? {};
    if (id !== undefined && (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))) {
        return res.status(400).json({ message: "Invalid opportunity ID" });
    }
    const ownerId = req.owner.id;
    const opportunity = id && (discovery().opportunities.find(entry => entry.id === id) ??
        tracking?.list(ownerId).find(entry => entry.id === id)?.opportunity);
    if (id && !opportunity) return res.status(404).json({ message: "Opportunity not found" });
    const input = buildHunterMission(mode, opportunity, [...router.commerceEvidence(), ...router.publicMarketEvidence()]);
    if (!input) return res.status(400).json({ message: "Invalid research mode or missing opportunity" });
    try {
        const result = await req.app.locals.runOpportunityHunter(ownerId, input);
        return res.status(result.status).json(result);
    } catch (error) { return next(error); }
});

router.post("/opportunities/:id/stage", (req, res) => {
    if (!tracking) return res.status(503).json({ message: "Opportunity tracking unavailable" });
    const { id } = req.params;
    if (!/^[a-f0-9]{64}$/.test(id)) return res.status(400).json({ message: "Invalid opportunity ID" });
    const opportunity = discovery().opportunities.find(entry => entry.id === id);
    const status = tracking.update(req.owner.id, id, req.body?.stage, opportunity);
    if (status !== 200) return res.status(status).json({ message: "Unable to update opportunity stage" });
    return res.json({ id, stage: req.body.stage });
});

router.closeRevenue = () => { getReport.close(); market?.close(); tracking?.close(); };
router.commerceEvidence = () => [];
router.publicMarketEvidence = () => (market?.get()?.opportunities ?? [])
    .map(opportunity => opportunity.marketEvidence)
    .filter(evidence => evidence && !evidence.stale)
    .slice(0, 3)
    .map(({ countryCode, internetUsePercent, internetUseYear, gdpUsd, gdpYear }) =>
        ({ countryCode, internetUsePercent, internetUseYear, gdpUsd, gdpYear }));
module.exports = router;
