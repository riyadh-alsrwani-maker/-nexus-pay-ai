"use strict";
// Owner-only dropshipping expansion routes. Drafts only, no buying/publishing.
// Wire: app.use("/api/owner/dropshipping", require("./routes/ownerDropshipping")(ownerAuth));
const express = require("express");
const { createDropshippingExpansion } = require("../services/miracleCommerce/dropshippingExpansion");
const { createDropshipping200 } = require("../services/miracleCommerce/dropshipping200");
module.exports = function ownerDropshipping(ownerAuth) {
  const router = express.Router();
  const drop = createDropshippingExpansion();
  const drop200 = createDropshipping200();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/", (req, res) => res.json({ summary: drop.summary(), validation: drop.validate() }));
  router.get("/products", (req, res) => res.json(
    req.query.category ? drop.byCategory(req.query.category) : drop.products()));
  router.get("/ranked", (req, res) => res.json(drop.ranked().map(({ product, ...r }) => r)));
  router.get("/minute-radar", (req, res) => res.json(drop.minuteRadarCycle()));
  router.get("/products/:sku/page", (req, res) => res.json(drop.draftPage(req.params.sku)));
  router.get("/products/:sku/content", (req, res) => res.json(drop.contentPlan(req.params.sku)));
  router.get("/catalog200", (req, res) => res.json({ featuredFirst: drop200.featuredFirst, summary: drop200.summary(), validation: drop200.validate() }));
  router.get("/catalog200/products", (req, res) => res.json(req.query.category ? drop200.byCategory(req.query.category) : drop200.products()));
  router.get("/catalog200/storefront", (req, res) => res.json(drop200.storefrontOrder()));
  router.get("/catalog200/top", (req, res) => res.json(drop200.topOpportunities(20)));
  router.get("/catalog200/scout-strategies", (req, res) => res.json(drop200.scoutStrategies));
  router.get("/catalog200/minute-scout", (req, res) => res.json(drop200.minuteScoutCycle()));
  router.get("/catalog200/hourly-marketing", (req, res) => res.json(drop200.hourlyMarketingSchedule({ date: req.query.date || undefined })));
  router.get("/catalog200/products/:sku/content", (req, res) => res.json(drop200.contentPlan(req.params.sku)));
  return router;
};
