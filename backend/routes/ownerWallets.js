"use strict";

const express = require("express");
const ownerAuth = require("../security/ownerAuth");
const { listWallets } = require("../services/ownerWallets");

const router = express.Router();

router.get("/", ownerAuth, (req, res) => {
    try {
        return res.json({ success: true, wallets: listWallets() });
    } catch {
        return res.status(503).json({ success: false, message: "Wallet registry unavailable" });
    }
});

module.exports = router;
