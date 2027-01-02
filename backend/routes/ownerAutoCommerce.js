"use strict";
// Owner-only AutoCommerce routes: supplier discovery, margin pricing,
// negotiation/listing drafts, order routing. Dry-run; contracts, supplier
// payments and first publish stay owner-gated.
// Wire in server.js: app.use("/api/owner/auto-commerce", require("./routes/ownerAutoCommerce")(ownerAuth));
const express = require("express");
const { createAutoCommerce } = require("../services/miracleCommerce/autoCommerce");
const { createSalesAgent } = require("../services/miracleCommerce/salesCycle");

module.exports = function ownerAutoCommerce(ownerAuth) {
  const router = express.Router();
  const auto = createAutoCommerce();
  const sales = createSalesAgent();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/status", (req, res) => res.json(auto.status()));
  router.post("/margin", (req, res) => res.json(
    auto.agents.margin.priceForTargetMargin(req.body || {})));
  // Agent chooses + auto-approves our share only inside owner range 10-15%.
  router.post("/margin-decision", (req, res) => res.json(
    auto.agents.margin.decide(req.body || {})));
  router.get("/margin-decisions", (req, res) => res.json(
    auto.agents.margin.decisionReport()));
  router.post("/pipeline", (req, res) => res.json(auto.pipeline(req.body || {})));
  router.post("/route-order", (req, res) => res.json(
    auto.routePaidOrder(req.body.order, req.body.supplier, req.body.opts || {})));
  router.get("/accounting", (req, res) => res.json(auto.agents.accounting.report()));
  router.post("/sales-cycle", (req, res) => res.json(sales.runCycle(req.body || {})));
  router.post("/support", (req, res) => res.json(sales.support.handle(req.body || {})));
  router.get("/sales-report", (req, res) => res.json(sales.report()));
  return router;
};
