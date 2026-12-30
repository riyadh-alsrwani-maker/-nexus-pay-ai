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

const number = value => value === undefined || value === "" ? undefined : Number(value);

// desks: one entry per account ({ bridge, account, canSend, accept }). The first line of the body names the
// account; it only picks whose queue checks the signature, and that signature covers the line itself.
// find: (first line) => the entry of a bot pass, or null. An entry whose ended() is true gets no more orders,
// but the results of its earlier ones are still accepted.
function createEaRouter(bridge, { account, canDispatch = () => true, canSend, desks, find = () => null } = {}) {
    const router = express.Router();
    const entries = desks ?? [{ bridge, account, canDispatch, canSend }];
    const identity = ({ account }) => JSON.stringify([account.mode, account.login, account.server]);
    const named = body => entries.find(entry => entry.account && body.startsWith(identity(entry) + "\n")) ?? find(body.split("\n", 1)[0]) ?? entries[0];
    router.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false }));
    router.use("/market", express.text({ type: () => true, limit: "32kb" })); // one-minute candles
    router.use(express.text({ type: () => true, limit: "2kb" }));
    router.use((_req, res, next) => {
        res.setHeader("Cache-Control", "no-store");
        res.type("text/plain");
        next();
    });
    const handle = handler => (req, res) => {
        try {
            const body = typeof req.body === "string" ? req.body : "";
            const desk = named(body), { bridge, account } = desk;
            if (!bridge) throw new ExecutionError("Execution ledger is not configured", 503);
            bridge.verifyEaRequest({
                method: req.method, path: req.originalUrl.split("?")[0], body,
                timestamp: req.get("x-nexus-timestamp"), nonce: req.get("x-nexus-nonce"), signature: req.get("x-nexus-signature")
            });
            if (account) {
                const lineEnd = body.indexOf("\n");
                if (lineEnd < 0 || body.slice(0, lineEnd) !== identity(desk)) {
                    throw new ExecutionError("Execution account does not match", 403);
                }
                return res.send(handler(req, body.slice(lineEnd + 1), desk));
            }
            return res.send(handler(req, body, desk));
        } catch (error) {
            const status = error instanceof ExecutionError ? error.status : error instanceof RangeError ? 400 : 500;
            return res.status(status).send("ERROR " + (status === 500 ? "Server error" : error.message));
        }
    };

    const nextOrder = handle((req, _body, { bridge, account, canDispatch = () => true, canSend, riskOf, ended }) => {
        if (account) {
            const pending = bridge.awaitingBroker();
            if (pending) return "RECONCILE " + pending.id + "\n";
        }
        if (ended?.()) throw new ExecutionError("Subscription ended", 403);
        if (!canDispatch()) return "NONE\n";
        const order = bridge.claimNext(account?.mode ?? req.get("x-nexus-account-mode"), canSend);
        if (!order) return "NONE\n";
        // The bot file keeps to one open trade in a market unless this line allows more.
        const most = bridge.mostOpen?.(order.symbol) ?? 1;
        return ["ORDER", "id=" + order.id, "side=" + order.side, "symbol=" + order.symbol, "volume=" + order.volume,
            "sl=" + order.stop_loss, "tp=" + (order.take_profit ?? 0), ...(riskOf ? ["risk=" + riskOf(order.id)] : []), ...(most > 1 ? ["most=" + most] : []), ""].join("\n");
    });
    if (!entries[0].account) router.get("/next", nextOrder);
    router.post("/next", nextOrder);
    router.post("/market", handle((_req, body, { accept, ended }) => {
        if (!accept) throw new ExecutionError("Market reports are not used in this mode", 404);
        if (ended?.()) throw new ExecutionError("Subscription ended", 403);
        return accept(body);
    }));
    router.post("/report", handle((_req, body, { bridge }) => {
        const fields = parseLines(body, reportKeys);
        const { duplicate } = bridge.report({ id: fields.id, outcome: fields.outcome, fillPrice: number(fields.price), ticket: fields.ticket, error: fields.error });
        return duplicate ? "OK duplicate\n" : "OK\n";
    }));
    router.post("/closed", handle((_req, body, { bridge }) => {
        const fields = parseLines(body, closedKeys);
        const { duplicate } = bridge.reportClosed({ id: fields.id, profit: number(fields.profit) });
        return duplicate ? "OK duplicate\n" : "OK\n";
    }));
    return router;
}

module.exports = { createEaRouter };
