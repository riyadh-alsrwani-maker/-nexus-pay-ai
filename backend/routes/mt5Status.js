"use strict";

const { study, context } = require("../services/mt5Research");
const express = require("express");
const { timingSafeEqual } = require("node:crypto");

function createMt5Status({ token = process.env.NEXUS_MT5_READ_TOKEN, expectedAccount = process.env.NEXUS_MT5_ACCOUNT_ID, expectedServer = process.env.NEXUS_MT5_SERVER, ledgerPath = ":memory:", clock = Date.now } = {}) {
    const router = express.Router();
    const validToken = /^[a-f0-9]{64}$/i;
    const configured = typeof token === "string" && validToken.test(token) &&
        typeof expectedAccount === "string" && /^[1-9][0-9]{0,18}$/.test(expectedAccount) &&
        typeof expectedServer === "string" && /^[A-Za-z0-9][A-Za-z0-9 ._#-]{0,95}$/.test(expectedServer);
    let latest = null, record, ledger, closed = false;
    const { analyzeMt5 } = require("../services/mt5Analysis");
    const { createMt5Risk } = require("../services/mt5Risk");
    const Database = require("better-sqlite3");
    function openLedger() {
        const db = ledger = new Database(ledgerPath);
        const check = createMt5Risk(db);
        db.exec(`CREATE TABLE IF NOT EXISTS mt5_hourly (
            symbol TEXT NOT NULL, bar INTEGER NOT NULL, observed INTEGER NOT NULL,
            signals TEXT NOT NULL, PRIMARY KEY(symbol, bar)
        ) STRICT`);
        const write = db.prepare("INSERT OR IGNORE INTO mt5_hourly VALUES(?,?,?,?)");
        const prune = db.prepare("DELETE FROM mt5_hourly WHERE observed < ?");
        const recent = db.prepare("SELECT bar, signals FROM mt5_hourly WHERE symbol=? ORDER BY bar DESC LIMIT 5");
        return db.transaction((sample, symbol, analysis, barTime, now) => {
            const risk = check(sample);
            if (!risk.halted && analysis) {
                write.run(symbol, barTime, now, JSON.stringify(analysis));
                prune.run(now - 30*86400);
            }
            const history = recent.all(symbol).map(row => ({ bar:row.bar, ...JSON.parse(row.signals) }));
            return { risk, history };
        }).immediate;
    }

    router.post("/heartbeat", (req, res) => {
        res.set("Cache-Control", "no-store");
        if (!configured || closed) return res.sendStatus(503);
        const supplied = /^Bearer ([a-f0-9]{64})$/i.exec(req.get("Authorization") ?? "")?.[1];
        if (!supplied || !timingSafeEqual(Buffer.from(supplied, "hex"), Buffer.from(token, "hex"))) {
            return res.sendStatus(401);
        }
        const { server, symbol, accountMode, terminalConnected } = req.body ?? {};
        if (server !== expectedServer ||
            typeof symbol !== "string" || !/^[A-Za-z0-9._#-]{1,32}$/.test(symbol) ||
            !["real", "demo", "contest"].includes(accountMode) || typeof terminalConnected !== "boolean") {
            return res.status(400).json({ message: "Invalid MT5 heartbeat" });
        }
        const { accountId, equity, sentAt, quote, candles } = req.body;
        if (accountId !== expectedAccount) return res.sendStatus(409);
        const receivedAt = clock(), now = Math.floor(receivedAt / 1000);
        if (!Number.isSafeInteger(sentAt) || sentAt > now + 5 || sentAt < now - 90 ||
            Math.floor(sentAt / 86400) !== Math.floor(now / 86400)) return res.sendStatus(400);
        let analysis;
        if (quote !== undefined && (!Number.isFinite(quote?.bid) || !Number.isFinite(quote?.ask) ||
            quote.bid <= 0 || quote.ask < quote.bid || !Number.isSafeInteger(quote.time) ||
            quote.time <= 0 || quote.time > sentAt + 5)) return res.sendStatus(400);
        if (candles !== undefined) {
            try {
                analysis = analyzeMt5(candles);
                if (candles.some((bar,i) => i && bar.time - candles[i-1].time < 3600) ||
                    candles.at(-1).time + 3600 > Math.min(sentAt, now)) return res.sendStatus(400);
            } catch { return res.sendStatus(400); }
        }
        try {
            record ??= openLedger();
            const barTime = candles?.at(-1).time;
            const valid = terminalConnected && quote && now - quote.time <= 90 && now - barTime < 7200;
            const { risk, history } = record({ server, accountMode, accountId, sentAt, equity, terminalConnected },
                symbol, valid ? analysis : null, barTime, now);
            let research;
            if (valid && !risk.halted) {
                try { research = { ...study(candles, quote), ...context(req.body.researchContext, symbol, now) }; }
                catch { console.warn("MT5 research unavailable"); }
            }
            latest = { contextAt: Number.isSafeInteger(req.body.researchContext?.time) ? req.body.researchContext.time : 0, research, server, symbol, accountMode, terminalConnected, receivedAt, risk,
                quote: quote && { bid: quote.bid, ask: quote.ask, time: quote.time },
                analysis, barTime, history };
        } catch (err) {
            if (err.code === "MT5_INVALID") return res.sendStatus(400);
            if (["MT5_ACCOUNT_MISMATCH","MT5_REPLAY"].includes(err.code)) return res.sendStatus(409);
            latest = null;
            return res.sendStatus(503);
        }
        return res.sendStatus(204);
    });

    return {
        router,
        close() { closed = true; ledger?.close(); },
        view() {
            const status = !configured ? "disabled" : !latest ? "waiting"
                : clock() - latest.receivedAt >= 180_000 ? "stale"
                    : latest.terminalConnected ? "connected" : "broker_disconnected";
            if (!latest) return { status };
            const { quote, analysis, barTime, research, contextAt, ...base } = latest;
            const now = clock() / 1000;
            const visibleStudy = research && now - contextAt > 90 ? { ...research, ...context() } : research;
            const fresh = status === "connected" && quote && now - quote.time <= 90;
            return { status, ...base, executionEnabled: false,
                ...(fresh ? { quote } : {}),
                ...(fresh && analysis && now - barTime < 7200 && !base.risk.halted ? { analysis, barTime, research: visibleStudy } : {}) };
        }
    };
}

module.exports = { createMt5Status };
