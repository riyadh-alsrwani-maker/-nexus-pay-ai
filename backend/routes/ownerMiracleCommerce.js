"use strict";
// Owner-only Miracle Commerce routes. Dry-run only: listings are prepared
// as drafts, never published to a real store from this package.
// Wire in server.js: app.use("/api/owner/miracle-commerce", require("./routes/ownerMiracleCommerce")(ownerAuth, system));
const express = require("express");
const { createMiracleCommerce } = require("../services/miracleCommerce");

module.exports = function ownerMiracleCommerce(ownerAuth, system) {
  const router = express.Router();
  const accounting = system && system.departments ? system.departments.accounting : null;
  const commerce = createMiracleCommerce({ accounting });
  if (ownerAuth) router.use(ownerAuth);
  router.get("/catalog", (req, res) => res.json(commerce.catalog()));
  router.get("/status", (req, res) => res.json(commerce.status()));
  router.get("/report", (req, res) => res.json(commerce.report()));
  router.post("/prepare-listing", (req, res) => res.json(
    commerce.prepareListing(req.body.platform, req.body.sku, { ownerApproved: !!req.body.ownerApproved })));
  router.post("/orders/record", (req, res) => res.json(commerce.recordOrder(req.body || {})));
  return router;
};
