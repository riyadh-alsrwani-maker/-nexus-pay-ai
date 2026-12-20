"use strict";

const express = require("express");
const ownerAuth = require("../security/ownerAuth");
const { analyzeMarket, listProfessors } = require("../services/tradingProfessors");
const { openSignalLedger } = require("../services/signalLedger");

// Owner-only trading desk. Analysis is stateless; the optional ledger (its own
// SQLite file) keeps each professor's track record. Nothing here places orders.
function createTradingRouter({ path: ledgerPath } = {}) {
    let ledger;
    if (ledgerPath) {
        try { ledger = openSignalLedger(ledgerPath); }
        catch { console.error("Trading ledger unavailable"); }
    }
    const router = express.Router();
    router.use(ownerAuth, (_req, res, next) => {
        res.setHeader("Cache-Control", "no-store");
        next();
    });
    const handle = handler => (req, res, next) => {
        try {
            return handler(req, res);
        } catch (error) {
            if (!(error instanceof RangeError)) return next(error);
            return res.status(400).json({ message: error.message });
        }
    };
    const needsLedger = handler => (req, res, next) => ledger
        ? handler(req, res, next) : res.status(503).json({ message: "Signal ledger is not configured" });

    router.get("/professors", (_req, res) => res.json({ professors: listProfessors(), ledgerEnabled: Boolean(ledger) }));

    router.post("/analyze", handle((req, res) => {
        const { record = false, ...input } = req.body ?? {};
        if (typeof record !== "boolean") throw new RangeError("record must be true or false");
        if (record && !ledger) return res.status(503).json({ message: "Signal ledger is not configured" });
        const analysis = analyzeMarket(input, { weights: ledger?.weights() ?? {} });
        const recorded = record ? ledger.record(analysis) : {};
        return res.json({ ...analysis, ledger: { enabled: Boolean(ledger), ...recorded } });
    }));

    router.post("/settle", needsLedger(handle((req, res) => res.json(ledger.settle(req.body)))));
    router.get("/scorecard", needsLedger((_req, res) => res.json(ledger.scorecard())));

    router.closeTrading = () => ledger?.close();
    return router;
}

module.exports = { createTradingRouter };
