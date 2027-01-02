"use strict";
// Owner-only international expansion routes. Planning/dry-run only.
// Wire: app.use("/api/owner/international", require("./routes/ownerInternational")(ownerAuth));
const express = require("express");
const { createInternationalExpansion } = require("../services/miracleCommerce/international");
module.exports = function ownerInternational(ownerAuth) {
  const router = express.Router();
  const intl = createInternationalExpansion();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/markets", (req, res) => res.json(intl.markets()));
  router.get("/suppliers", (req, res) => res.json(intl.suppliers()));
  router.get("/roadmap", (req, res) => res.json(intl.roadmap()));
  router.get("/platform-plan", (req, res) => res.json(intl.platformPlan()));
  router.post("/rank-market", (req, res) => res.json(intl.rankMarket(req.body.market)));
  router.post("/localize", (req, res) => res.json(intl.localize(req.body.sku, req.body.market)));
  router.post("/marketing-plan", (req, res) => res.json(
    intl.marketingPlan(req.body.market, { ownerApproved: !!req.body.ownerApproved })));
  return router;
};
