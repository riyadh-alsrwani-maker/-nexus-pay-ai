"use strict";

// Endpoint for the NexusBridge MT5 Expert Advisor. Disabled unless NEXUS_LIVE_TRADING_ENABLED=true and
// NEXUS_MT5_BRIDGE_TOKEN (32+ characters) are set. Authenticated by the X-Nexus-Bridge-Token header.
const express = require("express");
const { tokenMatches } = require("../services/brokerBridge");

function createMt5BridgeRouter(bridge) {
    const router = express.Router();
    router.use((req, res, next) => {
        const config = bridge.config();
        if (!config.enabled) return res.status(503).type("text/plain").send("bridge disabled");
        if (!tokenMatches(config, req.get("X-Nexus-Bridge-Token"))) return res.status(401).type("text/plain").send("unauthorized");
        res.set("Cache-Control", "no-store");
        return next();
    });
    router.get("/next", (req, res) => res.type("text/plain").send(bridge.nextForBridge().join("\n")));
    router.post("/result", express.urlencoded({ extended: false, limit: "4kb" }), (req, res) => {
        try {
            bridge.reportFromBridge(req.body);
            return res.type("text/plain").send("ok");
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            return res.status(400).type("text/plain").send(error.message);
        }
    });
    return router;
}

module.exports = { createMt5BridgeRouter };
