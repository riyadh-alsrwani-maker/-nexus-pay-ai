"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createHmac, createHash } = require("node:crypto");
const express = require("express");
const Database = require("better-sqlite3");
const { openExecutionBridge, loadLimits } = require("../services/executionBridge");
const { createDemoFeed } = require("../services/mt5DemoFeed");
const { createDemoDesk, parseDemoAccounts } = require("../services/mt5DemoDesk");
const { momentumSignal, momentumPlan } = require("../services/mt5Momentum");
const { createDemoAgent, parseDecision } = require("../services/mt5DemoAgent");
const { createEaRouter } = require("../routes/executionEa");

const secret = "demo-desk-test-" + "a".repeat(40);
const gtc = { login: "111", server: "GTCGlobalTrade-Demo" };
const tickmill = { login: "222", server: "Tickmill-Demo" };
const env = {
    NEXUS_MT5_DEMO_ACCOUNTS: JSON.stringify([gtc, tickmill]),
    NEXUS_MT5_MAX_SPREAD: "50", NEXUS_MT5_MAX_DRIFT: "100",
    NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3"
};
const START = 1_800_000_000_000; // exactly on a minute
const gold = { symbol: "XAUUSD", side: "buy", volume: 0.01, referencePrice: 4000, stopLoss: 3990, takeProfit: 4030 };
const bitcoin = { symbol: "BTCUSDT", side: "buy", volume: 0.01, referencePrice: 50000, stopLoss: 49000, takeProfit: 53000 };

// A quiet hour, then five candles that move two units each on three times the volume. unit is about one candle's range.
function candlesAt(nowSeconds, { base = 4000, unit = 1, direction = 1, burst = true } = {}) {
    const last = Math.floor(nowSeconds / 60) * 60 - 60;
    let close = base;
    return Array.from({ length: 70 }, (_, i) => {
        const open = close, moving = burst && i >= 65;
        if (moving) close = open + direction * 2 * unit;
        return { time: last - (69 - i) * 60, open, close, high: Math.max(open, close) + unit / 2,
            low: Math.min(open, close) - unit / 2, volume: moving ? 300 : 100 };
    });
}
function sample(symbol, nowSeconds, options = {}) {
    const shape = symbol === "XAUUSD" ? { base: 4000, unit: 1 } : { base: 50000, unit: 40 };
    const candles = candlesAt(nowSeconds, { ...shape, ...options }), bid = options.bid ?? candles.at(-1).close;
    return { symbol, sentAt: nowSeconds, account: { dayStart: 1000, lossPercent: 5, ...options.account }, quote: { bid, ask: bid + (options.spread ?? 0.1 * shape.unit), time: nowSeconds }, candles };
}

// Stands in for the owner's model: every question gets the current reply.
function fakeModel(reply = { status: "completed", text: '{"action":"enter","risk":20,"why":"زخم واضح"}' }) {
    const model = { reply, questions: [], activeOwnerId: () => 1, ready: () => true, result: () => model.reply,
        submit: (_owner, agent, input) => { assert.equal(agent, "CENTRAL_ORCHESTRATOR"); assert.ok(input.length <= 4000); return "task-" + model.questions.push(input); } };
    return model;
}
const says = data => ({ status: "completed", text: JSON.stringify(data) });

function openDesk(overrides = {}) {
    let now = START;
    const model = overrides.model ?? fakeModel();
    const db = overrides.db ?? new Database(":memory:");
    const desk = createDemoDesk({ db, secret, runtime: model, env: { ...env, ...overrides.env }, clock: () => now, ledgerPath: overrides.ledgerPath ?? (() => ":memory:") });
    const report = (index, symbol, options) => desk.desks[index].accept(JSON.stringify(sample(symbol, Math.floor(now / 1000), options)));
    return { desk, db, model, report, advance: ms => { now += ms; }, seconds: () => Math.floor(now / 1000), close() { desk?.close(); db.close(); } };
}
const decision = (desk, symbol) => desk.markets().find(market => market.symbol === symbol).decision;

test("momentum needs a fast move beyond the range, on raised volume, along the last hour", () => {
    const now = START / 1000, up = candlesAt(now);
    assert.equal(momentumSignal(up).side, "buy");
    assert.equal(momentumSignal(candlesAt(now, { direction: -1 })).side, "sell");
    assert.equal(momentumSignal(candlesAt(now, { burst: false })), null, "a quiet market");
    assert.equal(momentumSignal(up.map(bar => ({ ...bar, volume: 100 }))), null, "no extra volume");
    assert.equal(momentumSignal(up.slice(-60)), null, "too little history");
    assert.equal(momentumSignal(up.map((bar, i) => i < 65 ? { ...bar, time: bar.time - 3600 } : bar)), null, "a jump over a market break");
    assert.equal(momentumSignal(up.map((bar, i) => i === 40 || i === 60 ? { ...bar, high: 4020 } : bar)), null, "still inside the range");
    assert.equal(momentumSignal(up.map((bar, i) => i < 45 ? { ...bar, open: 4100, close: 4100, high: 4100.5, low: 4099.5 } : bar)), null, "against the last hour");
});

test("the plan puts the stop two average ranges away and refuses costly or failed moves", () => {
    const signal = momentumSignal(candlesAt(START / 1000)), bid = 4010, ask = 4010.1;
    const plan = momentumPlan(signal, { bid, ask });
    assert.equal(plan.referencePrice, ask);
    assert.ok(Math.abs(ask - plan.stopLoss - 2 * signal.atr) < 1e-9);
    assert.ok(plan.takeProfit - ask > 3 * (ask - plan.stopLoss));
    assert.equal(momentumPlan(signal, { bid, ask: bid + 0.21 * signal.atr }), null, "spread above a tenth of the stop");
    assert.equal(momentumPlan(signal, { bid: signal.level - 0.2, ask: signal.level - 0.1 }), null, "back inside the range");
    const sell = momentumSignal(candlesAt(START / 1000, { direction: -1 })), down = momentumPlan(sell, { bid: 3990, ask: 3990.1 });
    assert.ok(down.stopLoss > 3990.1 && down.takeProfit < 3990);
});

test("the account list is validated and duplicates are refused", () => {
    assert.deepEqual(parseDemoAccounts(env.NEXUS_MT5_DEMO_ACCOUNTS), [gtc, tickmill]);
    for (const bad of ["", "no", "{}", "[]", "[null]", JSON.stringify([gtc, gtc]), JSON.stringify([{ login: "0", server: "A" }]),
        JSON.stringify([{ login: "1", server: 'A"B' }]), JSON.stringify([{ login: 111, server: "A" }])]) {
        assert.throws(() => parseDemoAccounts(bad), RangeError, bad);
    }
});

test("gold and bitcoin hold one position each at the same time", () => {
    const bridge = openExecutionBridge(":memory:", { limits: loadLimits({}), automatic: true, symbols: ["BTCUSDT", "XAUUSD"] });
    try {
        assert.equal(bridge.status().halted, false);
        const first = bridge.enqueueAgentOrder(bitcoin), second = bridge.enqueueAgentOrder(gold);
        assert.ok(first && second);
        assert.equal(bridge.enqueueAgentOrder(gold), null, "one gold order at a time");
        assert.equal(bridge.claimNext("demo").id, first.id);
        assert.equal(bridge.claimNext("demo"), null, "an unreported order blocks the next one");
        bridge.report({ id: first.id, outcome: "filled", fillPrice: 50000, ticket: "1" });
        assert.equal(bridge.claimNext("demo").id, second.id, "an open bitcoin trade does not block gold");
        bridge.report({ id: second.id, outcome: "filled", fillPrice: 4000, ticket: "2" });
        assert.equal(bridge.enqueueAgentOrder(bitcoin), null);
        bridge.reportClosed({ id: first.id, profit: 2 });
        assert.ok(bridge.enqueueAgentOrder(bitcoin));
        assert.throws(() => bridge.propose({ ...gold, symbol: "EURUSD" }), RangeError);
    } finally { bridge.close(); }
});

test("an order that cannot be sent now does not hold back the other market", () => {
    const bridge = openExecutionBridge(":memory:", { limits: loadLimits({}), automatic: true, symbols: ["BTCUSDT", "XAUUSD"] });
    try {
        bridge.enqueueAgentOrder(bitcoin);
        const second = bridge.enqueueAgentOrder(gold);
        assert.equal(bridge.claimNext("demo", order => order.symbol === "XAUUSD").id, second.id);
    } finally { bridge.close(); }
});

test("the daily loss limit pauses an automatic account until the next UTC day, and the owner's stop stays", () => {
    let now = START;
    const bridge = openExecutionBridge(":memory:", { limits: { ...loadLimits({}), maxDailyLoss: 30 }, automatic: true,
        symbols: ["BTCUSDT", "XAUUSD"], now: () => now });
    try {
        const lose = (order, profit) => {
            const { id } = bridge.enqueueAgentOrder(order);
            bridge.claimNext("demo");
            bridge.report({ id, outcome: "filled", fillPrice: order.referencePrice, ticket: "1" });
            bridge.reportClosed({ id, profit });
        };
        lose(bitcoin, -20);
        lose(gold, -10);
        assert.equal(bridge.status().dailyLossLimitReached, true);
        assert.equal(bridge.enqueueAgentOrder(gold), null);
        assert.equal(bridge.status().halted, false);
        now += 86_400_000;
        const next = bridge.enqueueAgentOrder(gold);
        assert.ok(next, "trading resumes the next day without the owner");
        bridge.setHalted(true);
        assert.equal(bridge.orders().find(order => order.id === next.id).status, "cancelled");
        now += 86_400_000;
        assert.equal(bridge.enqueueAgentOrder(gold), null, "the owner's stop is not lifted by a new day");
    } finally { bridge.close(); }
});

test("the daily loss limit is the chosen share of the balance, and nothing is sent before it is known", () => {
    const h = openDesk(), { bridge } = h.desk.desks[0];
    try {
        assert.equal(bridge.enqueueAgentOrder(gold), null, "no balance reported yet");
        for (const [lossPercent, amount] of [[5, 50], [10, 100], [15, 150], [20, 200], [30, 300], [50, 500], [5, 50]]) {
            h.report(0, "XAUUSD", { burst: false, account: { lossPercent } });
            assert.equal(bridge.status().limits.maxDailyLoss, amount);
        }
        for (const account of [{ lossPercent: 25 }, { lossPercent: "5" }, { dayStart: 0 }, { dayStart: null }]) {
            assert.throws(() => h.report(0, "XAUUSD", { account }), error => error.status === 400);
        }
        h.report(0, "XAUUSD", { burst: false, bid: 4000 });
        const order = bridge.enqueueAgentOrder({ ...gold, referencePrice: 4000.1 });
        bridge.claimNext("demo");
        bridge.report({ id: order.id, outcome: "filled", fillPrice: 4000, ticket: "1" });
        bridge.reportClosed({ id: order.id, profit: -50 });
        assert.equal(bridge.status().dailyLossLimitReached, true);
        assert.equal(bridge.enqueueAgentOrder(gold), null);
        assert.equal(h.desk.desks[1].bridge.status().dailyRealizedPnl, 0, "the other account is separate");
    } finally { h.close(); }
    const capped = openDesk({ env: { NEXUS_EXECUTION_MAX_DAILY_LOSS: "30" } });
    try {
        capped.report(0, "XAUUSD", { burst: false });
        assert.equal(capped.desk.desks[0].bridge.status().limits.maxDailyLoss, 30);
    } finally { capped.close(); }
    const live = openExecutionBridge(":memory:", { limits: loadLimits({}) });
    try { assert.throws(() => live.setDailyLoss(1000), RangeError); } finally { live.close(); }
});

test("the feed accepts a computer clock that is a little off, and refuses old or broken prices", () => {
    let now = START;
    const feed = createDemoFeed({ symbols: ["XAUUSD"], clock: () => now });
    const seconds = () => now / 1000, good = () => sample("XAUUSD", seconds());
    assert.equal(feed.view("XAUUSD").status, "waiting");
    const { candles, ...quoteOnly } = good();
    assert.equal(feed.accept(JSON.stringify(quoteOnly)).reply, "CANDLES\n");
    const first = feed.accept(JSON.stringify({ ...quoteOnly, candles }));
    assert.equal(first.reply, "OK\n");
    assert.equal(first.candles.length, 70);
    assert.equal(feed.accept(JSON.stringify({ ...quoteOnly, candles })).candles, null, "the same candle is not used twice");
    for (const skew of [-40, 40]) assert.equal(feed.accept(JSON.stringify({ ...quoteOnly, sentAt: seconds() + skew })).reply, "OK\n");
    now += 31_000;
    assert.equal(feed.view("XAUUSD").quote, undefined, "an old price is never used");
    for (const bad of ["", "[]", "null", JSON.stringify({ ...good(), symbol: "EURUSD" }), JSON.stringify({ ...good(), sentAt: seconds() - 61 }),
        JSON.stringify({ ...good(), quote: { bid: 2, ask: 1, time: seconds() } }), JSON.stringify({ ...good(), quote: undefined }),
        JSON.stringify({ ...good(), candles: good().candles.slice(0, 50) }),
        JSON.stringify({ ...good(), candles: good().candles.map(bar => ({ ...bar, time: bar.time + 120 })) })]) {
        assert.throws(() => feed.accept(bad), error => error.status === 400, bad.slice(0, 80));
    }
});

test("both brokers trade both markets on the report that brings the burst, without approvals", () => {
    const h = openDesk();
    try {
        for (const index of [0, 1]) for (const symbol of ["XAUUSD", "BTCUSDT"]) assert.equal(h.report(index, symbol), "OK\n");
        for (const { bridge } of h.desk.desks) {
            const orders = bridge.orders();
            assert.deepEqual(orders.map(order => order.symbol).sort(), ["BTCUSDT", "XAUUSD"]);
            assert.ok(orders.every(order => order.status === "approved" && order.side === "buy" && order.volume === 0.01));
            assert.match(orders[0].rationale, /^AI agent, daily loss up to 5%: زخم واضح \| M1 momentum: move \d+\.\d ATR, volume x3\.0$/);
        }
        assert.equal(h.model.questions.length, 2, "both accounts share one question per market");
    } finally { h.close(); }
});

test("quiet, costly, late and repeated bursts place nothing, and the reason is shown", () => {
    const cases = [[{ burst: false }, "no momentum"], [{ spread: 0.9 }, "spread too high for this move, or the move has failed"],
        [{ bid: 4000.2 }, "spread too high for this move, or the move has failed"]];
    for (const [options, reason] of cases) {
        const h = openDesk();
        try {
            h.report(0, "XAUUSD", options);
            assert.equal(decision(h.desk.desks[0], "XAUUSD"), reason);
            assert.equal(h.desk.desks[0].bridge.orders().length, 0);
        } finally { h.close(); }
    }
    const h = openDesk();
    try {
        h.advance(50_000);
        h.report(0, "XAUUSD");
        assert.equal(decision(h.desk.desks[0], "XAUUSD"), "late candle");
        h.advance(10_000);
        h.report(0, "XAUUSD");
        const { bridge } = h.desk.desks[0], [order] = bridge.orders();
        h.advance(60_000);
        h.report(0, "XAUUSD");
        assert.equal(bridge.orders()[0].status, "expired", "an order nobody collected lasts one minute");
        assert.equal(decision(h.desk.desks[0], "XAUUSD"), "resting after the last trade");
        h.advance(300_000);
        h.report(0, "XAUUSD");
        assert.equal(bridge.orders().length, 2);
        assert.notEqual(bridge.orders()[0].id, order.id);
    } finally { h.close(); }
});

test("only an exact, allowed answer is a decision, and falling momentum stops at 15%", () => {
    const enter = risk => JSON.stringify({ action: "enter", risk, why: "سبب" });
    for (const risk of [5, 10, 15, 20, 30, 50]) assert.equal(parseDecision(enter(risk), "buy").risk, risk);
    for (const risk of [5, 10, 15]) assert.equal(parseDecision(enter(risk), "sell").risk, risk);
    for (const risk of [20, 30, 50]) assert.equal(parseDecision(enter(risk), "sell"), null);
    assert.deepEqual(parseDecision('```json\n{"action":"wait","why":"x"}\n```', "buy"), { action: "wait", why: "x" });
    for (const bad of [null, "", "buy", "[]", "null", enter(7), enter("20"), enter(100), '{"action":"enter","risk":20}', '{"action":"sell","risk":5,"why":"x"}', enter(5) + " done"]) {
        assert.equal(parseDecision(bad, "buy"), null, String(bad));
    }
});

test("the agent decides: its level reaches the order, and waiting, failing or a broken answer trades nothing", () => {
    const run = (reply, options) => {
        const h = openDesk({ model: fakeModel(reply) });
        try {
            h.report(0, "XAUUSD", options);
            const [desk] = h.desk.desks, [order] = desk.bridge.orders();
            return { note: decision(desk, "XAUUSD"), order, risk: order && desk.riskOf(order.id) };
        } finally { h.close(); }
    };
    const top = { account: { lossPercent: 50 } };
    const strong = run(says({ action: "enter", risk: 50, why: "قوي" }), top);
    assert.equal(strong.risk, 50);
    assert.equal(strong.order.volume, 0.01, "the level never changes the size");
    assert.equal(run(says({ action: "enter", risk: 50, why: "قوي" }), { account: { lossPercent: 15 } }).risk, 15, "the owner's ceiling wins");
    assert.equal(run(says({ action: "enter", risk: 15, why: "هابط" }), { ...top, direction: -1 }).order.side, "sell");
    for (const [reply, reason] of [[says({ action: "wait", why: "متضارب" }), "the AI agent chose to wait: متضارب"], [{ status: "failed" }, "the AI agent's model failed"],
        [{ status: "completed", text: "I would buy" }, "the AI agent's answer was not usable"]]) {
        const { note, order } = run(reply, top);
        assert.equal(note, reason);
        assert.equal(order, undefined);
    }
    assert.equal(run(says({ action: "enter", risk: 30, why: "x" }), { ...top, direction: -1 }).order, undefined, "30% is not allowed for falling momentum");
});

test("a slow answer is used on the next report, and is dropped after a minute or when the price has gone", () => {
    const start = () => {
        const h = openDesk({ model: fakeModel({ status: "running" }) });
        h.report(0, "XAUUSD", { account: { lossPercent: 50 } });
        assert.equal(decision(h.desk.desks[0], "XAUUSD"), "waiting for the AI agent");
        h.advance(20_000);
        h.model.reply = says({ action: "enter", risk: 30, why: "صاعد" });
        return h;
    };
    const later = (h, bid) => {
        const { candles, ...quoteOnly } = sample("XAUUSD", h.seconds(), { bid, account: { lossPercent: 50 } });
        h.desk.desks[0].accept(JSON.stringify(quoteOnly));
        return decision(h.desk.desks[0], "XAUUSD");
    };
    for (const [wait, bid, expected, orders] of [[0, 4010.5, /^buy order queued by the AI agent, daily loss up to 30%/, 1], [0, 4013.5, /^the price moved away/, 0],
        [0, 4007.5, /^spread too high for this move, or the move has failed$/, 0], [41_000, 4010, /^the AI agent did not answer in time$/, 0]]) {
        const h = start();
        try {
            h.advance(wait);
            assert.match(later(h, bid), expected);
            assert.equal(h.desk.desks[0].bridge.orders().length, orders);
            assert.equal(h.model.questions.length, 1);
        } finally { h.close(); }
    }
});

test("an earlier loss blocks a trade at a level it has already passed, but not at a higher one", () => {
    for (const [risk, orders] of [[5, 1], [20, 2]]) {
        const h = openDesk({ model: fakeModel(says({ action: "enter", risk, why: "x" })) }), { bridge } = h.desk.desks[0], account = { lossPercent: 50 };
        try {
            h.report(0, "BTCUSDT", { burst: false, account });
            const { id } = bridge.enqueueAgentOrder(bitcoin);
            bridge.claimNext("demo");
            bridge.report({ id, outcome: "filled", fillPrice: 50000, ticket: "1" });
            bridge.reportClosed({ id, profit: -60 });
            h.report(0, "XAUUSD", { account });
            assert.equal(bridge.orders().length, orders);
        } finally { h.close(); }
    }
});

test("gold and bitcoin on every account share one memory that survives a restart and holds no account numbers", () => {
    const db = new Database(":memory:"), account = { lossPercent: 50 }, mindOf = text => JSON.parse(text.split("\n").at(-1)).mind;
    const first = createDemoDesk({ db, secret, runtime: fakeModel(says({ action: "enter", risk: 30, why: "اختراق الذهب" })), env, clock: () => START, ledgerPath: () => ":memory:" });
    first.desks[0].accept(JSON.stringify(sample("XAUUSD", START / 1000, { account })));
    const { bridge } = first.desks[0], { id } = bridge.claimNext("demo");
    bridge.report({ id, outcome: "filled", fillPrice: 4010, ticket: "1" });
    assert.deepEqual(first.desks[0].state().open, ["XAUUSD buy"]);
    bridge.reportClosed({ id, profit: -20 });
    assert.deepEqual(first.desks[0].state(), { todayPercent: -2, open: [], lastResults: ["XAUUSD buy -20"] });
    first.close();
    const model = fakeModel(says({ action: "wait", why: "خسارة سابقة" }));
    const second = createDemoDesk({ db, secret, runtime: model, others: () => ({ paper_room: { open: ["PAXG-USDT"] } }), env, clock: () => START + 60_000, ledgerPath: () => ":memory:" });
    try {
        second.desks[1].accept(JSON.stringify(sample("BTCUSDT", START / 1000 + 60, { account })));
        const mind = mindOf(model.questions[0]);
        assert.deepEqual(mind.decisions, [{ minutesAgo: 1, symbol: "XAUUSD", direction: "buy", action: "enter", risk: 30, why: "اختراق الذهب" }]);
        assert.deepEqual(mind.accounts.map(item => item.account), ["A", "B"]);
        assert.deepEqual(mind.others, { paper_room: { open: ["PAXG-USDT"] } });
        assert.equal(second.mind().decisions[0].why, "خسارة سابقة", "the other agents see this desk's decisions too");
        for (const hidden of [gtc.login, gtc.server, tickmill.login, tickmill.server]) assert.ok(!model.questions[0].includes('"' + hidden + '"'));
    } finally { second.close(); }
    const fill = db.prepare("INSERT INTO mt5_demo_decisions VALUES (?, ?, 'XAUUSD', 'buy', 'wait', NULL, ?)");
    for (let i = 0; i < 9; i++) fill.run("k" + i, START + 100_000 + i, "س".repeat(200));
    const long = fakeModel(), third = createDemoDesk({ db, secret, runtime: long, env, clock: () => START + 120_000, ledgerPath: () => ":memory:" });
    try {
        third.desks[0].accept(JSON.stringify(sample("BTCUSDT", START / 1000 + 120, { account })));
        assert.ok(long.questions[0].length <= 4000 && mindOf(long.questions[0]).decisions.length > 0);
    } finally { third.close(); db.close(); }
});

test("the agent's last answer stays readable after later minutes and after a restart", () => {
    const db = new Database(":memory:"), h = openDesk({ db, model: fakeModel(says({ action: "wait", why: "متضارب" })) });
    const gold = desk => desk.desks[0].markets().find(market => market.symbol === "XAUUSD");
    const waited = { at: new Date(START).toISOString(), side: "sell", decision: "the AI agent chose to wait: متضارب" };
    assert.equal(gold(h.desk).answer, null, "nothing was asked yet");
    h.report(0, "XAUUSD", { direction: -1 });
    assert.deepEqual(gold(h.desk).answer, waited);
    h.advance(60_000);
    h.report(0, "XAUUSD", { burst: false });
    assert.equal(gold(h.desk).decision, "no momentum");
    assert.deepEqual(gold(h.desk).answer, waited);
    assert.equal(h.desk.desks[0].markets().find(market => market.symbol === "BTCUSDT").answer, null, "each market has its own");
    h.desk.close();
    const again = createDemoDesk({ db, secret, runtime: fakeModel(), env, clock: () => START + 120_000, ledgerPath: () => ":memory:" });
    try { assert.deepEqual(gold(again).answer, { ...waited, saved: true }, "read from the saved decisions"); }
    finally { again.close(); db.close(); }
});

test("a real account never shows a reply saved from another account", () => {
    const db = new Database(":memory:"), live = { NEXUS_MT5_LIVE_AGENT_ENABLED: "true", NEXUS_MT5_LIVE_EA_SECRET: "live-desk-test-" + "b".repeat(40),
        NEXUS_MT5_LIVE_ACCOUNTS: JSON.stringify([{ login: "333", server: "Tickmill-Live" }]) };
    const h = openDesk({ db, env: live });
    try {
        db.prepare("INSERT INTO mt5_demo_decisions VALUES ('k', ?, 'XAUUSD', 'buy', 'enter', 5, 'زخم')").run(START);
        const answers = mode => h.desk.desks.filter(desk => desk.account.mode === mode).map(desk => desk.markets().find(market => market.symbol === "XAUUSD").answer);
        assert.equal(answers("demo")[0].decision, "the AI agent chose to enter: زخم");
        assert.deepEqual(answers("live"), [null]);
    } finally { h.close(); }
});

test("a missing answer is kept as the last answer, but a question still open is not", () => {
    const h = openDesk({ model: fakeModel({ status: "running" }) }), gold = () => h.desk.desks[0].markets().find(market => market.symbol === "XAUUSD");
    try {
        h.report(0, "XAUUSD");
        assert.equal(gold().decision, "waiting for the AI agent");
        assert.equal(gold().answer, null);
        h.advance(61_000);
        h.report(0, "XAUUSD", { burst: false });
        assert.deepEqual(gold().answer, { at: new Date(START + 61_000).toISOString(), side: "buy", decision: "the AI agent did not answer in time" });
    } finally { h.close(); }
});

test("without a model, or after the day's questions are used, nothing is asked and nothing trades", () => {
    const h = openDesk({ model: { ...fakeModel(), ready: () => false } });
    try {
        h.report(0, "XAUUSD");
        assert.equal(decision(h.desk.desks[0], "XAUUSD"), "the AI agent is not available");
        assert.equal(h.desk.desks[0].bridge.orders().length, 0);
    } finally { h.close(); }
    let now = START;
    const agent = createDemoAgent({ runtime: fakeModel(), db: new Database(":memory:"), clock: () => now }), candles = candlesAt(START / 1000), signal = momentumSignal(candles);
    const ask = i => agent.ask("XAUUSD", signal, candles.map(bar => ({ ...bar, time: bar.time + i * 60 })), { bid: 4010, ask: 4010.1 });
    for (let i = 0; i < 60; i++) assert.ok(ask(i));
    assert.equal(ask(60), null);
    now += 86_400_000;
    assert.ok(ask(61), "a new day");
});

test("the owner's stop covers every account, including one listed later", () => {
    const db = new Database(":memory:"), one = JSON.stringify([gtc]);
    const first = createDemoDesk({ db, secret, env: { ...env, NEXUS_MT5_DEMO_ACCOUNTS: one }, ledgerPath: () => ":memory:" });
    first.setHalted(true);
    assert.throws(() => first.setHalted("yes"), RangeError);
    first.close();
    const second = createDemoDesk({ db, secret, env, ledgerPath: () => ":memory:" });
    try {
        assert.deepEqual(second.desks.map(desk => desk.bridge.status().halted), [true, true]);
        second.desks[1].accept(JSON.stringify(sample("XAUUSD", Math.floor(Date.now() / 1000), { })));
        assert.equal(second.desks[1].bridge.orders().length, 0);
        second.setHalted(false);
        assert.deepEqual(second.desks.map(desk => desk.bridge.status().halted), [false, false]);
    } finally { second.close(); db.close(); }
});

test("a market without its own spread and drift limits is not traded", () => {
    const h = openDesk({ env: { NEXUS_MT5_MAX_SPREAD_GOLD: "" } });
    try {
        for (const { symbols } of h.desk.desks) assert.deepEqual(symbols, ["BTCUSDT", "BTCUSD"]);
    } finally { h.close(); }
    const none = openDesk({ env: { NEXUS_MT5_MAX_SPREAD_GOLD: "", NEXUS_MT5_MAX_SPREAD: "" } });
    try { assert.equal(none.desk, null); } finally { none.close(); }
});

test("a price that ran away or fell back after the decision stops the order from being sent", () => {
    const h = openDesk();
    try {
        h.report(0, "XAUUSD");
        const { bridge, canSend, accept } = h.desk.desks[0], price = bid => {
            const { candles, ...quoteOnly } = sample("XAUUSD", h.seconds(), { bid });
            accept(JSON.stringify(quoteOnly));
        };
        h.advance(5_000);
        price(4014);
        assert.equal(bridge.claimNext("demo", canSend), null);
        price(4010);
        h.advance(31_000);
        assert.equal(bridge.claimNext("demo", canSend), null, "no fresh price");
        price(4010);
        assert.ok(bridge.claimNext("demo", canSend));
    } finally { h.close(); }
});

test("each terminal reaches only its own account, and a real account reaches none", async t => {
    const db = new Database(":memory:");
    const desk = createDemoDesk({ db, secret, env, ledgerPath: () => ":memory:" });
    const app = express();
    app.use("/api/execution/ea", createEaRouter(null, { desks: desk.desks }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(async () => { await new Promise(resolve => server.close(resolve)); desk.close(); db.close(); });
    let count = 0;
    const send = async (route, identity, body = "", key = secret) => {
        const path = "/api/execution/ea" + route, payload = JSON.stringify(identity) + "\n" + body;
        const timestamp = String(Math.floor(Date.now() / 1000)), nonce = "demodesktestnonce" + (++count);
        const hash = createHash("sha256").update(payload).digest("hex");
        const signature = createHmac("sha256", key).update([timestamp, nonce, "POST", path, hash].join("\n")).digest("hex");
        const reply = await fetch("http://127.0.0.1:" + server.address().port + path, { method: "POST", body: payload, headers: {
            "content-type": "text/plain", "x-nexus-timestamp": timestamp, "x-nexus-nonce": nonce, "x-nexus-signature": signature } });
        return { status: reply.status, text: await reply.text() };
    };
    const a = ["demo", gtc.login, gtc.server], b = ["demo", tickmill.login, tickmill.server];
    const market = options => JSON.stringify(sample("XAUUSD", Math.floor(Date.now() / 1000), options));

    assert.equal((await send("/next", ["live", gtc.login, gtc.server])).status, 403);
    assert.equal((await send("/next", ["demo", gtc.login, tickmill.server])).status, 403);
    assert.equal((await send("/next", a, "", "wrong-secret-" + "b".repeat(40))).status, 401);
    assert.deepEqual(await send("/market", a, market({ burst: false, bid: 4000 })), { status: 200, text: "OK\n" });
    assert.equal(desk.desks[0].feed.view("XAUUSD").status, "connected");
    assert.equal(desk.desks[1].feed.view("XAUUSD").status, "waiting");
    assert.equal((await send("/market", a, "{")).status, 400);

    const order = desk.desks[0].bridge.enqueueAgentOrder({ ...gold, referencePrice: 4000.1 });
    assert.equal((await send("/next", b)).text, "NONE\n");
    assert.match((await send("/next", a)).text, new RegExp("^ORDER\\nid=" + order.id + "\\nside=buy\\nsymbol=XAUUSD\\nvolume=0.01\\nsl=3990\\ntp=4030\\nrisk=5\\n$"));
    assert.equal((await send("/next", a)).text, "RECONCILE " + order.id + "\n");
    assert.equal((await send("/report", b, "id=" + order.id + "\noutcome=filled\nprice=4000\nticket=1\n")).status, 404);
    assert.equal((await send("/report", a, "id=" + order.id + "\noutcome=filled\nprice=4000\nticket=1\n")).text, "OK\n");
    assert.equal((await send("/closed", a, "id=" + order.id + "\nprofit=-4.5\n")).text, "OK\n");
    assert.equal(desk.desks[0].bridge.status().dailyRealizedPnl, -4.5);
});
