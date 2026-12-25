"use strict";

const express = require("express");

function createPurchasesRouter(buyer, { auth = require("../security/ownerAuth"), audit = () => {} } = {}) {
    const router = express.Router(); router.use(auth);
    router.get("/", (req, res) => res.json(buyer.view(req.owner.id)));
    router.post("/settings", (req, res, next) => {
        try {
            const { enabled, perOrder, perDay } = buyer.update(req.owner.id, req.body ?? {});
            audit(req.owner.id, "purchase_settings", { enabled, perOrder, perDay });
            res.json(buyer.view(req.owner.id));
        } catch (error) {
            if (error instanceof RangeError) return res.status(400).json({ message: "حد الطلب من 10 إلى 2000 ريال، والحد اليومي لا يقل عن حد الطلب ولا يزيد على 10000." });
            next(error);
        }
    });
    router.post("/rehearse", (req, res) => {
        const view = buyer.view(req.owner.id);
        if (!view.configured.cj) return res.status(503).json({ message: "اربط CJ في Railway أولًا." });
        if (view.busy) return res.status(409).json({ message: "الشراء الآلي يعمل الآن. جرّب بعد دقيقة." });
        audit(req.owner.id, "purchase_rehearsal", {});
        buyer.rehearse(req.owner.id).catch(error => console.error("Purchase rehearsal failed:", error?.message));
        res.status(202).json(buyer.view(req.owner.id));
    });
    return router;
}
module.exports = { createPurchasesRouter };
