"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createTradingMind, arenaMemory } = require("../services/tradingMind");
const { createArena, PLAYERS } = require("../services/arena");

const runtimeOf = sent => ({ ready: () => true, submit: (owner, input) => { sent.push([owner, input]); return "task"; } });

test("each agent is shown the others, never itself, and its own question stays last", () => {
    const mind = createTradingMind(), sent = [];
    mind.add("paper_room", () => ({ open: ["PAXG-USDT"] }));
    mind.add("mt5_demo", () => ({ accounts: [{ account: "A", todayPercent: -2 }] }));
    mind.add("arena", () => null);
    const room = mind.share(runtimeOf(sent), "paper_room");
    assert.equal(room.submit(1, "Question"), "task");
    assert.equal(room.ready(), true);
    const [[owner, input]] = sent;
    assert.equal(owner, 1);
    assert.ok(input.includes('{"mt5_demo":{"accounts":[{"account":"A","todayPercent":-2}]}}') && !input.includes("PAXG"));
    assert.ok(input.endsWith("\nQuestion"));
});

test("no memory, a long question or a broken source never stops an agent from asking", t => {
    t.mock.method(console, "error", () => {});
    const mind = createTradingMind(), sent = [], room = mind.share(runtimeOf(sent), "paper_room");
    room.submit(1, "alone");
    mind.add("arena", () => { throw new Error("broken"); });
    room.submit(1, "broken");
    mind.add("mt5_demo", () => ({ open: ["XAUUSD buy"] }));
    room.submit(1, "x".repeat(3990));
    assert.deepEqual(sent.map(([, input]) => input), ["alone", "broken", "x".repeat(3990)]);
});

test("the arena's thinking player is read from its own tables", () => {
    const db = new Database(":memory:"), arena = createArena(db, { market: {} }), player = PLAYERS.find(p => p.asks).id;
    try {
        db.prepare("INSERT OR IGNORE INTO arena_state(id,started,hour,task,asked,note) VALUES (1,NULL,0,NULL,0,NULL)").run();
        db.prepare("UPDATE arena_state SET note=NULL").run();
        assert.equal(arenaMemory(db, player), null);
        db.prepare("UPDATE arena_state SET note='فضّل ألا يشتري'").run();
        assert.deepEqual(arenaMemory(db, player), { open: [], note: "فضّل ألا يشتري" });
    } finally { arena.close(); db.close(); }
});
