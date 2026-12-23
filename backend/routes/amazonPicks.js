"use strict";

const express = require("express");
const { AgentError } = require("../services/agentAsk");

const FIELD = { tag: "معرّف الشريك غير صحيح. شكله مثل: miracle-21", enabled: "قيمة التشغيل غير صحيحة", status: "إجراء غير معروف" };

function createAmazonPicksRouter(picks, { auth = require("../security/ownerAuth"), audit = () => {} } = {}) {
    const router = express.Router();
    router.use(auth);
    const wrap = work => (req, res, next) => {
        try { work(req, res); }
        catch (error) {
            if (error instanceof AgentError) return res.status(422).json({ message: error.message });
            if (error instanceof RangeError) return res.status(400).json({ message: FIELD[error.message] ?? "قيمة غير صحيحة" });
            next(error);
        }
    };
    router.get("/", (req, res) => res.json(picks.view(req.owner.id)));
    router.post("/settings", wrap((req, res) => {
        picks.update(req.owner.id, req.body ?? {});
        audit(req.owner.id, "amazon_settings", { enabled: req.body?.enabled, tagChanged: req.body?.tag !== undefined });
        res.json(picks.view(req.owner.id));
    }));
    router.post("/run", wrap((req, res) => {
        const view = picks.view(req.owner.id);
        if (!view.enabled || !view.gate) return res.status(409).json({ message: "فعّل البيع الآلي وقسم أمازون أولًا." });
        if (!view.ready) return res.status(503).json({ message: "اربط Claude في Railway أولًا." });
        if (!picks.start(req.owner.id)) return res.status(409).json({ message: "دورة أمازون تعمل الآن." });
        audit(req.owner.id, "amazon_run", {});
        res.status(202).json(picks.view(req.owner.id));
    }));
    router.post("/items/:id/:action", wrap((req, res) => {
        picks.setStatus(req.owner.id, req.params.id, { show: "live", hide: "hidden" }[req.params.action] ?? "");
        audit(req.owner.id, "amazon_" + req.params.action, { id: req.params.id });
        res.json(picks.view(req.owner.id));
    }));
    return router;
}

module.exports = { createAmazonPicksRouter };
