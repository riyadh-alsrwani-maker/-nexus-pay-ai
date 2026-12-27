"use strict";

const maxDecisionAge = 120_000;

function marketForExecution(view, maxSpread, { symbol = "BTCUSDT", accountMode = "real" } = {}) {
    return view?.status === "connected" && view.accountMode === accountMode &&
        view.symbol === symbol && view.risk?.halted === false &&
        Number.isFinite(view.quote?.bid) && Number.isFinite(view.quote?.ask) &&
        view.quote.bid > 0 && view.quote.ask >= view.quote.bid &&
        view.quote.ask - view.quote.bid <= maxSpread;
}

function safePlan({ side, referencePrice, stopLoss, takeProfit }, market, maxDrift) {
    if (!["buy", "sell"].includes(side) || ![referencePrice, stopLoss, takeProfit].every(n => Number.isFinite(n) && n > 0)) return false;
    const direction = side === "buy" ? 1 : -1;
    const entry = side === "buy" ? market.quote.ask : market.quote.bid;
    const distance = direction * (entry - stopLoss);
    const spread = market.quote.ask - market.quote.bid;
    return Math.abs(entry - referencePrice) <= maxDrift && distance > spread &&
        direction * (takeProfit - entry) - spread >= 2 * (distance + spread);
}

function startMt5Agent({ db, bridge, runtime, feed, maxSpread, maxDrift, volume, clock = Date.now, interval = 15000 }) {
    db.exec(`CREATE TABLE IF NOT EXISTS mt5_agent_cycles (
        bar INTEGER PRIMARY KEY, started INTEGER NOT NULL, owner INTEGER NOT NULL,
        task TEXT, reference_bid REAL NOT NULL, reference_ask REAL NOT NULL, outcome TEXT NOT NULL
    ) STRICT`);
    const latest = db.prepare("SELECT * FROM mt5_agent_cycles ORDER BY bar DESC LIMIT 1");
    const begin = db.prepare("INSERT OR IGNORE INTO mt5_agent_cycles VALUES (?, ?, ?, NULL, ?, ?, 'started')");
    const attach = db.prepare("UPDATE mt5_agent_cycles SET task=?,outcome='pending' WHERE bar=?");
    const finish = db.prepare("UPDATE mt5_agent_cycles SET outcome=? WHERE bar=?");
    function tick() {
        const market = feed(), cycle = latest.get(), state = bridge.status(), now = clock();
        if (state.halted || state.dailyLossLimitReached) {
            if (cycle?.outcome === "pending") finish.run("halted", cycle.bar);
            return;
        }
        if (cycle?.outcome === "pending") {
            if (now - cycle.started > maxDecisionAge || market.barTime !== cycle.bar || !marketForExecution(market, maxSpread)) {
                finish.run("expired", cycle.bar);
                return;
            }
            const answer = runtime.result(cycle.owner, cycle.task);
            if (!answer || ["failed", "completed"].includes(answer.status)) {
                // Consume the decision before any enqueue. After a crash, skip rather than repeat an order.
                finish.run("consumed", cycle.bar);
                let plan;
                try { plan = JSON.parse(answer?.text); } catch { /* Invalid model output. */ }
                const side = plan?.side;
                const referencePrice = side === "buy" ? cycle.reference_ask : cycle.reference_bid;
                const order = { symbol: "BTCUSDT", side, volume, referencePrice,
                    stopLoss: plan?.stop, takeProfit: plan?.target, rationale: plan?.reason };
                const a = market.analysis;
                const supported = a && (side === "buy"
                    ? a.breakout || a.cross || a.bounce || [a.channel, a.reentry, a.pullback].includes(1)
                    : [a.channel, a.reentry, a.pullback].includes(-1));
                const accepted = answer?.status === "completed" && supported &&
                    safePlan(order, market, maxDrift) && bridge.enqueueAgentOrder(order);
                finish.run(accepted ? "queued" : "no_order", cycle.bar);
            }
            return;
        }
        if (!marketForExecution(market, maxSpread) || !market.analysis || !market.barTime ||
            (cycle && market.barTime <= cycle.bar) || state.reconciliationRequired ||
            state.counts.approved || state.openPositions) return;
        const a = market.analysis;
        if (!(a.breakout || a.cross || a.bounce || a.channel || a.reentry || a.pullback)) return;
        const owner = runtime.activeOwnerId();
        if (!owner || !runtime.ready()) return;
        if (!begin.run(market.barTime, now, owner, market.quote.bid, market.quote.ask).changes) return;
        const task = runtime.submit(owner, "CENTRAL_ORCHESTRATOR", [
            "Review GTC MT5 signals for BTCUSDT. A decision can become a real order. Prefer waiting when evidence is mixed.",
            "The server fixes volume and validates spread, price drift, direction, loss limits and reward. Never choose volume.",
            'Return raw JSON only: {"side":"buy" or "sell","stop":number,"target":number,"reason":string} or {"side":"wait"}.',
            JSON.stringify({ bid: market.quote.bid, ask: market.quote.ask, bar: market.barTime, signals: a })
        ].join("\n"));
        if (task) attach.run(String(task), market.barTime);
        else finish.run("no_model", market.barTime);
    }
    const timer = interval ? setInterval(() => {
        try { tick(); } catch { console.error("MT5 agent cycle failed"); }
    }, interval) : null;
    timer?.unref();
    return { tick, close: () => clearInterval(timer) };
}

module.exports = { startMt5Agent, marketForExecution, safePlan };
