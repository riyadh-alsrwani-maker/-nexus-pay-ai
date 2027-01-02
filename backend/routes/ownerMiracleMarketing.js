"use strict";
// Owner-only Miracle Marketing routes. Dry-run: nothing is published here.
// Wire in server.js with one line, e.g.:
//   app.use("/api/owner/miracle-marketing", require("./routes/ownerMiracleMarketing")(ownerAuth));
const express = require("express");
const { createMiracleMarketing } = require("../services/miracleMarketing");

module.exports = function ownerMiracleMarketing(ownerAuth) {
  const router = express.Router();
  const system = createMiracleMarketing({ ownerApprovalRequired: true });
  if (ownerAuth) router.use(ownerAuth);
  router.get("/status", (req, res) => res.json(system.status()));
  router.post("/campaign", (req, res) => res.json(system.generateCampaign(req.body.topic || "Miracle", req.body.count || 5)));
  router.post("/series", (req, res) => res.json(system.createSeries(req.body.premise || "قصة Miracle", req.body.episodes || 5)));
  router.post("/approve", (req, res) => res.json(system.approve(req.body.id)));
  router.post("/schedule", (req, res) => res.json(system.schedule(req.body.id, req.body.platform, req.body.day)));
  router.get("/audit", (req, res) => res.json(system.auditLog()));
  return router;
};
