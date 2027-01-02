"use strict";
// Owner-only Miracle Global Marketing routes. Dry-run only. Wire in
// server.js with one line, e.g.:
//   app.use("/api/owner/miracle-global-marketing", require("./routes/ownerMiracleGlobalMarketing")(ownerAuth));
const express = require("express");
const { createMiracleGlobalMarketing } = require("../services/miracleGlobalMarketing");

module.exports = function ownerMiracleGlobalMarketing(ownerAuth) {
  const router = express.Router();
  const project = createMiracleGlobalMarketing();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/status", (req, res) => res.json(project.status()));
  router.get("/launch-plans", (req, res) => res.json({ plans: project.marketing.launchPlans() }));
  router.get("/daily-report", (req, res) => res.json(project.management.dailyReport()));
  router.post("/run-routine", (req, res) => res.json(project.runRoutineAutomation()));
  router.post("/campaign-draft", (req, res) => res.json(project.marketing.campaignDraft(req.body || {})));
  router.post("/market-research", (req, res) => res.json(project.marketing.marketResearch((req.body || {}).region)));
  router.get("/it/health", (req, res) => res.json(project.it.health({ api: "up", dashboard: "up", automation: "up" })));
  router.get("/accounting/profit-loss", (req, res) => res.json(project.accounting.profitLoss()));
  router.get("/audit", (req, res) => res.json({ events: project.audit.events }));
  return router;
};
