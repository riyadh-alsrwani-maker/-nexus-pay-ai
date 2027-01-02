"use strict";
// Owner-only Live Sales routes. Mount example (one line in server.js):
// app.use("/api/owner/live-sales", require("./routes/ownerLiveSales")(ownerAuth));
const express = require("express");
const { LiveSalesCenter } = require("../services/miracleCommerce/liveSales");
const { createGrowthAgents, LAUNCH_PLAN } = require("../services/miracleCommerce/growthAgents");
module.exports = function ownerLiveSales(ownerAuth) {
  const router = express.Router();
  const center = new LiveSalesCenter();
  const growth = createGrowthAgents();
  router.use(ownerAuth);
  router.get("/snapshot", (req,res)=>res.json(center.snapshot()));
  router.post("/demo-seed", (req,res)=>res.json(center.seedDemo()));
  router.get("/growth-plan", (req,res)=>res.json({ plan:growth.dailyPlan(center.snapshot()), launch:LAUNCH_PLAN }));
  return router;
};
