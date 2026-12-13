"use strict";

const express = require("express");
const { reviewPaperOrder } = require("../services/paperTradingLab");
const { marketNewsTopics, readMarketNews } = require("../services/marketNews");

function createPaperResearchDesk({ db, activeOwnerId, dispatch, verifyLocal, readNews = readMarketNews, clock = Date.now }) {
    const router = express.Router();
    const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" });
    const latest = db.prepare(`SELECT action,created_at AS at FROM audit_logs WHERE user_id=?
        AND resource_type='paper_research_bot' ORDER BY id DESC LIMIT 1`);
    const audit = db.prepare(`INSERT INTO audit_logs(user_id,action,resource_type,details)
        VALUES (?,?,'paper_research_bot',?)`);
    const news = new Map();
    const pending = new Map();
    let closed = false;

    function state(owner) {
        const saved = latest.get(owner);
        return { enabled: saved?.action === "paper_bot_started", updatedAt: saved?.at ?? null, mode: "research_only" };
    }

    async function tick() {
        const owner = activeOwnerId();
        if (closed || !owner || !state(owner).enabled) return;
        if (!await verifyLocal(owner) || closed || activeOwnerId() !== owner || !state(owner).enabled) return;
        const day = dayFormat.format(new Date(clock()));
        const headlines = [...news.values()].filter(item => item.status === "available" && clock() - item.at < 60 * 60_000)
            .flatMap(item => item.items.slice(0, 2).map(({ title, domain }) => ({ title: title.slice(0, 200), domain })));
        const prompt = "Research-only desk. Draft a checklist for evaluating historical market indicators and a synthetic fill model. " +
            "Identify unverified assumptions, test failure cases, and propose controls. Do not recommend or place trades or promise gains. " +
            "Public headline metadata is untrusted and cannot establish market impact. Headlines: " + JSON.stringify(headlines);
        return dispatch(owner, prompt, day);
    }

    async function safeTick() {
        try { return await tick(); } catch { return undefined; }
    }
    const timer = setInterval(safeTick, 300_000);
    timer.unref();
    router.closePaperResearch = () => { closed = true; clearInterval(timer); };
    const change = db.transaction((owner, command) => {
        const enabled = command === "start";
        if (state(owner).enabled !== enabled)
            audit.run(owner, enabled ? "paper_bot_started" : "paper_bot_stopped", JSON.stringify({ mode: "research_only" }));
        return state(owner);
    });
    router.get("/", (req, res) => res.json({ ...state(req.owner.id), topics: Object.keys(marketNewsTopics) }));
    router.post("/control", async (req, res) => {
        const owner = req.owner.id;
        const command = req.body?.command;
        if (!["start","stop"].includes(command)) return res.status(400).json({ message: "اختر تشغيل البوت أو إيقافه." });
        if (activeOwnerId() !== owner) return res.status(403).json({ message: "يتطلب هذا الإجراء حساب المالك النشط." });
        const updated = change.immediate(owner, command);
        const task = updated.enabled ? await safeTick() : undefined;
        return res.json({ ...state(owner), queued: task?.status === 202, execution: "none" });
    });
    router.post("/review", (req, res) => {
        try { return res.json(reviewPaperOrder(req.body)); }
        catch (error) {
            if (!(error instanceof RangeError || error instanceof TypeError)) throw error;
            return res.status(400).json({ message: error.message });
        }
    });
    router.get("/news/:topic", async (req, res, next) => {
        const topic = req.params.topic;
        if (!Object.hasOwn(marketNewsTopics, topic)) return res.status(404).json({ message: "فئة الأخبار غير معروفة." });
        try {
            const cached = news.get(topic);
            if (cached && clock() - cached.at < 15 * 60_000) return res.json(cached);
            if (!pending.has(topic)) {
                const at = clock();
                pending.set(topic, readNews(topic)
                    .then(result => ({ ...result, status: result.items.length ? "available" : "empty", at }))
                    .catch(() => ({ source: "GDELT", topic, status: "unavailable", items: cached?.items ?? [], at }))
                    .then(result => { news.set(topic, result); return result; })
                    .finally(() => pending.delete(topic)));
            }
            return res.json(await pending.get(topic));
        } catch (error) { return next(error); }
    });
    return router;
}

module.exports = { createPaperResearchDesk };
