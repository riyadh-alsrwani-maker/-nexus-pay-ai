"use strict";

const express = require("express");
const ownerAuth = require("../security/ownerAuth");

const router = express.Router();

// Protected owner dashboard endpoint
router.get("/", ownerAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");

    res.status(200).json({
        success: true,
        message: "Owner authentication successful",
        owner: {
            id: req.owner.id,
            email: req.owner.email
        }
    });
});

module.exports = router;
