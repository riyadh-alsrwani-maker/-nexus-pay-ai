"use strict";

const express = require("express");
const rateLimit = require("express-rate-limit");
const { ExecutionError } = require("../services/executionBridge");

// Endpoints for the MT5 Expert Advisor. They are not behind owner sessions: every
// request is signed with the shared secret instead (see verifyEaRequest). Bodies are
// plain `key=value` lines because MQL5 has no JSON parser.
const reportKeys = new Set(["id", "outcome", "price", "ticket", "error"]);
const closedKeys = new Set(["id", "profit"]);

function parseLines(body, allowed) {
    const fields = {};
    for (const line of String(body).split(/\r?\n/)) {
        if (!line.trim()) continue;
        const split = line.indexOf("=");
        const key = split === -1 ? "" : line.slice(0, split).trim();
        if (!allowed.has(key) || key in fields) throw new ExecutionError("Unexpected or repeated field", 400);
        fields[key] = line.slice(split + 1).trim();
    }
    return fields;
}

// Body: `symbol=` and `timeframe=` lines, then one `time,open,high,low,close,volume` row per candle (time in UTC seconds).
function parseCandlePush(body) {
    const header = {};
    const candles = [];
    for (const line of String(body).split(/\r?\n/)) {
        if (!line.trim()) continue;
        if (/^\d/.test(line)) {
            const cells = line.split(",").map(cell => cell.trim());
            if (cells.length !== 6 || cells.some(cell => !/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(cell))) throw new ExecutionError("Malformed candle row", 400);
            const [seconds, open, high, low, close, volume] = cells.map(Number);
            candles.push({ time: seconds * 1000, open, high, low, close, volume });
            continue;
        }
        const split = line.indexOf("=");
        const key = split === -1 ? "" : line.slice(0, split).trim();
        if (!["symbol", "timeframe"].includes(key) || key in header) throw new ExecutionError("Unexpected or repeated field", 400);
        header[key] = line.slice(split + 1).trim();
    }
    return { ...header, candles };
}

const number = value => value === undefined || value === "" ? undefined : Number(value);

function createEaRouter(bridge, market) {
    const router = express.Router();
    router.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false }));
    // Candle pushes carry up to 250 rows; everything else is a few short lines.
    router.use("/candles", express.text({ type: () => true, limit: "32kb" }));
    router.use(express.text({ type: () => true, limit: "2kb" }));
    router.use((_req, res, next) => {
        res.setHeader("Cache-Control", "no-store");
        res.type("text/plain");
        next();
    });
    const handle = handler => (req, res) => {
        try {
            if (!bridge) throw new ExecutionError("Execution ledger is not configured", 503);
            const body = typeof req.body === "string" ? req.body : "";
            bridge.verifyEaRequest({
                method: req.method, path: req.originalUrl.split("?")[0], body,
                timestamp: req.get("x-nexus-timestamp"), nonce: req.get("x-nexus-nonce"), signature: req.get("x-nexus-signature")
            });
            return res.send(handler(req, body));
        } catch (error) {
            const status = error instanceof ExecutionError ? error.status : error instanceof RangeError ? 400 : 500;
            return res.status(status).send("ERROR " + (status === 500 ? "Server error" : error.message));
        }
    };

    router.get("/next", handle(req => {
        const order = bridge.claimNext(req.get("x-nexus-account-mode"));
        if (!order) return "NONE\n";
        return ["ORDER", "id=" + order.id, "side=" + order.side, "symbol=" + order.symbol, "volume=" + order.volume,
            "sl=" + order.stop_loss, "tp=" + (order.take_profit ?? 0), ""].join("\n");
    }));
    router.post("/report", handle((_req, body) => {
        const fields = parseLines(body, reportKeys);
        const { duplicate } = bridge.report({ id: fields.id, outcome: fields.outcome, fillPrice: number(fields.price), ticket: fields.ticket, error: fields.error });
        return duplicate ? "OK duplicate\n" : "OK\n";
    }));
    router.post("/candles", handle((_req, body) => {
        if (!market) throw new ExecutionError("Market data store is not configured", 503);
        const { stored } = market.ingest(parseCandlePush(body));
        return "OK " + stored + "\n";
    }));
    router.post("/closed", handle((_req, body) => {
        const fields = parseLines(body, closedKeys);
        const { duplicate } = bridge.reportClosed({ id: fields.id, profit: number(fields.profit) });
        return duplicate ? "OK duplicate\n" : "OK\n";
    }));
    return router;
}

module.exports = { createEaRouter };
