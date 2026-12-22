"use strict";

// Sends the room's decisions to Binance Demo Mode: real order flow, imaginary money. The demo address is fixed here and is the only
// one this module knows, so it cannot reach a live account. Keys live only in the server's variables.
const { createHmac } = require("node:crypto");
const { readJson } = require("./boundedJson");
const { createDemoFollower, orderId } = require("./demoFollower");

const BASE = "https://demo-api.binance.com";
const NO_SUCH_ORDER = -2013;

function binanceDemoConfig(env = process.env) {
    const key = env.NEXUS_BINANCE_DEMO_API_KEY, secret = env.NEXUS_BINANCE_DEMO_API_SECRET;
    if (env.NEXUS_BINANCE_DEMO_ENABLED !== "true" || !key || !secret) return null;
    const budget = Number(env.NEXUS_BINANCE_DEMO_BUDGET ?? 1000);
    return { key, secret, budget: Number.isFinite(budget) && budget >= 50 && budget <= 100_000 ? budget : 1000 };
}

function createBinanceDemo(db, { config = binanceDemoConfig(), fetchImpl = globalThis.fetch, clock = Date.now } = {}) {
    async function call(method, path, params, signed = true) {
        const query = new URLSearchParams(signed ? { ...params, recvWindow: "5000", timestamp: String(clock()) } : params);
        if (signed) query.append("signature", createHmac("sha256", config.secret).update(query.toString()).digest("hex"));
        const response = await fetchImpl(`${BASE}${path}?${query}`, { method, redirect: "error", signal: AbortSignal.timeout(10_000), headers: signed ? { "X-MBX-APIKEY": config.key } : {} });
        const data = await readJson(response, 1024 * 1024).catch(() => null);
        // Only the numeric code is kept: messages may echo account details. 451 means Binance refuses the server's country.
        if (response.status !== 200 || !data) throw Object.assign(new Error("Binance " + (Number.isInteger(data?.code) && data.code ? data.code : response.status)), { code: data?.code, refused: response.status >= 400 && response.status < 500 && Number.isInteger(data?.code) });
        return data;
    }
    const pair = symbol => symbol.replace("-", "");
    // An order whose answer was lost is looked up by its own id, so it is never sent twice.
    async function order(key, side, symbol, fields, lookup) {
        const id = orderId(key, side), find = () => call("GET", "/api/v3/order", { symbol: pair(symbol), origClientOrderId: id });
        let state = await find().catch(error => { if (error.code === NO_SUCH_ORDER) return null; throw Object.assign(error, { refused: false }); });
        if (!state && lookup) return { missing: true };
        state ??= await call("POST", "/api/v3/order", { symbol: pair(symbol), side: side === "b" ? "BUY" : "SELL", type: "MARKET", newClientOrderId: id, newOrderRespType: "RESULT", ...fields });
        const size = Number(state.executedQty) || 0;
        if (!size && ["EXPIRED", "REJECTED", "CANCELED"].includes(state.status)) throw Object.assign(new Error("Binance " + state.status), { refused: true });
        return { size, price: size ? Number(state.cummulativeQuoteQty) / size : null, done: size > 0 && ["FILLED", "EXPIRED"].includes(state.status) };
    }
    async function sellable(symbol, wanted) {
        const [account, info] = await Promise.all([call("GET", "/api/v3/account", { omitZeroBalances: "true" }), call("GET", "/api/v3/exchangeInfo", { symbol: pair(symbol) }, false)]);
        const lot = info.symbols?.[0]?.filters?.find(f => f.filterType === "LOT_SIZE"), step = String(lot?.stepSize ?? "0.00000001").replace(/0+$/, "").replace(/\.$/, ""), decimals = (step.split(".")[1] ?? "").length;
        const free = Number(account.balances?.find(b => b.asset === symbol.split("-")[0])?.free) || 0, size = Math.floor(Math.min(free, wanted) / Number(step) + 1e-9) * Number(step);
        return size >= Number(lot?.minQty ?? 0) && size > 0 ? size.toFixed(decimals) : null;
    }
    return createDemoFollower(db, { name: "binance", config, clock, sellable,
        buy: (key, symbol, money, lookup) => order(key, "b", symbol, { quoteOrderQty: money }, lookup),
        sell: (key, symbol, size) => order(key, "s", symbol, { quantity: size }) });
}

module.exports = { createBinanceDemo, binanceDemoConfig };
