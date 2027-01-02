"use strict";
// Owner-only Miracle Operations routes (accounting/customs/shipping/
// suppliers). Dry-run only. Wire in server.js with one line, e.g.:
//   app.use("/api/owner/miracle-operations", require("./routes/ownerMiracleOperations")(ownerAuth));
const express = require("express");
const { createMiracleOperations } = require("../services/miracleOperations");

module.exports = function ownerMiracleOperations(ownerAuth) {
  const router = express.Router();
  const ops = createMiracleOperations();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/status", (req, res) => res.json(ops.status()));
  router.get("/accounting/report", (req, res) => res.json(ops.accounting.profitLoss()));
  router.post("/accounting/invoice", (req, res) => res.json(ops.accounting.createInvoice(req.body || {})));
  router.post("/customs/classify", (req, res) => res.json(ops.customs.classify((req.body || {}).productName)));
  router.post("/customs/landed-cost", (req, res) => res.json(ops.customs.estimateLandedCost(req.body || {})));
  router.post("/shipping/quote", (req, res) => res.json(ops.shipping.quote(req.body || {})));
  router.post("/suppliers/compare-quotes", (req, res) => res.json(ops.suppliers.compareQuotes((req.body || {}).quotes)));
  router.get("/audit", (req, res) => res.json({ events: ops.audit.events }));
  return router;
};
