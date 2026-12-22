"use strict";

// Sends the room's decisions to an OKX DEMO account: real order flow, imaginary money. The demo header is fixed in the one
// place requests are made, so this module cannot reach a live account. Keys live only in the server's variables.
const { createHmac, createHash } = require("node:crypto");
const { readJson } = require("./boundedJson");
const { okxBase } = require("./okxMarketData");

function okxDemoConfig(env = process.env) {
    const key = env.NEXUS_OKX_DEMO_API_KEY, secret = env.NEXUS_OKX_DEMO_API_SECRET, passphrase = env.NEXUS_OKX_DEMO_PASSPHRASE;
    if (env.NEXUS_OKX_DEMO_ENABLED !== "true" || !key || !secret || !passphrase) return null;
    const budget = Number(env.NEXUS_OKX_DEMO_BUDGET ?? 1000);
    return { key, secret, passphrase, budget: Number.isFinite(budget) && budget >= 50 && budget <= 100_000 ? budget : 1000 };
}

function createOkxDemo(db, { config = okxDemoConfig(), fetchImpl = globalThis.fetch, clock = Date.now, env = process.env } = {}) {
    db.exec(`CREATE TABLE IF NOT EXISTS okx_demo_trades (key TEXT PRIMARY KEY, symbol TEXT NOT NULL, status TEXT NOT NULL, spend REAL NOT NULL, size REAL,
            bought REAL, sold REAL, note TEXT, opened_at TEXT NOT NULL, closed_at TEXT);
        CREATE TABLE IF NOT EXISTS okx_demo_state (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL);
        INSERT OR IGNORE INTO okx_demo_state VALUES (1, 0);`);
    const iso = () => new Date(clock()).toISOString();
    const paused = () => Boolean(db.prepare("SELECT paused FROM okx_demo_state").get().paused);
    let lastError = null, lastRun = null;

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
    const orderId = (key, side) => side + createHash("sha256").update(key).digest("hex").slice(0, 30);
    // An order whose answer was lost is looked up by its own id, so it is never sent twice.
    async function order(key, side, symbol, fields) {
        const clOrdId = orderId(key, side), find = `/api/v5/trade/order?instId=${symbol}&clOrdId=${clOrdId}`;
        let state = await call("GET", find).then(rows => rows[0], error => { if (error.refused) return null; throw error; });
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

    // Runs once an hour with everything the room holds. New ideas are bought; ideas the room has left are sold.
    async function follow(decision) {
        if (!config || !decision) return;
        lastRun = iso(); lastError = null;
        const held = new Set(decision.open.map(p => p.key));
        for (const row of db.prepare("SELECT * FROM okx_demo_trades WHERE status IN ('buying','open')").all()) try {
            if (row.status === "buying") {
                const filled = await order(row.key, "b", row.symbol, { sz: row.spend.toFixed(2), tgtCcy: "quote_ccy" });
                if (!filled.done) continue;
                db.prepare("UPDATE okx_demo_trades SET status='open',size=?,bought=? WHERE key=?").run(filled.size, filled.price, row.key); row.size = filled.size;
            }
            if (held.has(row.key)) continue; // leaving is allowed even while paused
            const size = await sellable(row.symbol, row.size);
            const sold = size ? await order(row.key, "s", row.symbol, { sz: size }) : { done: true, price: null };
            if (sold.done) db.prepare("UPDATE okx_demo_trades SET status='closed',sold=?,closed_at=?,note=? WHERE key=?").run(sold.price, iso(), size ? null : "no balance to sell", row.key);
        } catch (error) { lastError = error.message; }
        if (paused()) return;
        for (const idea of decision.open.filter(p => p.isNew && clock() - Date.parse(p.time) < 20 * 60_000)) try { // later than that is a different trade
            const spend = Math.floor(config.budget * Math.min(0.25, idea.share) * 100) / 100;
            if (spend < 10 || !db.prepare("INSERT OR IGNORE INTO okx_demo_trades(key,symbol,status,spend,opened_at) VALUES (?,?,'buying',?,?)").run(idea.key, idea.symbol, spend, iso()).changes) continue;
            const filled = await order(idea.key, "b", idea.symbol, { sz: spend.toFixed(2), tgtCcy: "quote_ccy" });
            if (filled.done) db.prepare("UPDATE okx_demo_trades SET status='open',size=?,bought=? WHERE key=?").run(filled.size, filled.price, idea.key);
        } catch (error) {
            lastError = error.message;
            if (error.refused) db.prepare("UPDATE okx_demo_trades SET status='refused',note=? WHERE key=?").run(error.message, idea.key);
        }
    }
    return {
        follow,
        setPaused: value => { db.prepare("UPDATE okx_demo_state SET paused=?").run(Number(value)); return paused(); },
        view: () => ({ configured: Boolean(config), mode: "demo", budget: config?.budget ?? null, paused: paused(), lastRun, lastError,
            trades: db.prepare("SELECT symbol,status,spend,bought,sold,opened_at AS openedAt,closed_at AS closedAt FROM okx_demo_trades ORDER BY opened_at DESC LIMIT 20").all() })
    };
}

module.exports = { createOkxDemo, okxDemoConfig };
