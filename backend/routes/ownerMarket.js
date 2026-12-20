"use strict";

const express = require("express");
const ownerAuth = require("../security/ownerAuth");

// Read-only view of the candles the MT5 Expert Advisor has pushed. The trading room loads
// them into the analysis form; each response says whether the data is stale.
function createOwnerMarketRouter(market) {
    const router = express.Router();
    router.use(ownerAuth, (_req, res, next) => {
        res.setHeader("Cache-Control", "no-store");
        next();
    });
    const handle = handler => (req, res, next) => {
        if (!market) return res.status(503).json({ message: "Market data store is not configured" });
        try {
            return handler(req, res);
        } catch (error) {
            if (!(error instanceof RangeError)) return next(error);
            return res.status(400).json({ message: error.message });
        }
    };
    router.get("/symbols", (_req, res) => res.json(market ? { enabled: true, series: market.symbols() } : { enabled: false, series: [] }));
    router.get("/candles", handle((req, res) => {
        const { symbol, timeframe, limit } = req.query;
        if (typeof symbol !== "string" || typeof timeframe !== "string" || (limit !== undefined && !/^\d{1,3}$/.test(limit))) {
            throw new RangeError("Use symbol, timeframe and an optional numeric limit");
        }
        return res.json(market.candles({ symbol, timeframe, limit: limit === undefined ? undefined : Number(limit) }));
    }));
    return router;
}

module.exports = { createOwnerMarketRouter };
