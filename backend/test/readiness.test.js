"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readiness } = require("../services/readiness");
const DAY = 86_400_000, zero = Date.parse("2027-01-03T00:00:00Z");
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, noise = () => rnd() + rnd() + rnd() + rnd() - 2;
const year = (count, days, edge, spread = 0.03) => { const shared = Array.from({ length: 60 }, () => noise() * 0.01); return Array.from({ length: count }, (_, i) => { const at = zero + (i + 0.5) / count * days * DAY; return { status: "closed", spend: 100, bought: 100, sold: 100 * (1 + edge + 0.002 + shared[Math.floor((at - zero) / DAY / 7)] + noise() * spread), openedAt: new Date(i ? at - DAY / 2 : zero).toISOString(), closedAt: new Date(at).toISOString() }; }); };
const calm = Array(8).fill({ state: "unproven", stopped: false }), exam = (trades, days, audits = calm) => readiness({ trades, budget: 1000, audits, clock: () => zero + days * DAY });

test("the exam starts closed, and a lucky start does not pass it", () => {
    const empty = readiness({ trades: [], budget: 1000 }); assert.equal(empty.state, "studying"); assert.ok(empty.checks.every(c => !c.pass));
    assert.equal(exam(year(60, 30, 0.05), 31).state, "studying");
});
test("a real edge passes, and a bad report or lost orders still stop it", () => {
    const good = year(300, 200, 0.02); assert.equal(exam(good, 201).state, "passed");
    assert.equal(exam(good, 201, [{ state: "harmful", stopped: true }, ...calm]).state, "failed"); assert.equal(exam(good, 201, []).state, "failed");
    assert.equal(exam([...good, ...Array(20).fill({ ...good[0], status: "refused", bought: null, sold: null })], 201).state, "failed");
});
test("trading without an edge almost never passes", () => {
    let passed = 0; for (let i = 0; i < 1000; i++) passed += exam(year(300, 200, 0), 201).state === "passed";
    assert.ok(passed <= 10, String(passed)); console.log("no-edge passes per 1000:", passed);
});
test("a demo account without keys has no exam", () => {
    const Database = require("better-sqlite3"); assert.equal(require("../services/okxDemo").createOkxDemo(new Database(":memory:"), { config: null }).exam([]), null);
});
