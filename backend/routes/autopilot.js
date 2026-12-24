"use strict";

const express = require("express");
const { CycleError } = require("../services/autopilot");

const demand = require("../data/demandProducts.json");
const study = require("../services/marketStudy");

function createAutopilotRouter(autopilot, { auth = require("../security/ownerAuth"), audit = () => {} } = {}) {
    const router = express.Router();
    router.use(auth);
    const wrap = work => async (req, res, next) => {
        try { await work(req, res); }
        catch (error) {
            if (error instanceof CycleError) return res.status(422).json({ message: error.message });
            if (error instanceof RangeError) return res.status(400).json({ message: "قيمة غير صحيحة في الإعدادات (" + error.message + ")" });
            next(error);
        }
    };
    router.get("/", (req, res) => res.json(autopilot.view(req.owner.id)));
    router.get("/study", (req, res) => res.json(study.view(autopilot.settings(req.owner.id))));
    router.get("/demand", (_req, res) => res.json(demand));
    router.post("/settings", wrap(async (req, res) => {
        const s = autopilot.update(req.owner.id, req.body ?? {});
        audit(req.owner.id, "autopilot_settings", { enabled: s.enabled, mode: s.mode, stores: s.stores });
        res.json(autopilot.view(req.owner.id));
    }));
    router.post("/import", wrap(async (req, res) => {
        const { rows, permission } = req.body ?? {};
        if (permission !== true) return res.status(400).json({ message: "أكّد أن المورد يسمح لك ببيع منتجاته واستخدام صورها." });
        if (!Array.isArray(rows) || !rows.length || rows.length > 50) return res.status(400).json({ message: "أرسل من 1 إلى 50 منتجًا في الدفعة." });
        const result = autopilot.importRows(req.owner.id, rows);
        audit(req.owner.id, "autopilot_import", { saved: result.saved });
        if (result.saved) await autopilot.protect(req.owner.id);
        res.json(result);
    }));
    router.post("/run", wrap(async (req, res) => {
        const view = autopilot.view(req.owner.id);
        if (!view.settings.enabled) return res.status(409).json({ message: "فعّل النظام أولًا." });
        if (!view.ready) return res.status(503).json({ message: "اربط Claude في Railway أولًا. البحث الحي يحتاجه." });
        if (!autopilot.start(req.owner.id)) return res.status(409).json({ message: "الدورة تعمل الآن." });
        audit(req.owner.id, "autopilot_run", {});
        res.status(202).json({ started: true });
    }));
    router.post("/items/:id/:action", wrap(async (req, res) => {
        const { id, action } = req.params;
        if (!["publish", "draft", "hide"].includes(action)) return res.status(404).json({ message: "إجراء غير معروف" });
        if (action === "hide") await autopilot.hideItem(req.owner.id, id); else await autopilot.listItem(req.owner.id, id, action === "publish");
        audit(req.owner.id, "autopilot_" + action, { id });
        res.json(autopilot.view(req.owner.id));
    }));
    return router;
}
module.exports = { createAutopilotRouter };
