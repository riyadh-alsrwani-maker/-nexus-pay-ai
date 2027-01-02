"use strict";
// Owner-only complete global marketing routes. Draft/gated only.
// Wire: app.use("/api/owner/global-marketing", require("./routes/ownerGlobalMarketing")(ownerAuth));
const express = require("express");
const { createGlobalMarketing } = require("../services/miracleMarketing/globalMarketing");
const { botPage, allBotPages } = require("../services/miracleMarketing/botLocalization");
module.exports = function ownerGlobalMarketing(ownerAuth) {
  const router = express.Router();
  const gm = createGlobalMarketing();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/", (req, res) => res.json(gm.summary()));
  router.get("/markets", (req, res) => res.json(gm.markets()));
  router.get("/calendar", (req, res) => res.json(gm.calendar(14)));
  router.post("/plan", (req, res) => res.json(gm.plan(req.body || {})));
  router.get("/bot-pages", (req, res) => res.json(allBotPages()));
  router.post("/bot-page", (req, res) => res.json(botPage(req.body || {})));
  return router;
};
