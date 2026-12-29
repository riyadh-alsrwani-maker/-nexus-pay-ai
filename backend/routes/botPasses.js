"use strict";

const express = require("express");
const rateLimit = require("express-rate-limit");
const { PassError } = require("../services/botPasses");

const handle = work => (req, res, next) => {
    try { work(req, res); }
    catch (error) {
        if (error instanceof PassError) return res.status(error.status).json({ message: error.message });
        next(error);
    }
};
const noStore = (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); };
function httpsUrl(value) {
    try { const url = new URL(value); return url.protocol === "https:" ? url.href : null; } catch { return null; }
}

// visitor: the customer's page. The code travels in the body, never in an address. owner: behind the owner's session.
function createBotPassRouters(passes, { auth = require("../security/ownerAuth"), audit = () => {}, storeUrls = {} } = {}) {
    const visitor = express.Router();
    visitor.use(noStore);
    const atMost = limit => rateLimit({ windowMs: 15 * 60_000, limit, standardHeaders: "draft-7", legacyHeaders: false, message: { message: "محاولات كثيرة. انتظر دقائق ثم حاول." } });
    visitor.get("/overview", atMost(200), (_req, res) => {
        const { plans, ...rest } = passes.overview();
        res.json({ ...rest, plans: plans.map(plan => ({ ...plan, storeUrl: httpsUrl(storeUrls[plan.id]) })) });
    });
    // The page asks for the status every minute, so it has its own, higher limit.
    visitor.post("/activate", atMost(40), handle((req, res) => res.json(passes.activate(req.body ?? {}))));
    visitor.post("/size", atMost(40), handle((req, res) => res.json(passes.resize(req.body ?? {}))));
    visitor.post("/status", atMost(200), handle((req, res) => res.json(passes.status(req.body?.code))));

    const owner = express.Router();
    owner.use(auth, noStore);
    owner.get("/", (req, res) => res.json(passes.ownerView(req.owner.id)));
    owner.post("/", handle((req, res) => {
        const codes = passes.issue(req.owner.id, req.body ?? {});
        audit(req.owner.id, "bot_passes_issued", { plan: req.body.plan, count: codes.length });
        res.status(201).json({ codes });
    }));
    owner.post("/:id/revoke", handle((req, res) => {
        if (!passes.revoke(req.owner.id, req.params.id)) throw new PassError(404, "الاشتراك غير موجود أو أُلغي من قبل.");
        audit(req.owner.id, "bot_pass_revoked", { id: Number(req.params.id) });
        res.json({ revoked: true });
    }));
    owner.post("/:id/settle", handle((req, res) => {
        if (!passes.settle(req.owner.id, req.params.id)) throw new PassError(404, "لا يوجد أمر معلّق في هذا الاشتراك.");
        audit(req.owner.id, "bot_pass_order_settled", { id: Number(req.params.id) });
        res.json({ settled: true });
    }));
    return { visitor, owner };
}

module.exports = { createBotPassRouters };
