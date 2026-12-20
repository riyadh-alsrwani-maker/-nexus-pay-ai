"use strict";

// Approval-only broker bridge for MetaTrader 5 (e.g. Tickmill).
// NEXUS proposes a ticket from an agent's signal on daily gold candles, the owner approves it in the portal,
// and the NexusBridge Expert Advisor running inside the owner's own MT5 terminal collects approved tickets,
// sizes them from its own equity, places them with stop loss and take profit, and reports the result.
// NEXUS never holds broker credentials and never places orders itself.

const crypto = require("node:crypto");
const { analyzeTechnicals } = require("./indicators");
const { detectRegimes } = require("./regimeHmm");
const { signalsAt, readOptions, ANALYSTS, TEAM, REGIME, WINDOW } = require("./agentBacktest");

const AGENTS = Object.freeze([TEAM, REGIME, ...Object.keys(ANALYSTS)]);
const VENUES = Object.freeze(["binance", "mt5"]);
const binance = require("./binanceTrader");
const APPROVAL_MINUTES = 30;

function bridgeConfig(env = process.env) {
    const maxRisk = Number(env.NEXUS_LIVE_MAX_RISK ?? "0.005");
    return {
        enabled: env.NEXUS_LIVE_TRADING_ENABLED === "true" && /^.{32,}$/.test(env.NEXUS_MT5_BRIDGE_TOKEN ?? ""),
        tokenHash: env.NEXUS_MT5_BRIDGE_TOKEN ? crypto.createHash("sha256").update(env.NEXUS_MT5_BRIDGE_TOKEN).digest() : null,
        symbol: /^[A-Za-z0-9._]{3,20}$/.test(env.NEXUS_MT5_SYMBOL ?? "") ? env.NEXUS_MT5_SYMBOL : "XAUUSD",
        maxRisk: Number.isFinite(maxRisk) && maxRisk > 0 && maxRisk <= 0.02 ? maxRisk : 0.005,
        maxDailyTickets: 3
    };
}

function tokenMatches(config, presented) {
    if (!config.tokenHash || typeof presented !== "string" || presented.length < 32 || presented.length > 256) return false;
    const hash = crypto.createHash("sha256").update(presented).digest();
    return crypto.timingSafeEqual(hash, config.tokenHash);
}

// The latest closed daily candle's signal for one agent, with cost-aware stop and target distances.
function proposeFromCandles(candles, agent, input = {}) {
    if (!AGENTS.includes(agent)) throw new RangeError("Unknown trading agent");
    if (!Array.isArray(candles) || candles.length < WINDOW + 1) throw new RangeError(`Need at least ${WINDOW + 1} closed candles`);
    const o = readOptions(input);
    analyzeTechnicals(candles.slice(-WINDOW)); // validates candle shape
    const i = candles.length - 1;
    const row = signalsAt(candles, i, o, detectRegimes(candles));
    const side = row.signals[agent];
    const reasonless = { agent, time: candles[i].time ?? null, regime: row.regime, hmm: row.hmm ?? null };
    if (row.veto) return { ...reasonless, trade: false, reason: "Risk manager veto: volatility above the limit" };
    if (side === 0) return { ...reasonless, trade: false, reason: agent === REGIME && row.skipped ? "HMM confidence below threshold" : "No signal on the latest closed candle" };
    const price = candles[i].close;
    const roundTripCost = price * 2 * (o.feeRate + o.slippage);
    const stopDistance = Math.max(o.atrStopMultiple * row.atr, o.costFloorMultiple * roundTripCost);
    return { ...reasonless, trade: true, side: side > 0 ? "buy" : "sell", referencePrice: price,
        stopDistance, targetDistance: stopDistance * o.rewardRisk, atr: row.atr };
}

function createBrokerBridge(db, { clock = Date.now, env = process.env, fetchImpl = globalThis.fetch } = {}) {
    // v2 adds the venue column and the 'tested' and 'closed' statuses; older tables are rebuilt with their rows.
    const existing = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='broker_tickets'").get();
    if (existing && !existing.sql.includes("venue")) db.exec("ALTER TABLE broker_tickets RENAME TO broker_tickets_v1");
    db.exec(`CREATE TABLE IF NOT EXISTS broker_tickets (
        venue TEXT NOT NULL DEFAULT 'mt5' CHECK (venue IN ('binance','mt5')),
        id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, created_at TEXT NOT NULL, agent TEXT NOT NULL,
        symbol TEXT NOT NULL, side TEXT NOT NULL CHECK (side IN ('buy','sell')),
        reference_price REAL NOT NULL, stop_distance REAL NOT NULL CHECK (stop_distance > 0),
        target_distance REAL NOT NULL CHECK (target_distance > 0), risk_fraction REAL NOT NULL CHECK (risk_fraction > 0 AND risk_fraction <= 0.02),
        status TEXT NOT NULL CHECK (status IN ('proposed','approved','rejected','expired','sent','filled','failed','tested','closed')),
        approved_at TEXT, expires_at TEXT, sent_at TEXT, result_at TEXT, broker_ticket TEXT, fill_price REAL, lots REAL, message TEXT)`);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='broker_tickets_v1'").get()) {
        db.exec(`INSERT INTO broker_tickets(id,owner_id,created_at,agent,symbol,side,reference_price,stop_distance,target_distance,risk_fraction,
            status,approved_at,expires_at,sent_at,result_at,broker_ticket,fill_price,lots,message)
            SELECT id,owner_id,created_at,agent,symbol,side,reference_price,stop_distance,target_distance,risk_fraction,
            status,approved_at,expires_at,sent_at,result_at,broker_ticket,fill_price,lots,message FROM broker_tickets_v1;
            DROP TABLE broker_tickets_v1;`);
    }
    db.exec("CREATE INDEX IF NOT EXISTS broker_tickets_owner ON broker_tickets(owner_id, created_at)");
    const binanceClient = () => binance.createBinanceClient(binance.binanceConfig(env), { fetchImpl, now: clock });
    const now = () => new Date(clock()).toISOString();
    const expire = db.prepare(`UPDATE broker_tickets SET status='expired' WHERE status IN ('proposed','approved') AND
        ((status='approved' AND expires_at < ?) OR (status='proposed' AND created_at < ?))`);
    const sweep = () => expire.run(now(), new Date(clock() - 24 * 3600_000).toISOString());

    function list(ownerId) {
        sweep();
        return db.prepare(`SELECT id,venue,created_at AS createdAt,agent,symbol,side,reference_price AS referencePrice,stop_distance AS stopDistance,
            target_distance AS targetDistance,risk_fraction AS riskFraction,status,approved_at AS approvedAt,expires_at AS expiresAt,
            sent_at AS sentAt,result_at AS resultAt,broker_ticket AS brokerTicket,fill_price AS fillPrice,lots,message
            FROM broker_tickets WHERE owner_id=? ORDER BY created_at DESC LIMIT 50`).all(ownerId);
    }

    function status(ownerId) {
        const config = bridgeConfig(env);
        const b = binance.binanceConfig(env);
        return { enabled: config.enabled, symbol: config.symbol, maxRisk: config.maxRisk, approvalMinutes: APPROVAL_MINUTES,
            agents: AGENTS, venues: VENUES,
            binance: { enabled: b.enabled, dryRun: b.dryRun, symbol: b.symbol, maxNotional: b.maxNotional, testnet: b.baseUrl.includes("testnet") },
            tickets: list(ownerId) };
    }

    // Filled Binance tickets close when their OCO finishes (stop or target).
    async function sync(ownerId) {
        const config = binance.binanceConfig(env);
        if (!config.enabled || config.dryRun) return status(ownerId);
        const open = db.prepare("SELECT id,broker_ticket FROM broker_tickets WHERE owner_id=? AND venue='binance' AND status='filled'").all(ownerId);
        for (const t of open) {
            try {
                if (await binance.protectionClosed(t.broker_ticket, config, binanceClient())) {
                    db.prepare("UPDATE broker_tickets SET status='closed', result_at=? WHERE id=?").run(now(), t.id);
                }
            } catch { /* keep as filled; retried on the next refresh */ }
        }
        return status(ownerId);
    }

    function propose(ownerId, proposal, venue = "mt5") {
        if (!VENUES.includes(venue)) throw new RangeError("Unknown venue");
        const config = bridgeConfig(env);
        if (!proposal.trade) return { created: false, proposal };
        if (venue === "binance" && proposal.side === "sell") {
            return { created: false, proposal: { ...proposal, trade: false, reason: "Sell signal: a spot account cannot sell short, so no Binance trade" } };
        }
        const symbol = venue === "binance" ? binance.binanceConfig(env).symbol : config.symbol;
        sweep();
        const today = now().slice(0, 10);
        const count = db.prepare("SELECT COUNT(*) AS n FROM broker_tickets WHERE owner_id=? AND substr(created_at,1,10)=?").get(ownerId, today).n;
        if (count >= config.maxDailyTickets) throw new RangeError("Daily ticket limit reached");
        const open = db.prepare(`SELECT COUNT(*) AS n FROM broker_tickets WHERE owner_id=? AND
            (status IN ('proposed','approved','sent') OR (venue='binance' AND status='filled'))`).get(ownerId).n;
        if (open > 0) throw new RangeError("Resolve the open ticket first");
        const id = crypto.randomUUID();
        db.prepare(`INSERT INTO broker_tickets(id,venue,owner_id,created_at,agent,symbol,side,reference_price,stop_distance,target_distance,risk_fraction,status)
            VALUES (?,?,?,?,?,?,?,?,?,?,?, 'proposed')`).run(id, venue, ownerId, now(), proposal.agent, symbol, proposal.side,
            proposal.referencePrice, proposal.stopDistance, proposal.targetDistance, config.maxRisk);
        return { created: true, proposal, ticket: list(ownerId).find(t => t.id === id) };
    }

    async function decide(ownerId, id, decision, confirm) {
        sweep();
        const ticket = db.prepare("SELECT status,venue FROM broker_tickets WHERE id=? AND owner_id=?").get(id, ownerId);
        if (!ticket) return null;
        if (ticket.status !== "proposed") throw new RangeError("Only a proposed ticket can be decided");
        if (decision === "approve") {
            if (confirm !== "APPROVE") throw new RangeError("Type APPROVE to confirm a real-money order");
            db.prepare("UPDATE broker_tickets SET status='approved', approved_at=?, expires_at=? WHERE id=?")
                .run(now(), new Date(clock() + APPROVAL_MINUTES * 60_000).toISOString(), id);
            if (ticket.venue === "binance") await executeOnBinance(id);
        } else {
            db.prepare("UPDATE broker_tickets SET status='rejected', result_at=? WHERE id=?").run(now(), id);
        }
        return list(ownerId).find(t => t.id === id);
    }

    async function executeOnBinance(id) {
        const config = binance.binanceConfig(env);
        const record = (status, fields = {}) => db.prepare(`UPDATE broker_tickets SET status=?, sent_at=COALESCE(sent_at,?), result_at=?,
            broker_ticket=?, fill_price=?, lots=?, message=? WHERE id=?`).run(status, now(), now(), fields.brokerTicket ?? null,
            fields.fillPrice ?? null, fields.lots ?? null, String(fields.message ?? "").slice(0, 200) || null, id);
        if (!config.enabled) return record("failed", { message: "Binance trading is not configured (keys or NEXUS_LIVE_TRADING_ENABLED)" });
        const row = db.prepare(`SELECT side,reference_price AS referencePrice,stop_distance AS stopDistance,target_distance AS targetDistance,
            risk_fraction AS riskFraction FROM broker_tickets WHERE id=?`).get(id);
        db.prepare("UPDATE broker_tickets SET status='sent', sent_at=? WHERE id=?").run(now(), id);
        try {
            const result = await binance.executeTicket(row, config, binanceClient());
            record(result.status, result);
        } catch (error) {
            record("failed", { message: error instanceof binance.BinanceError ? error.message : "Execution error" });
        }
    }

    // Bridge side (MT5 Expert Advisor). Plain-text lines keep MQL5 parsing trivial.
    function nextForBridge() {
        sweep();
        const rows = db.prepare(`SELECT id,side,stop_distance,target_distance,risk_fraction,expires_at FROM broker_tickets
            WHERE status='approved' AND venue='mt5' ORDER BY approved_at LIMIT 1`).all();
        const mark = db.prepare("UPDATE broker_tickets SET status='sent', sent_at=? WHERE id=? AND status='approved'");
        return rows.filter(r => mark.run(now(), r.id).changes === 1)
            .map(r => [r.id, r.side, r.stop_distance.toFixed(2), r.target_distance.toFixed(2), r.risk_fraction.toFixed(4), r.expires_at].join("|"));
    }

    function reportFromBridge(body) {
        const id = typeof body?.id === "string" ? body.id : "";
        const result = body?.status;
        if (!/^[0-9a-f-]{36}$/.test(id) || !["filled", "failed"].includes(result)) throw new RangeError("Invalid result");
        const number = (v, max) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? n : null; };
        const changes = db.prepare(`UPDATE broker_tickets SET status=?, result_at=?, broker_ticket=?, fill_price=?, lots=?, message=?
            WHERE id=? AND status='sent'`).run(result, now(), String(body.brokerTicket ?? "").slice(0, 40) || null,
            number(body.fillPrice, 1e7), number(body.lots, 100), String(body.message ?? "").slice(0, 200) || null, id).changes;
        if (!changes) throw new RangeError("Ticket is not awaiting a result");
    }

    return { status, sync, propose, decide, nextForBridge, reportFromBridge, config: () => bridgeConfig(env) };
}

module.exports = { createBrokerBridge, proposeFromCandles, bridgeConfig, tokenMatches, AGENTS, VENUES };
