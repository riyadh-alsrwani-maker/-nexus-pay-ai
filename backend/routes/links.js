"use strict";

const express = require("express");
const { LinkError } = require("../services/linkTracker");

function createLinkRouters(tracker, { auth = require("../security/ownerAuth"), audit = () => {} } = {}) {
    const owner = express.Router(), visitor = express.Router();
    owner.use(auth);
    const wrap = work => (req, res, next) => {
        try { work(req, res); }
        catch (error) { if (error instanceof LinkError) return res.status(error.status).json({ message: error.message }); next(error); }
    };
    owner.get("/", (_req, res) => res.json(tracker.view()));
    owner.post("/", wrap((req, res) => {
        const code = tracker.create(req.body ?? {});
        audit(req.owner.id, "link_created", { code });
        res.status(201).json({ code });
    }));
    owner.post("/:code/archive", wrap((req, res) => {
        tracker.archive(req.params.code, req.body?.archived);
        audit(req.owner.id, "link_archived", { code: req.params.code, archived: req.body?.archived === true });
        res.json({ ok: true });
    }));
    // The public short link. HEAD requests are previews, so they are not counted.
    visitor.get("/:code", (req, res, next) => {
        const target = tracker.open(req.params.code, { agent: req.get("User-Agent"), count: req.method === "GET" });
        if (!target) return next();
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Robots-Tag", "noindex");
        res.redirect(302, target);
    });
    return { owner, visitor };
}
module.exports = { createLinkRouters };
