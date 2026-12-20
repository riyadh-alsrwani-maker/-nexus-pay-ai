"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const Database = require("better-sqlite3");
const { createBrokerBridge } = require("../services/brokerBridge");
const { floorToStep, binanceConfig } = require("../services/binanceTrader");

const ENV = { NEXUS_LIVE_TRADING_ENABLED: "true", NEXUS_BINANCE_API_KEY: "key", NEXUS_BINANCE_API_SECRET: "secret",
    NEXUS_BINANCE_DRY_RUN: "false", NEXUS_BINANCE_MAX_NOTIONAL: "100", NEXUS_LIVE_MAX_RISK: "0.005" };
const buy = { agent: "VOLUME_LIQUIDITY_ANALYST", trade: true, side: "buy", referencePrice: 4000, stopDistance: 120, targetDistance: 240 };

// Minimal Binance stand-in that checks signatures and records calls.
function fakeBinance({ failOco = false, usdt = 1000 } = {}) {
    const calls = [];
    const fetchImpl = async (url, options) => {
        const u = new URL(url);
        const params = Object.fromEntries(u.searchParams);
        calls.push({ method: options.method, path: u.pathname, params });
        if (params.signature) {
            const unsigned = u.search.slice(1).replace(/&signature=[0-9a-f]+$/, "");
            assert.equal(params.signature, crypto.createHmac("sha256", "secret").update(unsigned).digest("hex"));
            assert.equal(options.headers["X-MBX-APIKEY"], "key");
        }
        const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
        switch (u.pathname) {
            case "/api/v3/exchangeInfo": return json({ symbols: [{ status: "TRADING", baseAsset: "PAXG", quoteAsset: "USDT", filters: [
                { filterType: "LOT_SIZE", stepSize: "0.0001", minQty: "0.0001" }, { filterType: "PRICE_FILTER", tickSize: "0.01" },
                { filterType: "NOTIONAL", minNotional: "5" }] }] });
            case "/api/v3/account": return json({ canTrade: true, balances: [{ asset: "USDT", free: String(usdt) }] });
            case "/api/v3/ticker/price": return json({ price: "4000.00" });
            case "/api/v3/order/test": return json({});
            case "/api/v3/order": return params.side === "BUY"
                ? json({ executedQty: "0.0250", cummulativeQuoteQty: "100.00", fills: [{ commissionAsset: "PAXG", commission: "0.000025" }] })
                : json({ executedQty: params.quantity });
            case "/api/v3/orderList/oco": return failOco ? json({ code: -2010, msg: "rejected" }, 400) : json({ orderListId: 77 });
            case "/api/v3/orderList": return json({ listOrderStatus: "ALL_DONE" });
            default: return json({ code: -1, msg: "unknown" }, 404);
        }
    };
    return { calls, fetchImpl };
}

test("floorToStep rounds down without float noise", () => {
    assert.equal(floorToStep(0.024975, 0.0001), 0.0249);
    assert.equal(floorToStep(3880.017, 0.01), 3880.01);
    assert.equal(floorToStep(100, 0.01), 100);
});

test("approved buy: market buy, then OCO protection; closes when OCO completes", async () => {
    const fake = fakeBinance();
    const bridge = createBrokerBridge(new Database(":memory:"), { env: ENV, fetchImpl: fake.fetchImpl });
    const { ticket } = bridge.propose(1, buy, "binance");
    assert.equal(ticket.venue, "binance");
    assert.equal(ticket.symbol, "PAXGUSDT");
    const done = await bridge.decide(1, ticket.id, "approve", "APPROVE");
    assert.equal(done.status, "filled");
    const order = fake.calls.find(c => c.path === "/api/v3/order");
    // risk 0.5% of 1000 / (120/4000) = 166.67, capped at 100 max notional
    assert.equal(order.params.quoteOrderQty, "100");
    const oco = fake.calls.find(c => c.path === "/api/v3/orderList/oco");
    assert.equal(oco.params.quantity, "0.0249", "fee in base asset is excluded");
    assert.equal(oco.params.belowStopPrice, "3880");
    assert.equal(oco.params.abovePrice, "4240");
    assert.equal(oco.params.side, "SELL");
    assert.throws(() => bridge.propose(1, buy, "binance"), /open ticket/, "open position blocks a new ticket");
    const synced = await bridge.sync(1);
    assert.equal(synced.tickets[0].status, "closed");
});

test("if protection fails the position is sold at market immediately", async () => {
    const fake = fakeBinance({ failOco: true });
    const bridge = createBrokerBridge(new Database(":memory:"), { env: ENV, fetchImpl: fake.fetchImpl });
    const { ticket } = bridge.propose(1, buy, "binance");
    const done = await bridge.decide(1, ticket.id, "approve", "APPROVE");
    assert.equal(done.status, "failed");
    assert.match(done.message, /closed at market/);
    const sell = fake.calls.filter(c => c.path === "/api/v3/order" && c.params.side === "SELL");
    assert.equal(sell.length, 1);
    assert.equal(sell[0].params.type, "MARKET");
});

test("dry run is the default and places nothing", async () => {
    const fake = fakeBinance();
    const env = { ...ENV, NEXUS_BINANCE_DRY_RUN: undefined };
    assert.equal(binanceConfig(env).dryRun, true);
    const bridge = createBrokerBridge(new Database(":memory:"), { env, fetchImpl: fake.fetchImpl });
    const { ticket } = bridge.propose(1, buy, "binance");
    const done = await bridge.decide(1, ticket.id, "approve", "APPROVE");
    assert.equal(done.status, "tested");
    assert.ok(fake.calls.some(c => c.path === "/api/v3/order/test"));
    assert.ok(!fake.calls.some(c => c.path === "/api/v3/order" || c.path === "/api/v3/orderList/oco"));
});

test("sell signals and missing configuration never trade", async () => {
    const fake = fakeBinance();
    const bridge = createBrokerBridge(new Database(":memory:"), { env: ENV, fetchImpl: fake.fetchImpl });
    const sell = bridge.propose(1, { ...buy, side: "sell" }, "binance");
    assert.equal(sell.created, false);
    assert.match(sell.proposal.reason, /short/);
    const off = createBrokerBridge(new Database(":memory:"), { env: {}, fetchImpl: fake.fetchImpl });
    const { ticket } = off.propose(1, buy, "binance");
    assert.equal((await off.decide(1, ticket.id, "approve", "APPROVE")).status, "failed");
    assert.equal(fake.calls.length, 0);
});

test("too small balance fails before any order", async () => {
    const fake = fakeBinance({ usdt: 3 });
    const bridge = createBrokerBridge(new Database(":memory:"), { env: ENV, fetchImpl: fake.fetchImpl });
    const { ticket } = bridge.propose(1, buy, "binance");
    const done = await bridge.decide(1, ticket.id, "approve", "APPROVE");
    assert.equal(done.status, "failed");
    assert.match(done.message, /minimum/);
    assert.ok(!fake.calls.some(c => c.path === "/api/v3/order"));
});

test("old ticket tables are migrated with their rows", () => {
    const db = new Database(":memory:");
    db.exec(`CREATE TABLE broker_tickets (id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, created_at TEXT NOT NULL, agent TEXT NOT NULL,
        symbol TEXT NOT NULL, side TEXT NOT NULL, reference_price REAL NOT NULL, stop_distance REAL NOT NULL, target_distance REAL NOT NULL,
        risk_fraction REAL NOT NULL, status TEXT NOT NULL, approved_at TEXT, expires_at TEXT, sent_at TEXT, result_at TEXT,
        broker_ticket TEXT, fill_price REAL, lots REAL, message TEXT);
        INSERT INTO broker_tickets VALUES ('00000000-0000-0000-0000-000000000001',1,'2026-12-20T10:00:00.000Z','TECHNICAL_ANALYST','XAUUSD','buy',
        4000,50,100,0.005,'rejected',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);`);
    const bridge = createBrokerBridge(db, { env: {} });
    const [row] = bridge.status(1).tickets;
    assert.equal(row.venue, "mt5");
    assert.equal(row.status, "rejected");
});
