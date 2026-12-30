"use strict";

const { isHighRisk } = require("./mt5HighRisk");

// Order queue between the AI trading desk and a MetaTrader 5 Expert Advisor.
//
// The server never holds broker credentials and never talks to the broker. It
// keeps a queue of proposed orders; the owner approves each one; the EA, running
// inside the owner's own MT5 terminal, pulls approved orders and reports results.
//
// Safety properties enforced here, not in the UI:
//  - execution starts HALTED and stays halted until the owner turns it on
//  - every order needs a stop loss on the correct side, and a volume under the cap
//  - an order reaches the EA at most once (no automatic redelivery)
//  - the EA's declared account type (demo/live) must equal the configured mode
//  - approvals and dispatch stop when the day's realised loss reaches the limit
//  - orders expire, and every state change is written to an audit trail

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
function normalizeSymbol(value, symbols) {
    if (!symbols.includes(value)) throw new RangeError("This bridge only supports " + symbols.join(", "));
    return value;
}

const minimumConsensusStrength = 0.2;
const rewardToRisk = 2;
const signatureWindowMs = 60000;
const minimumSecretLength = 32;

class ExecutionError extends Error {
    constructor(message, status = 409) {
        super(message);
        this.name = "ExecutionError";
        this.status = status;
    }
}

function numberFrom(env, name, fallback, low, high) {
    const raw = env[name];
    if (raw === undefined || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < low || value > high) throw new RangeError(name + " must be a number from " + low + " to " + high);
    return value;
}

function loadLimits(env = process.env) {
    const mode = env.NEXUS_EXECUTION_MODE ?? "demo";
    if (mode !== "demo" && mode !== "live") throw new RangeError("NEXUS_EXECUTION_MODE must be demo or live");
    return {
        mode,
        maxLots: numberFrom(env, "NEXUS_EXECUTION_MAX_LOTS", 0.01, 0.01, 100),
        maxPending: numberFrom(env, "NEXUS_EXECUTION_MAX_PENDING", 5, 1, 50),
        maxDailyLoss: numberFrom(env, "NEXUS_EXECUTION_MAX_DAILY_LOSS", 10, 0.01, 1e9),
        ttlMinutes: numberFrom(env, "NEXUS_EXECUTION_TTL_MINUTES", 15, 1, 1440)
    };
}

const iso = ms => new Date(ms).toISOString();
const startOfUtcDay = ms => iso(Math.floor(ms / 86400000) * 86400000);
const price = value => Number.isFinite(value) && value > 0 && value <= 1e12;

function validateOrder(order, limits, symbols) {
    const symbol = normalizeSymbol(order?.symbol, symbols);
    if (order.side !== "buy" && order.side !== "sell") throw new RangeError("side must be buy or sell");
    if (!Number.isFinite(order.volume) || order.volume < 0.01 || order.volume > limits.maxLots) {
        throw new RangeError("volume must be from 0.01 to " + limits.maxLots + " lots");
    }
    if (!price(order.referencePrice)) throw new RangeError("referencePrice must be a positive price");
    if (!price(order.stopLoss)) throw new RangeError("A stop loss is required");
    const buy = order.side === "buy";
    if (buy ? order.stopLoss >= order.referencePrice : order.stopLoss <= order.referencePrice) {
        throw new RangeError("The stop loss must be " + (buy ? "below" : "above") + " the reference price");
    }
    const takeProfit = order.takeProfit ?? null;
    if (takeProfit !== null && (!price(takeProfit) || (buy ? takeProfit <= order.referencePrice : takeProfit >= order.referencePrice))) {
        throw new RangeError("The take profit must be " + (buy ? "above" : "below") + " the reference price");
    }
    return { symbol, takeProfit };
}

// automatic: the agent's own queue. It starts running, a daily loss pauses it only until the next UTC day,
// and the owner's stop still holds until the owner lifts it.
// gate: for a real account. While it does not return true, no order is accepted and none is handed out.
function openExecutionBridge(filename, { limits = loadLimits(), now = Date.now, eaSecret, symbols = ["BTCUSDT"], automatic = false, gate, mostOpen = () => 1 } = {}) {
    if (automatic && limits.mode !== "demo" && typeof gate !== "function") throw new RangeError("An automatic queue for a real account needs a gate");
    const locked = () => gate !== undefined && gate() !== true;
    let target = filename;
    if (filename !== ":memory:") {
        target = path.resolve(filename);
        if (!fs.existsSync(path.dirname(target))) throw new Error("Execution ledger directory does not exist");
        fs.closeSync(fs.openSync(target, "a", 0o600));
    }
    const db = new Database(target);
    try {
        db.pragma("busy_timeout = 5000");
        db.exec(`CREATE TABLE IF NOT EXISTS execution_orders (
            id TEXT PRIMARY KEY,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            symbol TEXT NOT NULL,
            side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
            volume REAL NOT NULL CHECK (volume > 0),
            stop_loss REAL NOT NULL CHECK (stop_loss > 0),
            take_profit REAL,
            reference_price REAL NOT NULL CHECK (reference_price > 0),
            source TEXT NOT NULL,
            rationale TEXT,
            status TEXT NOT NULL CHECK (status IN ('pending_approval','approved','dispatched','filled','failed','rejected','cancelled','expired')),
            decided_at TEXT,
            dispatched_at TEXT,
            reported_at TEXT,
            fill_price REAL,
            ticket TEXT,
            error TEXT,
            profit REAL,
            closed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS execution_orders_status ON execution_orders (status, created_at);
        CREATE TABLE IF NOT EXISTS execution_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS execution_audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, order_id TEXT, detail TEXT);
        CREATE TABLE IF NOT EXISTS ea_nonces (nonce TEXT PRIMARY KEY, seen_at INTEGER NOT NULL);
        INSERT OR IGNORE INTO execution_state (key, value) VALUES ('halted', '${automatic ? 0 : 1}');`);
    } catch (error) {
        db.close();
        throw error;
    }

    const audit = db.prepare("INSERT INTO execution_audit (at, actor, action, order_id, detail) VALUES (?, ?, ?, ?, ?)");
    const log = (actor, action, orderId = null, detail = null) => audit.run(iso(now()), actor, action, orderId, detail);
    const byId = db.prepare("SELECT * FROM execution_orders WHERE id = ?");
    const isHalted = () => db.prepare("SELECT value FROM execution_state WHERE key = 'halted'").get().value === "1";

    function expireStale() {
        const stamp = iso(now());
        const rows = db.prepare("SELECT id FROM execution_orders WHERE status IN ('pending_approval','approved') AND expires_at <= ?").all(stamp);
        for (const { id } of rows) {
            db.prepare("UPDATE execution_orders SET status = 'expired' WHERE id = ? AND status IN ('pending_approval','approved')").run(id);
            log("system", "expired", id);
        }
    }

    function dailyRealizedPnl() {
        return db.prepare("SELECT COALESCE(SUM(profit), 0) AS total FROM execution_orders WHERE closed_at >= ?").get(startOfUtcDay(now())).total;
    }
    let maxDailyLoss = limits.maxDailyLoss;
    const lossLimitReached = () => dailyRealizedPnl() <= -maxDailyLoss;
    // The automatic limit is a share of the account balance, which only the terminal knows. Until it reports, 0 blocks every order.
    function setDailyLoss(amount) {
        if (!automatic || !Number.isFinite(amount) || amount <= 0) throw new RangeError("The daily loss limit must be a positive amount");
        maxDailyLoss = amount;
    }

    // The first balance is kept: the test's largest fall is measured from it.
    const noteBalance = amount => db.prepare("INSERT OR IGNORE INTO execution_state (key, value) VALUES ('start_balance', ?)").run(String(amount));
    const record = () => ({
        balance: Number(db.prepare("SELECT value FROM execution_state WHERE key = 'start_balance'").get()?.value ?? 0),
        closed: db.prepare("SELECT closed_at, profit, rationale FROM execution_orders WHERE closed_at IS NOT NULL ORDER BY closed_at, rowid").all()
            .filter(order => !isHighRisk(order)).map(({ closed_at, profit }) => ({ closed_at, profit })), // another strategy than the one customers get
        awaiting: db.prepare("SELECT dispatched_at FROM execution_orders WHERE status = 'dispatched'").all()
    });

    function getOrder(id) {
        const order = typeof id === "string" ? byId.get(id) : undefined;
        if (!order) throw new ExecutionError("Order not found", 404);
        return order;
    }

    function propose(input, actor = "owner") {
        const { symbol, takeProfit } = validateOrder(input, limits, symbols);
        const source = typeof input.source === "string" && input.source.length <= 40 ? input.source : "manual";
        const rationale = typeof input.rationale === "string" ? input.rationale.slice(0, 400) : null;
        return db.transaction(() => {
            expireStale();
            const open = db.prepare("SELECT symbol, side, status FROM execution_orders WHERE status IN ('pending_approval','approved','dispatched')").all();
            if (open.length >= limits.maxPending) throw new ExecutionError("Too many open orders (limit " + limits.maxPending + ")");
            if (open.some(row => row.symbol === symbol && row.side === input.side)) {
                throw new ExecutionError("An open " + input.side + " order for " + symbol + " already exists");
            }
            const id = crypto.randomBytes(6).toString("hex");
            const created = now();
            db.prepare(`INSERT INTO execution_orders
                (id, created_at, expires_at, symbol, side, volume, stop_loss, take_profit, reference_price, source, rationale, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval')`)
                .run(id, iso(created), iso(created + limits.ttlMinutes * 60000), symbol, input.side, input.volume, input.stopLoss,
                    takeProfit, input.referencePrice, source, rationale);
            log(actor, "proposed", id, symbol + " " + input.side + " " + input.volume);
            return byId.get(id);
        })();
    }

    function approve(id, actor = "owner") {
        return db.transaction(() => {
            expireStale();
            const order = getOrder(id);
            if (order.status !== "pending_approval") throw new ExecutionError("Order is " + order.status + " and cannot be approved");
            if (locked()) throw new ExecutionError("The real account is locked");
            if (isHalted()) throw new ExecutionError("Execution is halted");
            if (lossLimitReached()) throw new ExecutionError("The daily loss limit has been reached");
            db.prepare("UPDATE execution_orders SET status = 'approved', decided_at = ? WHERE id = ?").run(iso(now()), id);
            log(actor, "approved", id);
            return byId.get(id);
        })();
    }

    function decline(id, allowed, status, actor) {
        return db.transaction(() => {
            expireStale();
            const order = getOrder(id);
            if (!allowed.includes(order.status)) throw new ExecutionError("Order is " + order.status + " and cannot be " + status);
            db.prepare("UPDATE execution_orders SET status = ?, decided_at = ? WHERE id = ?").run(status, iso(now()), id);
            log(actor, status, id);
            return byId.get(id);
        })();
    }
    const reject = (id, actor = "owner") => decline(id, ["pending_approval"], "rejected", actor);
    const cancel = (id, actor = "owner") => decline(id, ["approved"], "cancelled", actor);

    const setHalted = db.transaction((halted, actor = "owner") => {
        if (typeof halted !== "boolean") throw new RangeError("halted must be true or false");
        db.prepare("UPDATE execution_state SET value = ? WHERE key = 'halted'").run(halted ? "1" : "0");
        if (halted && (limits.mode === "live" || automatic)) {
            const pending = db.prepare("SELECT id FROM execution_orders WHERE status IN ('approved','pending_approval')").all();
            for (const { id } of pending) {
                db.prepare("UPDATE execution_orders SET status='cancelled', decided_at=? WHERE id=?").run(iso(now()), id);
                log(actor, "cancelled_on_halt", id);
            }
        }
        log(actor, halted ? "halted" : "resumed");
        return { halted };
    }).immediate;

    // Hands the oldest approved order to the EA, at most once.
    function claimNext(accountMode, canSend = () => true) {
        if (accountMode !== "demo" && accountMode !== "live") throw new ExecutionError("Declare the account type as demo or live", 400);
        if (accountMode !== limits.mode) throw new ExecutionError("Account type " + accountMode + " does not match the server mode " + limits.mode, 403);
        return db.transaction(() => {
            expireStale();
            if (locked() || isHalted() || lossLimitReached()) return null;
            // A missing broker response must block later dispatches until reconciled.
            if (db.prepare("SELECT 1 FROM execution_orders WHERE status = 'dispatched' LIMIT 1").get()) return null;
            // No more open positions than mostOpen allows, and none against an open one; another symbol's position or unsendable order does not hold this one back.
            const waiting = db.prepare(`SELECT * FROM execution_orders WHERE status = 'approved' ORDER BY created_at`).all();
            const order = waiting.find(row => openCount.get(row.symbol).total < mostOpen(row.symbol) && !openAgainst.get(row.symbol, row.side) && canSend(row));
            if (!order) return null;
            db.prepare("UPDATE execution_orders SET status = 'dispatched', dispatched_at = ? WHERE id = ? AND status = 'approved'").run(iso(now()), order.id);
            log("ea", "dispatched", order.id);
            return byId.get(order.id);
        })();
    }

    function report({ id, outcome, fillPrice, ticket, error }) {
        if (outcome !== "filled" && outcome !== "failed") throw new ExecutionError("outcome must be filled or failed", 400);
        return db.transaction(() => {
            const order = getOrder(id);
            if (order.status === outcome) return { order, duplicate: true };
            if (order.status !== "dispatched") throw new ExecutionError("Order is " + order.status + " and cannot be reported");
            if (outcome === "filled" && !price(fillPrice)) throw new ExecutionError("A fill needs a positive price", 400);
            db.prepare("UPDATE execution_orders SET status = ?, reported_at = ?, fill_price = ?, ticket = ?, error = ? WHERE id = ?")
                .run(outcome, iso(now()), outcome === "filled" ? fillPrice : null, ticket === undefined ? null : String(ticket).slice(0, 40),
                    error === undefined ? null : String(error).slice(0, 200), id);
            log("ea", outcome, id, outcome === "filled" ? String(fillPrice) : error);
            return { order: byId.get(id), duplicate: false };
        })();
    }

    function reportClosed({ id, profit }) {
        if (!Number.isFinite(profit) || Math.abs(profit) > 1e9) throw new ExecutionError("profit must be a number", 400);
        return db.transaction(() => {
            const order = getOrder(id);
            if (order.status !== "filled") throw new ExecutionError("Only filled orders can be closed");
            if (order.closed_at !== null) return { order, duplicate: true };
            db.prepare("UPDATE execution_orders SET profit = ?, closed_at = ? WHERE id = ?").run(profit, iso(now()), id);
            log("ea", "closed", id, String(profit));
            if (lossLimitReached() && !isHalted() && !automatic) {
                setHalted(true, "system");
                log("system", "loss_limit_halt", id);
            }
            return { order: byId.get(id), duplicate: false };
        })();
    }

    // Busy: an order is on its way, or as many positions are open as allowed.
    const waitingRow = db.prepare("SELECT 1 FROM execution_orders WHERE symbol = ? AND status IN ('pending_approval','approved','dispatched') LIMIT 1");
    const openCount = db.prepare("SELECT COUNT(*) AS total FROM execution_orders WHERE symbol = ? AND status = 'filled' AND closed_at IS NULL");
    const symbolBusy = symbol => (expireStale(), waitingRow.get(symbol) !== undefined || openCount.get(symbol).total >= mostOpen(symbol));

    // A buy and a sell that are open together cancel each other's movement and pay the spread twice.
    const openAgainst = db.prepare("SELECT 1 FROM execution_orders WHERE symbol = ? AND side <> ? AND status = 'filled' AND closed_at IS NULL LIMIT 1");
    const oppositeRow = db.prepare("SELECT 1 FROM execution_orders WHERE symbol = ? AND side <> ? AND (status IN ('pending_approval','approved','dispatched') OR (status = 'filled' AND closed_at IS NULL)) LIMIT 1");
    const opposed = (symbol, side) => (expireStale(), oppositeRow.get(symbol, side) !== undefined);

    function enqueueAgentOrder(input) {
        return db.transaction(() => {
            if (locked() || isHalted() || lossLimitReached() || symbolBusy(input.symbol) || opposed(input.symbol, input.side)) return null;
            const order = propose({ ...input, source: "ai-agent" }, "trading-agent");
            return approve(order.id, "risk-gate");
        }).immediate();
    }

    function status() {
        expireStale();
        const counts = Object.fromEntries(db.prepare("SELECT status, COUNT(*) AS count FROM execution_orders GROUP BY status").all().map(row => [row.status, row.count]));
        const openPositions = db.prepare("SELECT COUNT(*) AS total FROM execution_orders WHERE status='filled' AND closed_at IS NULL").get().total;
        return { mode: limits.mode, openPositions, halted: isHalted(), limits: { ...limits, maxDailyLoss }, dailyRealizedPnl: dailyRealizedPnl(), dailyLossLimitReached: lossLimitReached(),
            counts, reconciliationRequired: (counts.dispatched ?? 0) > 0, eaConfigured: typeof eaSecret === "string" && eaSecret.length >= minimumSecretLength };
    }

    const orders = (limit = 50) => (expireStale(), db.prepare("SELECT * FROM execution_orders ORDER BY created_at DESC, rowid DESC LIMIT ?").all(Math.min(200, Math.max(1, limit | 0))));
    // Closed orders whose reason holds this text, newest first.
    const closedWith = (text, limit = 50) => db.prepare("SELECT * FROM execution_orders WHERE closed_at IS NOT NULL AND instr(rationale, ?) > 0 ORDER BY closed_at DESC, rowid DESC LIMIT ?").all(text, limit);
    // Every order closed since this time, without a limit on their number.
    const closedSince = time => db.prepare("SELECT side, profit, rationale, closed_at FROM execution_orders WHERE closed_at >= ?").all(iso(time));
    const auditTrail = (limit = 100) => db.prepare("SELECT * FROM execution_audit ORDER BY id DESC LIMIT ?").all(Math.min(500, Math.max(1, limit | 0)));

    // The EA signs: timestamp \n nonce \n METHOD \n path \n sha256(body), using HMAC-SHA256 with the shared secret.
    function verifyEaRequest({ method, path: requestPath, timestamp, nonce, signature, body = "" }) {
        if (typeof eaSecret !== "string" || eaSecret.length < minimumSecretLength) throw new ExecutionError("EA access is not configured", 503);
        const stamp = Number(timestamp);
        if (!Number.isInteger(stamp) || Math.abs(now() - stamp * 1000) > signatureWindowMs) throw new ExecutionError("Request time is outside the allowed window", 401);
        if (typeof nonce !== "string" || !/^[A-Za-z0-9]{16,64}$/.test(nonce)) throw new ExecutionError("Invalid nonce", 401);
        if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) throw new ExecutionError("Invalid signature", 401);
        const bodyHash = crypto.createHash("sha256").update(body).digest("hex");
        const expected = crypto.createHmac("sha256", eaSecret).update([timestamp, nonce, method.toUpperCase(), requestPath, bodyHash].join("\n")).digest();
        const given = Buffer.from(signature, "hex");
        if (!crypto.timingSafeEqual(expected, given)) throw new ExecutionError("Invalid signature", 401);
        db.prepare("DELETE FROM ea_nonces WHERE seen_at < ?").run(now() - 2 * signatureWindowMs);
        if (db.prepare("INSERT OR IGNORE INTO ea_nonces (nonce, seen_at) VALUES (?, ?)").run(nonce, now()).changes === 0) {
            throw new ExecutionError("Request was already used", 401);
        }
    }

    const awaitingBroker = () => db.prepare("SELECT id, dispatched_at FROM execution_orders WHERE status = 'dispatched' ORDER BY dispatched_at LIMIT 1").get();
    return { propose, awaitingBroker, enqueueAgentOrder, symbolBusy, opposed, mostOpen, automatic, setDailyLoss, noteBalance, record, locked, has: id => typeof id === "string" && byId.get(id) !== undefined, approve, reject, cancel, setHalted, claimNext, report, reportClosed, status, orders, closedWith, closedSince, auditTrail,
        verifyEaRequest, limits, close: () => db.close() };
}

module.exports = { openExecutionBridge, loadLimits, ExecutionError, minimumConsensusStrength, rewardToRisk };
