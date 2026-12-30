"use strict";

// Walks through every state the gold order queue can reach, instead of a few chosen cases: from each state it tries every
// event once more, until no new state appears. The rules below must hold after every single event.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openExecutionBridge, loadLimits, ExecutionError } = require("../services/executionBridge");

const START = Date.UTC(2027, 0, 4), MINUTE = 60_000, GOLD = "XAUUSD";
const order = side => ({ symbol: GOLD, side, volume: 0.01, referencePrice: 4000, stopLoss: side === "buy" ? 3995 : 4005, takeProfit: side === "buy" ? 4010 : 3990 });
const limits = loadLimits({ NEXUS_EXECUTION_MAX_DAILY_LOSS: "10" });

// file is given only when the ledger has to survive a restart.
function world(most, file = ":memory:") {
    const state = { now: START, handed: [], ticket: 0 };
    const start = () => openExecutionBridge(file, { limits, now: () => state.now, symbols: [GOLD], automatic: true, mostOpen: () => most });
    let bridge = start();
    const rows = (status, all = bridge.orders(200)) => all.filter(row => row.status === status);
    const open = all => rows("filled", all).filter(row => row.closed_at === null).reverse(); // oldest first
    const fill = row => row && bridge.report({ id: row.id, outcome: "filled", fillPrice: 4000, ticket: String(++state.ticket) });
    const close = profit => { const [row] = open(); if (row) bridge.reportClosed({ id: row.id, profit }); };
    const events = {
        "agent buys": () => bridge.enqueueAgentOrder(order("buy")),
        "agent sells": () => bridge.enqueueAgentOrder(order("sell")),
        "owner's own buy": () => bridge.approve(bridge.propose(order("buy")).id),
        "owner's own sell": () => bridge.approve(bridge.propose(order("sell")).id),
        "terminal asks": () => { const row = bridge.claimNext("demo"); if (row) state.handed.push(row); },
        "broker fills": () => fill(rows("dispatched")[0]),
        "broker refuses": () => { const [row] = rows("dispatched"); if (row) bridge.report({ id: row.id, outcome: "failed", error: "refused" }); },
        "fill reported twice": () => { const [row] = open(); if (row) assert.equal(bridge.report({ id: row.id, outcome: "filled", fillPrice: 4000, ticket: row.ticket }).duplicate, true); },
        "a trade closes": () => close(1),
        "a trade loses the day": () => close(-1000),
        "owner stops": () => bridge.setHalted(true),
        "owner starts": () => bridge.setHalted(false),
        "sixteen minutes pass": () => { state.now += 16 * MINUTE; }
    };
    const view = () => {
        const all = bridge.orders(200), sent = rows("dispatched", all), held = open(all), waiting = rows("approved", all), { halted, dailyLossLimitReached } = bridge.status();
        return { buys: waiting.filter(row => row.side === "buy").length, sells: waiting.filter(row => row.side === "sell").length,
            sent: sent.length, open: held.length, sides: [...new Set([...held, ...sent].map(row => row.side))].sort().join("+"), halted, lost: dailyLossLimitReached };
    };
    return {
        state, view, events, close: () => bridge.close(), restart() { bridge.close(); bridge = start(); },
        run(name) { try { events[name](); } catch (error) { if (!(error instanceof ExecutionError)) throw error; } }
    };
}

function check(before, after, name, { handed }, most) {
    const now = JSON.stringify(after);
    assert.ok(after.open + after.sent <= most, `more than ${most} trades: ${now}`);
    assert.ok(after.sides !== "buy+sell", `a buy and a sell at the same time: ${now}`);
    assert.ok(after.sent <= 1, `two orders on their way: ${now}`);
    assert.equal(new Set(handed.map(row => row.id)).size, handed.length, "an order was handed out twice");
    for (const row of handed) assert.ok(row.side === "buy" ? row.stop_loss < row.reference_price : row.stop_loss > row.reference_price, "an order without its stop");
    if (name === "terminal asks" && (before.halted || before.lost)) assert.equal(after.sent, before.sent, "an order left while stopped");
}

// Returns every state reached, each with the shortest way to it.
function explore(most, allowed = most) {
    const first = world(most), seen = new Map([[JSON.stringify(first.view()), []]]), queue = [[]], names = Object.keys(first.events);
    let tried = 0;
    first.close();
    for (const way of queue) {
        // An event that leaves the state as it was leaves the world usable for the next event, so only changes cost a replay.
        let here = null, path = [];
        try {
            for (const name of names) {
                if (!here) { here = world(most); path = [...way]; for (const step of way) here.run(step); }
                const before = here.view();
                here.run(name);
                path.push(name);
                const after = here.view(), key = JSON.stringify(after);
                tried++;
                try { check(before, after, name, here.state, allowed); } catch (error) { error.message += ` | way: ${path.join(", ")}`; throw error; }
                if (!seen.has(key)) { seen.set(key, path); queue.push(path); }
                if (key !== JSON.stringify(before)) { here.close(); here = null; }
            }
        } finally { here?.close(); }
    }
    return { seen, tried };
}

for (const most of [1, 4, 10]) test(`no order of events opens more than ${most} gold trade${most > 1 ? "s" : ""}, or a buy beside a sell`, t => {
    const { seen, tried } = explore(most), states = [...seen.keys()].map(key => JSON.parse(key));
    assert.equal(Math.max(...states.map(state => state.open)), most, "the walk must reach the limit itself");
    assert.ok(states.some(state => state.lost) && states.some(state => state.halted) && states.some(state => state.buys && state.sells));
    t.diagnostic(`${seen.size} states, ${tried} steps checked`);
});

test("the walk does find a broken limit, so its silence means something", () => {
    assert.throws(() => explore(3, 2), /more than 2 trades/);
});

test("a restart forgets neither open trades nor an order on its way", t => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "miracle-ledger-")), here = world(4, path.join(folder, "orders.db"));
    t.after(() => { here.close(); fs.rmSync(folder, { recursive: true, force: true }); });
    for (let i = 0; i < 3; i++) for (const step of ["agent buys", "terminal asks", "broker fills"]) here.run(step);
    for (const step of ["agent buys", "terminal asks"]) here.run(step);
    const before = here.view();
    assert.deepEqual([before.open, before.sent], [3, 1]);
    here.restart();
    assert.deepEqual(here.view(), before);
    for (const step of ["agent buys", "terminal asks"]) here.run(step);
    assert.deepEqual(here.view(), before, "full: nothing new after the restart");
});
