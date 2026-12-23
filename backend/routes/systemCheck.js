"use strict";

const express = require("express");

function createSystemCheckRouter(systemCheck, { auth = require("../security/ownerAuth") } = {}) {
    const router = express.Router();
    router.use(auth);
    router.post("/", async (req, res, next) => {
        try { res.setHeader("Cache-Control", "no-store"); res.json(await systemCheck.run(req.owner.id)); }
        catch (error) { next(error); }
    });
    return router;
}
module.exports = { createSystemCheckRouter };
