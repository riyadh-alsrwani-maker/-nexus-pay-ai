"use strict";

const express = require("express");
const ownerAuth = require("../security/ownerAuth");
const { startDiscovery } = require("../revenue");

const router = express.Router();
const getReport = startDiscovery(process.env.NEXUS_REVENUE_INPUT_DIR);

router.get("/", ownerAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(getReport());
});

module.exports = router;
