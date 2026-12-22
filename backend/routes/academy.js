"use strict";

const express = require("express");
const { AcademyError } = require("../services/academy");
const { fetchKlines, marketDataEnabled } = require("../services/binanceMarketData");

const SYMBOLS = Object.freeze({ PAXGUSDT: "الذهب (رمز PAXG)", BTCUSDT: "بيتكوين", ETHUSDT: "إيثيريوم" });
const INTERVALS = ["4h", "1d"];
const CACHE_MS = 10 * 60_000;

const wrap = work => async (req, res, next) => {
    try { await work(req, res); }
    catch (error) {
        if (error instanceof AcademyError) return res.status(error.status).json({ message: error.message });
        next(error);
    }
};
const noStore = (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); };

function createAcademyRouters(academy, { auth = require("../security/ownerAuth"), audit = () => {}, fetchCandles = fetchKlines,
    marketEnabled = marketDataEnabled, storeUrl = process.env.NEXUS_ACADEMY_STORE_URL, clock = Date.now } = {}) {
    const market = new Map();
    let shop = null;
    try { const url = new URL(storeUrl); if (url.protocol === "https:") shop = url.href; } catch { /* not configured */ }

    const visitor = express.Router();
    visitor.use(noStore, (req, _res, next) => {
        req.student = academy.session(/^Bearer (\S+)$/.exec(req.get("Authorization") ?? "")?.[1]);
        next();
    });
    visitor.get("/overview", (req, res) => res.json({ ...academy.overview(req.student), storeUrl: shop,
        market: marketEnabled() ? { symbols: SYMBOLS, intervals: INTERVALS } : null }));
    visitor.get("/lessons/:id", wrap(async (req, res) => res.json(academy.lesson(req.params.id, req.student))));
    visitor.post("/redeem", wrap(async (req, res) => res.json(academy.redeem(req.body?.code))));
    visitor.post("/questions", wrap(async (req, res) => res.status(202).json(academy.ask(req.student, req.body?.question))));
    visitor.get("/questions/:id", wrap(async (req, res) => res.json(academy.answer(req.student, req.params.id))));
    visitor.get("/market", wrap(async (req, res) => {
        const { symbol, interval } = req.query;
        if (!marketEnabled()) throw new AcademyError(503, "بيانات السوق غير مفعّلة.");
        if (typeof symbol !== "string" || !Object.hasOwn(SYMBOLS, symbol) || !INTERVALS.includes(interval)) throw new AcademyError(400, "الأصل أو الإطار الزمني غير متاح.");
        const key = symbol + interval;
        const cached = market.get(key);
        if (!cached || clock() - cached.at > CACHE_MS) {
            const at = clock();
            const pending = fetchCandles({ symbol, interval, limit: 500 });
            market.set(key, { at, pending });
            pending.catch(() => market.delete(key));
        }
        let data;
        try { data = await market.get(key).pending; }
        catch { throw new AcademyError(502, "تعذّر جلب بيانات السوق. جرّب بعد قليل."); }
        res.json(data);
    }));

    const owner = express.Router();
    owner.use(auth, noStore);
    owner.get("/", (req, res) => res.json({ ...academy.ownerView(req.owner.id), storeUrl: shop, market: marketEnabled() }));
    owner.post("/codes", wrap(async (req, res) => {
        const codes = academy.issue(req.owner.id, req.body ?? {});
        audit(req.owner.id, "academy_codes_issued", { plan: req.body.plan, days: req.body.days, count: codes.length });
        res.status(201).json({ codes });
    }));
    owner.post("/codes/:id/revoke", wrap(async (req, res) => {
        if (!academy.revoke(req.owner.id, req.params.id)) throw new AcademyError(404, "الرمز غير موجود أو أُلغي من قبل.");
        audit(req.owner.id, "academy_code_revoked", { id: Number(req.params.id) });
        res.json({ revoked: true });
    }));
    owner.post("/questions", wrap(async (req, res) => res.status(202).json(academy.ownerAsk(req.owner.id, req.body?.question))));
    owner.get("/questions/:id", wrap(async (req, res) => res.json(academy.ownerAnswer(req.owner.id, req.params.id))));
    return { visitor, owner };
}

module.exports = { createAcademyRouters };
