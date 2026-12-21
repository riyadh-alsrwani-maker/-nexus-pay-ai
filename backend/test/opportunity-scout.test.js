"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { agentById } = require("../agents/registry");
const { createStoreStudio } = require("../routes/storeStudio");

test("opportunity scout may use an owner-enabled cloud model and reads only compact store evidence", () => {
    const scout = agentById.get("OPPORTUNITY_SCOUT");
    assert.ok(scout.allowedProviders.includes("anthropic"));
    assert.match(scout.description, /never promise revenue/);

    const db = new Database(":memory:");
    const now = Date.parse("2026-12-21T12:00:00Z");
    const studio = createStoreStudio(db, { clock: () => now, auth: (_req, _res, next) => next() });
    const empty = studio.evidence();
    assert.deepEqual(empty.map(item => item.type), ["configured_markets"]);
    assert.ok(empty[0].markets.some(market => market.code === "SA" && market.currency === "SAR"));

    db.prepare("INSERT INTO store_analyses VALUES (?,?,?,?,?,?)").run("a", 1, "2026-12-20T00:00:00Z", "https://shop.example", "SA",
        JSON.stringify({ analysis: { platform: "salla", title: "private copy" } }));
    db.prepare("INSERT INTO store_orders VALUES (?,?,?,?,?,?,?,?,?)").run("o", "shop", "2026-12-19T00:00:00Z", 120, "SAR", "Riyadh", "SA", 24.7, 46.7);
    db.prepare("INSERT INTO store_orders VALUES (?,?,?,?,?,?,?,?,?)").run("old", "shop", "2026-11-01T00:00:00Z", 999, "SAR", "Riyadh", "SA", 24.7, 46.7);
    const evidence = studio.evidence();
    assert.deepEqual(evidence[0], { type: "own_store_analyses_30d", count: 1, byMarket: { SA: 1 }, platforms: { salla: 1 } });
    assert.deepEqual(evidence[1].groups, [{ currency: "SAR", country: "SA", orders: 1, total: 120 }]);
    assert.doesNotMatch(JSON.stringify(evidence), /private copy|shop\.example|Riyadh/);
});
