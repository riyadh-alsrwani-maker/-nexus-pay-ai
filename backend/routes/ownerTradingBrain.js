"use strict";
/**
 * Owner-only Trading Brain routes (paper mode).
 *
 * Integration (one line in backend/server.js, after owner auth is wired):
 *   app.use("/api/owner/trading-brain", require("./routes/ownerTradingBrain")());
 *
 * The router factory accepts an auth middleware for testability; by default
 * it uses the existing owner session auth. No live-order endpoint exists.
 */
const express = require("express");
const { createTradingBrain } = require("../services/tradingBrain");

function createOwnerTradingBrainRouter({ auth, brain } = {}) {
  const requireOwner = auth || require("../security/ownerAuth");
  const tradingBrain = brain || createTradingBrain();
  const router = express.Router();
  router.use(requireOwner);

  router.get("/status", (req, res) => {
    const price = Number(req.query.price);
    res.json(tradingBrain.status(Number.isFinite(price) ? price : undefined));
  });

  router.post("/tick", (req, res) => {
    const { price, spread, candle } = req.body || {};
    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: "price must be a positive number" });
    }
    const result = tradingBrain.tick({
      date: new Date(),
      price,
      spread: Number.isFinite(spread) ? spread : undefined,
      candle,
    });
    return res.json({ events: result.events, decision: result.decision, status: tradingBrain.status(price) });
  });

  router.post("/pro-strategies", (req, res) => {
    const { candles, professorScore, candleScore } = req.body || {};
    if (!Array.isArray(candles)) return res.status(400).json({ error: "candles array required" });
    return res.json(tradingBrain.proStrategies.analyze(candles, { professorScore, candleScore }));
  });

  router.get("/improvement-proposals", (req, res) => {
    res.json({
      proposals: tradingBrain.improvementProposals(),
      note: "Proposals never apply themselves. Owner approval and paper/demo validation are required first.",
    });
  });

  return router;
}

module.exports = createOwnerTradingBrainRouter;
module.exports.createOwnerTradingBrainRouter = createOwnerTradingBrainRouter;
