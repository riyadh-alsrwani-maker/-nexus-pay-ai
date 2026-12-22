"use strict";

// Sends the room's decisions to an OKX DEMO account: real order flow, imaginary money. The demo header is fixed in the one
// place requests are made, so this module cannot reach a live account. Keys live only in the server's variables.
const { createHmac } = require("node:crypto");
const { readJson } = require("./boundedJson");
const { okxBase } = require("./okxMarketData");
const { createDemoFollower, orderId } = require("./demoFollower");

function okxDemoConfig(env = process.env) {
    const key = env.NEXUS_OKX_DEMO_API_KEY, secret = env.NEXUS_OKX_DEMO_API_SECRET, passphrase = env.NEXUS_OKX_DEMO_PASSPHRASE;
    if (env.NEXUS_OKX_DEMO_ENABLED !== "true" || !key || !secret || !passphrase) return null;
    const budget = Number(env.NEXUS_OKX_DEMO_BUDGET ?? 1000);
    return { key, secret, passphrase, budget: Number.isFinite(budget) && budget >= 50 && budget <= 100_000 ? budget : 1000 };
}

function createOkxDemo(db, { config = okxDemoConfig(), fetchImpl = globalThis.fetch, clock = Date.now, env = process.env } = {}) {
    const iso = () => new Date(clock()).toISOString();

    async function call(method, path, body) {
        const time = iso(), text = body ? JSON.stringify(body) : "";
        const response = await fetchImpl(okxBase(env) + path, { method, redirect: "error", signal: AbortSignal.timeout(10_000), body: text || undefined, headers: {
            "Content-Type": "application/json", "x-simulated-trading": "1", "OK-ACCESS-KEY": config.key, "OK-ACCESS-PASSPHRASE": config.passphrase, "OK-ACCESS-TIMESTAMP": time,
            "OK-ACCESS-SIGN": createHmac("sha256", config.secret).update(time + method + path + text).digest("base64") } });
        const data = await readJson(response, 256 * 1024).catch(() => null), row = data?.data?.[0];
        // Only OKX's numeric code is kept: messages may echo account details.
        if (response.status !== 200 || data?.code !== "0" || (row?.sCode && row.sCode !== "0")) throw Object.assign(new Error("OKX " + String(row?.sCode || data?.code || response.status).replace(/\D/g, "").slice(0, 8)), { refused: Boolean(data?.code) });
        return data.data;
    }
    // An order whose answer was lost is looked up by its own id, so it is never sent twice.
    async function order(key, side, symbol, fields, lookup) {
        const clOrdId = orderId(key, side), find = `/api/v5/trade/order?instId=${symbol}&clOrdId=${clOrdId}`;
        let state = await call("GET", find).then(rows => rows[0], error => { if (error.refused) return null; throw error; });
        if (!state && lookup) return { missing: true };
        if (!state) {
            await call("POST", "/api/v5/trade/order", { instId: symbol, tdMode: "cash", ordType: "market", clOrdId, side: side === "b" ? "buy" : "sell", ...fields });
            [state] = await call("GET", find);
        }
        return { size: Number(state?.accFillSz) || 0, price: Number(state?.avgPx) || null, done: state?.state === "filled" };
    }
    async function sellable(symbol, wanted) {
        const ccy = symbol.split("-")[0], [account] = await call("GET", "/api/v5/account/balance?ccy=" + ccy), [info] = await call("GET", "/api/v5/public/instruments?instType=SPOT&instId=" + symbol);
        const free = Number(account?.details?.find(d => d.ccy === ccy)?.availBal) || 0, step = String(info?.lotSz ?? "0.00000001"), decimals = (step.split(".")[1] ?? "").length;
        const size = Math.floor(Math.min(free, wanted) / Number(step) + 1e-9) * Number(step);
        return size >= Number(info?.minSz ?? 0) && size > 0 ? size.toFixed(decimals) : null;
    }

    return createDemoFollower(db, { name: "okx", config, clock, sellable,
        buy: (key, symbol, money, lookup) => order(key, "b", symbol, { sz: money, tgtCcy: "quote_ccy" }, lookup),
        sell: (key, symbol, size) => order(key, "s", symbol, { sz: size }) });
}

module.exports = { createOkxDemo, okxDemoConfig };
