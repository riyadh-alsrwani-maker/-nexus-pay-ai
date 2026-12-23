"use strict";

const express = require("express");
const { CeoError } = require("../services/ceo");

function createCeoRouter(ceo, { auth = require("../security/ownerAuth"), audit = () => {} } = {}) {
    const router = express.Router();
    router.use(auth);
    const wrap = work => async (req, res, next) => {
        try { await work(req, res); }
        catch (error) { if (error instanceof CeoError) return res.status(error.status).json({ message: error.message }); next(error); }
    };
    router.get("/", (req, res) => { res.setHeader("Cache-Control", "no-store"); res.json(ceo.view(req.owner.id)); });
    router.get("/skills", (_req, res) => res.json(ceo.library));
    router.post("/messages", wrap(async (req, res) => {
        const id = ceo.ask(req.owner.id, req.body?.text);
        audit(req.owner.id, "ceo_message", { id });
        res.status(202).json(ceo.view(req.owner.id));
    }));
    router.post("/stop", wrap(async (req, res) => {
        if (ceo.stop(req.owner.id)) audit(req.owner.id, "ceo_stop", {});
        res.json(ceo.view(req.owner.id));
    }));
    router.post("/turns/:id/actions/:index", wrap(async (req, res) => {
        const approve = req.body?.approve === true;
        audit(req.owner.id, approve ? "ceo_action_approved" : "ceo_action_rejected", { turn: req.params.id, action: req.params.index });
        await ceo.decide(req.owner.id, req.params.id, req.params.index, approve);
        res.json(ceo.view(req.owner.id));
    }));
    return router;
}
module.exports = { createCeoRouter };
