"use strict";

const express = require("express");
const ownerAuth = require("../security/ownerAuth");
const { analyzeMarket } = require("../services/tradingProfessors");
const { ExecutionError } = require("../services/executionBridge");

// Owner-only control of the order queue: propose from an analysis, approve or
// reject each order, and halt or resume execution. Nothing here talks to a broker.
function createOwnerExecutionRouter(bridge) {
    const router = express.Router();
    router.use(ownerAuth, (_req, res, next) => {
        res.setHeader("Cache-Control", "no-store");
        next();
    });
    const handle = handler => (req, res, next) => {
        if (!bridge) return res.status(503).json({ message: "Execution ledger is not configured" });
        try {
            return handler(req, res);
        } catch (error) {
            if (error instanceof ExecutionError) return res.status(error.status).json({ message: error.message });
            if (error instanceof RangeError) return res.status(400).json({ message: error.message });
            return next(error);
        }
    };
    const actor = req => req.owner.email;

    router.get("/status", (_req, res) => res.json(bridge ? { enabled: true, ...bridge.status() } : { enabled: false }));
    router.get("/orders", handle((_req, res) => res.json({ orders: bridge.orders() })));
    router.get("/audit", handle((_req, res) => res.json({ audit: bridge.auditTrail() })));

    router.post("/propose", handle((req, res) => {
        const { volume, ...input } = req.body ?? {};
        if (volume !== undefined && typeof volume !== "number") throw new RangeError("volume must be a number of lots");
        const analysis = analyzeMarket(input);
        const proposal = bridge.proposeFromAnalysis(analysis, volume === undefined ? undefined : { volume }, actor(req));
        return res.status(proposal.order ? 201 : 200).json({ ...proposal, consensus: analysis.consensus, price: analysis.price, symbol: analysis.symbol });
    }));
    router.post("/orders/:id/approve", handle((req, res) => res.json({ order: bridge.approve(req.params.id, actor(req)) })));
    router.post("/orders/:id/reject", handle((req, res) => res.json({ order: bridge.reject(req.params.id, actor(req)) })));
    router.post("/orders/:id/cancel", handle((req, res) => res.json({ order: bridge.cancel(req.params.id, actor(req)) })));
    router.post("/halt", handle((req, res) => res.json(bridge.setHalted(req.body?.halted, actor(req)))));
    return router;
}

module.exports = { createOwnerExecutionRouter };
