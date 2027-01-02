"use strict";
// Owner-only dropshipping expansion routes. Drafts only, no buying/publishing.
// Wire: app.use("/api/owner/dropshipping", require("./routes/ownerDropshipping")(ownerAuth));
const express = require("express");
const { createDropshippingExpansion } = require("../services/miracleCommerce/dropshippingExpansion");
module.exports = function ownerDropshipping(ownerAuth) {
  const router = express.Router();
  const drop = createDropshippingExpansion();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/", (req, res) => res.json({ summary: drop.summary(), validation: drop.validate() }));
  router.get("/products", (req, res) => res.json(
    req.query.category ? drop.byCategory(req.query.category) : drop.products()));
  router.get("/ranked", (req, res) => res.json(drop.ranked().map(({ product, ...r }) => r)));
  router.get("/minute-radar", (req, res) => res.json(drop.minuteRadarCycle()));
  router.get("/products/:sku/page", (req, res) => res.json(drop.draftPage(req.params.sku)));
  router.get("/products/:sku/content", (req, res) => res.json(drop.contentPlan(req.params.sku)));
  return router;
};
