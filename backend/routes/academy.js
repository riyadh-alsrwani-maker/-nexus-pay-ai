"use strict";

const express = require("express");
const { AcademyError } = require("../services/academy");
const { AdError } = require("../services/adTeam");
const { DiaryError } = require("../services/arenaDiary");
const { marketDataEnabled, marketDisplayLicensed } = require("../services/binanceMarketData");
const { fetchCandles: fetchOkx } = require("../services/okxMarketData");

const { checkClaims } = require("../services/claimCheck");
const { SYMBOLS } = require("../services/tradingRoom");
const INTERVALS = ["4h", "1d"];
const CACHE_MS = 10 * 60_000;

const wrap = work => async (req, res, next) => {
    try { await work(req, res); }
    catch (error) {
        if (error instanceof AcademyError || error instanceof AdError || error instanceof DiaryError) return res.status(error.status).json({ message: error.message });
        next(error);
    }
};
const noStore = (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); };

function createAcademyRouters(academy, { auth = require("../security/ownerAuth"), audit = () => {}, fetchCandles = fetchOkx,
    marketEnabled = marketDataEnabled, displayLicensed = marketDisplayLicensed, room, demos = {}, auditor, ads, arena, command, paper, ownerSolana, mt5Status, storeUrl = process.env.NEXUS_ACADEMY_STORE_URL, clock = Date.now } = {}) {
    const market = new Map();
    let shop = null;
    try { const url = new URL(storeUrl); if (url.protocol === "https:") shop = url.href; } catch { /* not configured */ }

    const visitor = express.Router();
    visitor.use(noStore, (req, _res, next) => {
        req.student = academy.session(/^Bearer (\S+)$/.exec(req.get("Authorization") ?? "")?.[1]);
        next();
    });
    // Counts only: a source name and a day, nothing about the person.
    const count = (req, event) => { try { ads?.visit(req.query.from, event); } catch (error) { console.error("Visit was not counted:", error.message); } };
    visitor.get("/overview", (req, res) => { if (req.query.visit === "1") count(req, "visit"); res.json({ ...academy.overview(req.student, req.query.lang), storeUrl: shop,
        market: displayLicensed() ? { symbols: SYMBOLS, intervals: INTERVALS } : null }); });
    visitor.get("/lessons/:id", wrap(async (req, res) => { const lesson = academy.lesson(req.params.id, req.student, req.query.lang); count(req, "lesson"); res.json(lesson); }));
    visitor.post("/redeem", wrap(async (req, res) => res.json(academy.redeem(req.body?.code))));
    visitor.post("/questions", wrap(async (req, res) => res.status(202).json(academy.ask(req.student, req.body?.question))));
    visitor.get("/questions/:id", wrap(async (req, res) => res.json(academy.answer(req.student, req.params.id))));
    visitor.post("/transfers", wrap(async (req, res) => res.status(201).json(academy.openTransfer(req.body))));
    visitor.get("/transfers/:id", wrap(async (req, res) => res.json(academy.transferStatus(req.params.id))));
    visitor.post("/transfers/:id/claim", wrap(async (req, res) => res.json(academy.claimTransfer(req.params.id))));
    if (paper) {
        visitor.get("/paper", wrap(async (req, res) => res.json(await paper.view(req.student))));
        visitor.post("/paper", wrap(async (req, res) => { paper.save(req.student, req.body ?? {}); res.json(await paper.view(req.student)); }));
        visitor.post("/paper/:part/remove", wrap(async (req, res) => { paper.remove(req.student, req.params.part); res.json(await paper.view(req.student)); }));
    }
    visitor.get("/room", wrap(async (_req, res) => {
        const view = displayLicensed() ? room?.view() : null;
        if (!view) throw new AcademyError(503, "غرفة السوق الحقيقي لم تبدأ بعد.");
        res.json(view);
    }));
    visitor.get("/market", wrap(async (req, res) => {
        const { symbol, interval } = req.query;
        if (!displayLicensed()) throw new AcademyError(503, "بيانات السوق غير مفعّلة.");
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
    if (mt5Status) owner.get("/mt5-status", (_req, res) => res.json(mt5Status()));
    owner.get("/", (req, res) => res.json({ ...academy.ownerView(req.owner.id), storeUrl: shop, market: marketEnabled(), room: room?.summary() ?? null, okx: demos.okx?.view() ?? null, binance: demos.binance?.view() ?? null, audits: auditor?.list() ?? [],
        exams: Object.fromEntries(["okx", "binance"].map(id => [id, demos[id]?.exam?.(auditor?.list() ?? []) ?? null])) }));
    if (command) owner.get("/command-room", wrap(async (_req, res) => res.json({ ...command.view(), solana: ownerSolana ? await ownerSolana() : [] })));
    if (command) {
        owner.post("/command-room/halt", (req, res) => {
            const on = req.body?.halted; if (typeof on !== "boolean") return res.status(400).json({ message: "حدّد الإيقاف أو الاستئناف." });
            command.setHalted(on); audit(req.owner.id, on ? "command_room_halt" : "command_room_resume", {});
            res.json({ halted: on, message: on ? "أوقفت الصفقات الجديدة. تبقى المراكز المفتوحة تحت المراقبة." : "استؤنفت الصفقات الجديدة." });
        });
        owner.post("/command-room/run", (req, res) => { const answer = command.runNow(); if (answer.started) audit(req.owner.id, "command_room_run", {}); res.status(answer.started ? 202 : 409).json({ ...answer, message: answer.started ? "بدأت الدورة." : { off: "مصدر الأسعار غير مفعّل.", halted: "الصفقات الجديدة موقوفة. استأنفها أولًا.", running: "دورة تعمل الآن. انتظر نتيجتها.", soon: `انتهت دورة قبل قليل. جرّب بعد ${answer.minutes} دقيقة.` }[answer.reason] }); });
        owner.get("/command-room/lab", (_req, res) => res.json(require("../data/strategyLab.json")));
        owner.get("/command-room/chart/:symbol", wrap(async (req, res) => {
            let data; try { data = await command.chart(req.params.symbol); } catch (error) { throw new AcademyError(error instanceof RangeError ? 400 : 502, error instanceof RangeError ? "الأصل غير متاح." : "تعذّر جلب الشموع من OKX. حاول بعد قليل."); }
            if (!data) throw new AcademyError(503, "مصدر الأسعار غير مفعّل."); res.json(data);
        }));
    }
    if (arena) {
        owner.get("/arena", (_req, res) => res.json(arena.view()));
        owner.post("/arena/diary", wrap(async (req, res) => { arena.diary.buy(req.body); res.status(201).json({ saved: true }); }));
        owner.post("/arena/diary/:id/:step", wrap(async (req, res) => {
            const { id, step } = req.params; if (!["sell", "remove"].includes(step)) throw new AcademyError(404, "إجراء غير معروف.");
            arena.diary[step](id, req.body); res.json({ saved: true });
        }));
    }
    if (ads) {
        owner.get("/ads", (_req, res) => res.json(ads.view()));
        owner.post("/ads", wrap(async (req, res) => { const id = ads.create(req.body?.kind); audit(req.owner.id, "ad_prepared", { id: Number(id), kind: req.body?.kind ?? "any" }); res.status(201).json({ id: Number(id) }); }));
        owner.post("/ads/automatic", wrap(async (req, res) => {
            if (typeof req.body?.on !== "boolean") throw new AcademyError(400, "إجراء غير معروف.");
            ads.setAutomatic(req.body.on); audit(req.owner.id, "ad_automatic", { on: req.body.on }); res.json({ automatic: req.body.on });
        }));
        owner.post("/ads/:id/decision", wrap(async (req, res) => {
            const { pending } = ads.decide(req.params.id, req.body ?? {});
            audit(req.owner.id, req.body.approve === true ? "ad_approved" : "ad_rejected", { id: Number(req.params.id), channels: req.body.channels ?? [] });
            pending?.catch(error => console.error("Ad could not be recorded:", error.message));
            res.json({ decided: true });
        }));
        owner.post("/ads/:id/shared", wrap(async (req, res) => { ads.shared(req.params.id, req.body?.channel); res.json({ recorded: true }); }));
    }
    owner.post("/claims", wrap(async (req, res) => {
        const { text } = req.body ?? {};
        if (typeof text !== "string" || text.trim().length < 10 || text.length > 6000) throw new AcademyError(400, "الصق نصًا من 10 إلى 6000 حرف.");
        res.json(checkClaims(text));
    }));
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
    owner.post("/transfers/:id/:decision", wrap(async (req, res) => {
        const { id, decision } = req.params;
        if (!["approve", "reject"].includes(decision) || !academy.decideTransfer(req.owner.id, id, decision === "approve")) throw new AcademyError(404, "الطلب غير موجود أو حُسم من قبل.");
        audit(req.owner.id, "academy_transfer_" + decision, { id: Number(id) });
        res.json({ decided: true });
    }));
    owner.post("/demo/:exchange/:command", wrap(async (req, res) => {
        const { exchange, command } = req.params, demo = ["okx", "binance"].includes(exchange) ? demos[exchange] : null;
        if (!demo || !["pause", "resume"].includes(command)) throw new AcademyError(404, "إجراء غير معروف.");
        const paused = demo.setPaused(command === "pause");
        audit(req.owner.id, exchange + "_demo_" + command, {});
        res.json({ paused });
    }));
    owner.post("/questions", wrap(async (req, res) => res.status(202).json(academy.ownerAsk(req.owner.id, req.body?.question))));
    owner.get("/questions/:id", wrap(async (req, res) => res.json(academy.ownerAnswer(req.owner.id, req.params.id))));
    return { visitor, owner };
}

module.exports = { createAcademyRouters };
