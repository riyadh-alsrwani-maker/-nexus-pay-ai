"use strict";
// Owner-only Minute Radar routes. Dry-run opportunity board; no purchase,
// publishing or ads from this package.
// Wire in server.js: app.use("/api/owner/minute-radar", require("./routes/ownerMinuteRadar")(ownerAuth));
const express = require("express");
const { createMinuteRadar } = require("../services/miracleCommerce/minuteRadar");
module.exports = function ownerMinuteRadar(ownerAuth) {
  const router = express.Router(); const radar = createMinuteRadar();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/board", (req,res)=>res.json(radar.board()));
  router.get("/report", (req,res)=>res.json(radar.report()));
  router.post("/cycle", (req,res)=>res.json(radar.cycle(req.body||{})));
  return router;
};
