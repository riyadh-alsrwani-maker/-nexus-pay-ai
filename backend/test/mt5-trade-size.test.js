"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createDemoDesk } = require("../services/mt5DemoDesk");
const { createDemoAgent, parseDecision } = require("../services/mt5DemoAgent");
const { countVotes } = require("../services/aiCouncil");
const { parseAgentLots, sizesFor } = require("../services/mt5TradeSize");

const MIDNIGHT = Date.UTC(2027, 0, 13, 22) / 1000; // 0:00 broker time
const at = (hour, minute = 0) => MIDNIGHT + hour * 3600 + minute * 60;

// The Asia range is 3990 to 4010, so the stop of the break at 9:45 is 20 dollars: about 20.1 for one contract with the spread.
function day() {
    const bars = [];
    for (let time = at(1); time < at(9, 45); time += 60) {
        const close = time >= at(9, 40) ? 4012 : 4000, edge = time === at(5) ? 10 : 1;
        bars.push({ time, open: close, close, high: close + edge, low: close - edge, volume: 100 });
    }
    return bars;
}

function run(t, { lots, balance = 10_000, lossPercent = 5, answer, practice = false, cap }) {
    const state = { now: 0, asked: [] }, db = new Database(":memory:");
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: (_owner, _agent, text, options) => "task-" + state.asked.push({ text, options }),
        result: () => ({ status: "completed", text: JSON.stringify(answer) }) };
    const env = { NEXUS_MT5_DEMO_ACCOUNTS: '[{"login":"222","server":"Tickmill-Demo"}]', NEXUS_MT5_MAX_SPREAD_GOLD: "1", NEXUS_MT5_MAX_DRIFT_GOLD: "3",
        NEXUS_MT5_HIGH_RISK: "asia", ...(lots ? { NEXUS_MT5_AGENT_LOTS: lots } : {}), ...(cap ? { NEXUS_EXECUTION_MAX_DAILY_LOSS: cap } : {}) };
    const made = createDemoDesk({ db, secret: "s".repeat(40), runtime, env, clock: () => state.now, ledgerPath: () => ":memory:" }), [main] = made.desks;
    t.after(() => { made.close(); db.close(); });
    if (practice) made.setPractice(true);
    const bars = day();
    for (let i = 69; i < bars.length; i++) {
        state.now = (bars[i].time + 60) * 1000;
        main.accept(JSON.stringify({ symbol: "XAUUSD", sentAt: bars[i].time + 60, account: { dayStart: balance, lossPercent },
            quote: { bid: bars[i].close, ask: bars[i].close + 0.1, time: bars[i].time + 60 }, candles: bars.slice(i - 69, i + 1) }));
    }
    return { orders: main.bridge.orders(), asked: state.asked, note: main.markets()[0].decision };
}
const enter = (contracts, risk = 5) => ({ action: "enter", risk, contracts, why: "كسر واضح" });

test("the setting is the largest lot the agent may choose, and off when empty", () => {
    assert.equal(parseAgentLots(undefined), null);
    assert.equal(parseAgentLots("1"), 100);
    assert.equal(parseAgentLots("0.2"), 20);
    for (const wrong of ["0", "1.5", "2", "abc", "0.015", "-1"]) assert.throws(() => parseAgentLots(wrong), RangeError, wrong);
});

test("the choices are only those whose loss at the stop fits the budget", () => {
    assert.deepEqual(sizesFor({ budget: 500, loss: 20.1, most: 100 }), [1, 2, 5, 10, 20]);
    assert.deepEqual(sizesFor({ budget: 500, loss: 20.1, most: 5 }), [1, 2, 5]);
    assert.deepEqual(sizesFor({ budget: 10, loss: 48, most: 100 }), []);
    assert.deepEqual(sizesFor({ budget: NaN, loss: 48, most: 100 }), []);
});

test("the agent chooses the size of a high-risk trade", t => {
    const { orders, asked } = run(t, { lots: "1", answer: enter(5) });
    assert.equal(orders.length, 1);
    assert.equal(orders[0].volume, 0.05);
    // The price may run a quarter of the stop before the order is filled, so one contract counts as 25.1 dollars.
    assert.deepEqual(asked[0].options.decisionSizes, [1, 2, 5], "2% of 10,000 dollars");
    assert.match(asked[0].text, /"contracts":number/);
    assert.match(asked[0].text, /Allowed now: 1, 2, 5\./);
    assert.match(asked[0].text, /never give them as a reason: Asia's own direction/, "it gets what was measured about gold");
    assert.ok(asked[0].text.length <= 4000, "the task queue takes 4000 characters, not " + asked[0].text.length);
});

test("a size outside the list is not an answer, so there is no trade", t => {
    for (const contracts of [50, 100, 0, 3, "20", undefined]) {
        const { orders, note } = run(t, { lots: "1", answer: enter(contracts) });
        assert.equal(orders.length, 0, String(contracts));
        assert.equal(note, "the AI agent's answer was not usable");
    }
});

test("a small wallet gets no trade when one contract would already lose too much", t => {
    const { orders, asked, note } = run(t, { lots: "1", balance: 100, answer: enter(1) });
    assert.equal(orders.length, 0);
    assert.equal(asked.length, 0, "the question would be a waste");
    assert.equal(note, "the balance is too small for this stop");
});

test("no trade may lose more than 2% of the wallet, even with a higher daily limit", t => {
    const { asked } = run(t, { lots: "1", balance: 5000, lossPercent: 50, answer: enter(2, 10) });
    assert.deepEqual(asked[0].options.decisionSizes, [1, 2], "100 dollars at about 25 a contract, on the steps 1, 2, 5");
});

test("the owner's fixed daily limit in dollars also limits the size", t => {
    const { asked } = run(t, { lots: "1", cap: "60", answer: enter(2) });
    assert.deepEqual(asked[0].options.decisionSizes, [1, 2]);
});

test("the question fits the task queue even with four accounts and full lessons", () => {
    const db = new Database(":memory:"), sent = [], why = "س".repeat(200);
    let now = MIDNIGHT * 1000;
    const lessons = ["asiaBreakout", "quickBreak", "vwapBounce"].flatMap(setup => ["buy", "sell"].map(side =>
        ({ setup, side, trades: 120, won: 44, net: -1234.56, lossesInARow: 12 })));
    const accounts = Array.from("ABCD", account => ({ account, type: "demo", todayPercent: -12.34, open: ["XAUUSD buy", "BTCUSD sell"],
        lastResults: Array(4).fill("XAUUSD sell -1234.56"), lessons }));
    const agent = createDemoAgent({ db, clock: () => now, accounts: () => accounts, others: () => ({ paper_room: { minutesAgo: 5, note: why }, arena: { minutesAgo: 9, note: why } }),
        runtime: { activeOwnerId: () => 1, ready: () => true, submit: (_owner, _agent, text) => "t" + sent.push(text),
            result: () => ({ status: "completed", text: JSON.stringify({ ...enter(1), why }) }) } });
    const signal = { rule: "asiaBreakout", side: "buy", atr: 2.3, level: 3540.12, moveAtr: 1.84, volumeRatio: 1.42, fixed: { stop: 148.24, target: 51.88 } };
    for (let i = 0; i < 8; i++) {
        now += 600_000;
        const candles = Array.from({ length: 70 }, (_, k) => ({ time: now / 1000 - (70 - k) * 60, open: 3544.12, high: 3545.33, low: 3543.21, close: 3544.87, volume: 100 }));
        agent.answer(agent.ask("XAUUSD", signal, candles, { bid: 3544.87, ask: 3544.99 }, "", { sizes: [1, 2, 5, 10, 20, 50, 100], loss: 148.36 }));
    }
    db.close();
    const longest = Math.max(...sent.map(text => text.length));
    assert.ok(longest <= 4000, "longest " + longest);
    assert.ok(sent.every(text => JSON.parse(text.split("\n").at(-1)).mind.accounts.length === 4), "every account is still named");
});

test("without the setting, and in practice, the size stays 0.01", t => {
    const plain = run(t, { answer: { action: "enter", risk: 5, why: "كسر" } });
    assert.equal(plain.orders[0].volume, 0.01);
    assert.equal(plain.asked[0].options.decisionSizes, undefined);
    assert.doesNotMatch(plain.asked[0].text, /"contracts":number/);
    assert.equal(run(t, { lots: "1", practice: true, answer: enter(20) }).orders[0].volume, 0.01);
});

test("a council trades the smallest size among those who agree", () => {
    const vote = (member, contracts) => ({ member, decision: parseDecision(JSON.stringify(enter(contracts)), "buy", [1, 2, 5]) });
    assert.equal(countVotes([vote("anthropic", 5), vote("openai", 2), { member: "google", decision: null }]).contracts, 2);
    assert.equal("contracts" in countVotes([{ member: "openai", decision: { action: "enter", risk: 5, why: "x" } }]), false);
});
