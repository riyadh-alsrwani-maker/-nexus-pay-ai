"use strict";
// Owner-only global languages routes. Draft/localization only, no publishing.
// Wire: app.use("/api/owner/languages", require("./routes/ownerLanguages")(ownerAuth));
const express = require("express");
const { createLanguages } = require("../services/miracleMarketing/languages");
module.exports = function ownerLanguages(ownerAuth) {
  const router = express.Router();
  const langs = createLanguages();
  if (ownerAuth) router.use(ownerAuth);
  router.get("/", (req, res) => res.json(langs.languages()));
  router.get("/calendar", (req, res) => res.json(langs.calendar(14)));
  router.post("/localize", (req, res) => res.json(langs.localize(req.body || {})));
  router.post("/check-claims", (req, res) => res.json(langs.checkClaims((req.body || {}).text)));
  return router;
};
