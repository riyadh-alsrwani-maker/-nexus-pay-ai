"use strict";

// Binance spot execution for approved NEXUS gold tickets (PAXG/USDT by default).
// Spot only: buys, protected immediately by an OCO sell (take-profit limit + stop-loss limit).
// If the protective OCO cannot be placed, the bought quantity is sold at market at once: a position is never left unprotected.
// Keys come from Railway variables set by the owner; use trade-only keys with withdrawals disabled and an IP allow-list.
// Dry run (default) validates orders with /api/v3/order/test and places nothing.

const crypto = require("node:crypto");

class BinanceError extends Error {}

function binanceConfig(env = process.env) {
    const maxNotional = Number(env.NEXUS_BINANCE_MAX_NOTIONAL ?? "100");
    return {
        enabled: env.NEXUS_LIVE_TRADING_ENABLED === "true" && Boolean(env.NEXUS_BINANCE_API_KEY) && Boolean(env.NEXUS_BINANCE_API_SECRET),
        dryRun: env.NEXUS_BINANCE_DRY_RUN !== "false",
        baseUrl: env.NEXUS_BINANCE_BASE_URL === "https://testnet.binance.vision" ? env.NEXUS_BINANCE_BASE_URL : "https://api.binance.com",
        symbol: /^[A-Z0-9]{5,20}$/.test(env.NEXUS_BINANCE_SYMBOL ?? "") ? env.NEXUS_BINANCE_SYMBOL : "PAXGUSDT",
        maxNotional: Number.isFinite(maxNotional) && maxNotional >= 10 && maxNotional <= 100_000 ? maxNotional : 100,
        apiKey: env.NEXUS_BINANCE_API_KEY ?? "",
        secret: env.NEXUS_BINANCE_API_SECRET ?? ""
    };
}

// Round down to an exchange step (e.g. 0.0001) without float noise.
function floorToStep(value, step) {
    const decimals = Math.max(0, (String(step).split(".")[1] ?? "").replace(/0+$/, "").length);
    const units = Math.floor(value / step + 1e-9);
    return Number((units * step).toFixed(decimals));
}

function createBinanceClient(config, { fetchImpl = globalThis.fetch, now = Date.now } = {}) {
    async function call(method, path, params = {}, signed = false) {
        const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
        if (signed) {
            query.set("timestamp", String(now()));
            query.set("recvWindow", "5000");
            query.set("signature", crypto.createHmac("sha256", config.secret).update(query.toString()).digest("hex"));
        }
        const url = config.baseUrl + path + (query.size ? "?" + query.toString() : "");
        let response;
        try {
            response = await fetchImpl(url, { method, headers: signed ? { "X-MBX-APIKEY": config.apiKey } : {},
                redirect: "error", signal: AbortSignal.timeout(10_000) });
        } catch {
            throw new BinanceError("Binance unreachable");
        }
        const text = await response.text();
        let body;
        try { body = text ? JSON.parse(text) : {}; } catch { throw new BinanceError("Invalid Binance response"); }
        if (!response.ok) throw new BinanceError("Binance error " + (body?.code ?? response.status) + ": " + String(body?.msg ?? "").slice(0, 160));
        return body;
    }

    async function symbolRules(symbol) {
        const info = await call("GET", "/api/v3/exchangeInfo", { symbol });
        const s = info.symbols?.[0];
        if (!s || s.status !== "TRADING") throw new BinanceError(symbol + " is not trading");
        const filter = type => s.filters.find(f => f.filterType === type) ?? {};
        return {
            stepSize: Number(filter("LOT_SIZE").stepSize), minQty: Number(filter("LOT_SIZE").minQty),
            tickSize: Number(filter("PRICE_FILTER").tickSize),
            minNotional: Number(filter("NOTIONAL").minNotional ?? filter("MIN_NOTIONAL").minNotional ?? 5),
            quoteAsset: s.quoteAsset, baseAsset: s.baseAsset
        };
    }

    return { call, symbolRules };
}

// Executes one approved buy ticket. Returns { status: "filled"|"tested"|"failed", ... } for the ticket record.
async function executeTicket(ticket, config, client) {
    if (ticket.side !== "buy") return { status: "failed", message: "Spot account cannot sell short; sell signals are not executed" };
    const rules = await client.symbolRules(config.symbol);
    const account = await client.call("GET", "/api/v3/account", { omitZeroBalances: true }, true);
    if (account.canTrade === false) return { status: "failed", message: "API key has no trading permission" };
    const free = Number(account.balances?.find(b => b.asset === rules.quoteAsset)?.free ?? 0);
    const price = Number((await client.call("GET", "/api/v3/ticker/price", { symbol: config.symbol })).price);
    if (!(price > 0)) return { status: "failed", message: "No price" };

    // Risk-based notional: risk% of the quote balance / stop distance in %, capped by the max notional and the free balance.
    const stopFraction = ticket.stopDistance / ticket.referencePrice;
    const notional = Math.min(config.maxNotional, free * 0.98, (free * ticket.riskFraction) / stopFraction);
    if (notional < rules.minNotional) {
        return { status: "failed", message: `Order size ${notional.toFixed(2)} ${rules.quoteAsset} is below the exchange minimum ${rules.minNotional}` };
    }
    const quote = floorToStep(notional, 0.01);
    if (config.dryRun) {
        await client.call("POST", "/api/v3/order/test", { symbol: config.symbol, side: "BUY", type: "MARKET", quoteOrderQty: quote }, true);
        return { status: "tested", message: `Dry run passed: would buy ${quote} ${rules.quoteAsset} of ${config.symbol}`, lots: null, fillPrice: price };
    }

    const buy = await client.call("POST", "/api/v3/order", { symbol: config.symbol, side: "BUY", type: "MARKET",
        quoteOrderQty: quote, newOrderRespType: "FULL" }, true);
    const filledQty = Number(buy.executedQty);
    const spent = Number(buy.cummulativeQuoteQty);
    const avg = filledQty > 0 ? spent / filledQty : price;
    // Fees may be taken in the base asset; protect only what we can sell.
    const feeInBase = (buy.fills ?? []).filter(f => f.commissionAsset === rules.baseAsset).reduce((s, f) => s + Number(f.commission), 0);
    const qty = floorToStep(filledQty - feeInBase, rules.stepSize);
    const stop = floorToStep(avg - ticket.stopDistance, rules.tickSize);
    const target = floorToStep(avg + ticket.targetDistance, rules.tickSize);
    const stopLimit = floorToStep(stop * 0.995, rules.tickSize);
    try {
        if (qty < rules.minQty) throw new BinanceError("Filled quantity below minimum for protection");
        const oco = await client.call("POST", "/api/v3/orderList/oco", { symbol: config.symbol, side: "SELL", quantity: qty,
            aboveType: "LIMIT_MAKER", abovePrice: target,
            belowType: "STOP_LOSS_LIMIT", belowStopPrice: stop, belowPrice: stopLimit, belowTimeInForce: "GTC" }, true);
        return { status: "filled", brokerTicket: String(oco.orderListId), fillPrice: avg, lots: qty,
            message: `Bought ${qty} at ${avg.toFixed(2)}; OCO stop ${stop} / target ${target}` };
    } catch (error) {
        // Fail-safe: never leave an unprotected position.
        let exit = "";
        if (qty >= rules.minQty) {
            try {
                await client.call("POST", "/api/v3/order", { symbol: config.symbol, side: "SELL", type: "MARKET", quantity: qty }, true);
                exit = " Position closed at market.";
            } catch { exit = " CLOSE THE POSITION MANUALLY."; }
        }
        return { status: "failed", fillPrice: avg, lots: qty, message: ("Protection failed: " + error.message + exit).slice(0, 200) };
    }
}

// For filled tickets: has the OCO finished (stop or target hit)?
async function protectionClosed(orderListId, config, client) {
    const list = await client.call("GET", "/api/v3/orderList", { orderListId }, true);
    return list.listOrderStatus === "ALL_DONE";
}

module.exports = { binanceConfig, createBinanceClient, executeTicket, protectionClosed, floorToStep, BinanceError };
