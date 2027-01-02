"use strict";
// Owner-only ProductScout routes. Dry-run drafts for Zid, Salla and Shopify;
// never publishes to a real store from this package.
// Wire in server.js: app.use("/api/owner/product-scout", require("./routes/ownerProductScout")(ownerAuth));
const express = require("express");
const { createProductScout } = require("../services/miracleCommerce/productScout");

module.exports = function ownerProductScout(ownerAuth) {
  const router = express.Router();
  const scout = createProductScout();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/candidates", (req, res) => res.json(scout.candidates()));
  router.get("/ranked", (req, res) => res.json(scout.ranked().map(({ product, ...r }) => r)));
  router.get("/shortlist", (req, res) => res.json(scout.testShortlist().map(({ product, ...r }) => ({ ...r, name: product.name, priceSar: product.priceSar }))));
  router.get("/platforms", (req, res) => res.json(scout.platformStatus()));
  router.post("/draft-listing", (req, res) => res.json(scout.draftListing(req.body.sku)));
  router.post("/prepare-draft", (req, res) => res.json(
    scout.preparePlatformDraft(req.body.platform, req.body.sku, { ownerApproved: !!req.body.ownerApproved })));
  router.post("/marketing-plan", (req, res) => res.json(
    scout.marketingPlan(req.body.sku, { ownerApproved: !!req.body.ownerApproved })));
  return router;
};
