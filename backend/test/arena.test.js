"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const E = require("../public/academy/engine");
const { createArena, PLAYERS } = require("../services/arena");
const { fetchCoins } = require("../services/arenaMarket");
const HOUR = 3_600_000, DAY = 24 * HOUR, zero = Date.parse("2027-01-01T00:00:00Z"), at = i => new Date(zero + i * HOUR).toISOString();
let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

function world({ runtime, hours = 900, enabled = () => true } = {}) {
    const ids = ["BTC-USDT", ...Array.from({ length: 11 }, (_, i) => `OLD${i}-USDT`), "NEW1-USDT", "NEW2-USDT", "NEW3-USDT"], series = Object.fromEntries(ids.map((id, i) => [id, E.simulate(hours + 5, 60 + i)]));
    const w = { hour: 250, gone: new Set(), series, seen: [] };
    w.market = { fetchCoins: async () => ids.filter(id => !w.gone.has(id)).map((id, i) => { const p = series[id][w.hour].open; return { id, bid: p * 0.9995, ask: p * 1.0005, volume: 1e8 - i * 1e6, change: p / series[id][w.hour - 24].open - 1, listed: id.startsWith("NEW") ? zero + 240 * HOUR - 5 * DAY : zero - 900 * DAY }; }),
        fetchCandles: async ({ symbol, limit }) => { if (w.gone.has(symbol)) throw new Error("gone"); return { candles: series[symbol].slice(0, w.hour).map((c, i) => ({ ...c, time: at(i) })).slice(-limit) }; } };
    w.db = new Database(":memory:"); w.arena = createArena(w.db, { market: w.market, runtime, enabled, random: rnd, clock: () => zero + w.hour * HOUR + 3 * 60_000 }); return w;
}

test("the arena keeps an exact ledger for every player and never looks ahead", async () => {
    const w = world(); for (; w.hour < 800; w.hour++) await w.arena.round();
    const view = w.arena.view(); assert.equal(view.failure, null); assert.equal(view.players.length, 7);
    for (const p of view.players) {
        const rows = w.db.prepare("SELECT * FROM arena_trades WHERE player=?").all(p.id), cash = 1000 + rows.reduce((s, t) => s + (t.got ?? 0) - t.paid, 0);
        assert.ok(cash >= -1e-6, p.id); assert.ok(rows.filter(t => t.closed === null).length <= 4);
        const worth = rows.filter(t => t.closed === null).reduce((s, t) => s + t.units * w.series[t.symbol][799].open * 0.9995 * 0.999, 0); assert.ok(Math.abs(cash + worth - p.equity) < 1e-6, p.id);
        for (const t of rows) { const i = Math.round((t.opened - zero) / HOUR - 0.05); assert.ok(t.entry > w.series[t.symbol][i].open, "pays more than the quote"); if (t.ended === "stop") assert.ok(t.exit <= t.stop); if (t.ended === "target") assert.equal(t.exit, t.target); }
        if (p.id === "hunter") assert.ok(rows.every(t => t.symbol.startsWith("NEW") && t.young)); if (p.id === "wave") assert.ok(rows.length > 0 && rows.every(t => !t.young));
    }
    assert.ok(view.players.find(p => p.id === "luck").closed > 10); assert.equal(view.players.find(p => p.id === "patient").open.length, 1); assert.equal(view.players.find(p => p.id === "mind").closed, 0);
    assert.ok(view.players.every(p => p.control || p.judged === "early"));
    const before = w.db.prepare("SELECT COUNT(*) AS n FROM arena_trades").get().n; w.hour--; await w.arena.round(); assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM arena_trades").get().n, before, "an hour is played once"); w.arena.close();
});

test("two server processes play an hour once, and a coin without a full quote is never bought", async () => {
    const w = world(), twin = createArena(w.db, { market: w.market, enabled: () => true, random: () => 0, clock: () => zero + w.hour * HOUR + 3 * 60_000 }), count = () => w.db.prepare("SELECT COUNT(*) AS n FROM arena_trades").get().n;
    await Promise.all([w.arena.round(), twin.round()]); assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM arena_trades WHERE player='patient'").get().n, 1); const n = count(); await twin.round(); assert.equal(count(), n); twin.close(); w.arena.close();
    const x = world(), coins = x.market.fetchCoins; x.market.fetchCoins = async () => (await coins()).map(c => ({ ...c, ask: undefined })); await x.arena.round(); assert.equal(x.arena.view().failure, null); assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM arena_trades").get().n, 0); x.arena.close();
});

test("the model's player accepts only ids from the table and may refuse to trade", async () => {
    let reply = '```json\n{"buy":[{"id":"OLD1-USDT","why":"RSI 55 وحجم مرتفع"},{"id":"FAKE-USDT","why":"x"}]}\n```', asked = 0, prompt = "";
    const runtime = { activeOwnerId: () => 1, ready: () => true, submit: (_o, text) => { asked++; prompt = text; return "t" + asked; }, result: () => ({ status: "completed", text: reply }) }, w = world({ runtime }), mind = () => w.arena.view().players.find(p => p.id === "mind");
    await w.arena.round(); assert.equal(asked, 1); assert.match(prompt, /imaginary money/); assert.equal(mind().open.length, 0);
    w.hour++; await w.arena.round(); assert.deepEqual(mind().open.map(t => t.symbol), ["OLD1-USDT"]); assert.equal(asked, 1);
    for (const text of ['{"buy":[]}', "لا أعرف", '{"buy":"OLD2-USDT"}', '{"buy":[null]}']) { reply = text; for (let i = 0; i < 7; i++) { w.hour++; await w.arena.round(); } assert.ok(w.db.prepare("SELECT COUNT(*) AS n FROM arena_trades WHERE player='mind'").get().n === 1, text); }
    assert.ok(asked >= 4 && asked <= 6); w.arena.close();
});

test("a delisted coin is a full loss, a failed fetch changes nothing, and the arena is off by default", async () => {
    const w = world(); await w.arena.round();
    w.db.prepare("INSERT INTO arena_trades(player,symbol,young,units,paid,entry,stop,target,why,opened,checked) VALUES ('hunter','NEW1-USDT',1,1,100,99,1,9999,'x',?,?)").run(zero + w.hour * HOUR, zero + w.hour * HOUR);
    w.gone.add("NEW1-USDT"); for (let i = 0; i < 52; i++) { w.hour++; await w.arena.round(); }
    const row = w.db.prepare("SELECT * FROM arena_trades WHERE symbol='NEW1-USDT' AND paid=100").get(); assert.equal(row.ended, "gone"); assert.equal(row.got, 0);
    w.market.fetchCoins = async () => { throw new Error("offline"); }; const n = JSON.stringify(w.arena.view().players); w.hour++; await w.arena.round(); assert.equal(w.arena.view().failure, "offline"); assert.equal(JSON.stringify(w.arena.view().players), n); w.arena.close();
    const off = createArena(new Database(":memory:"), { market: { fetchCoins: () => assert.fail("off") } }); await off.round(); assert.equal(off.view().enabled, false); off.close();
});

test("the market list keeps live USDT coins with a real price and drops stablecoins", async () => {
    const T = (instId, extra) => ({ instId, last: "2", open24h: "1", bidPx: "1.9", askPx: "2.1", volCcy24h: "900", ts: "77", ...extra }), tickers = [T("BTC-USDT"), T("USDC-USDT"), T("BTC-EUR"), T("OFF-USDT"), T("BAD-USDT", { bidPx: "" })];
    const fetchImpl = async url => Response.json({ code: "0", data: url.includes("tickers") ? tickers : tickers.map(t => ({ instId: t.instId, state: t.instId.startsWith("OFF") ? "suspend" : "live", listTime: "5" })) });
    assert.deepEqual(await fetchCoins({ fetchImpl, env: {} }), [{ id: "BTC-USDT", bid: 1.9, ask: 2.1, volume: 900, change: 1, listed: 5, time: 77 }]);
    assert.equal(PLAYERS.length, 7); assert.ok(!/api-key|OK-ACCESS|trade\/order/i.test(require("node:fs").readFileSync(require.resolve("../services/arena"), "utf8") + require("node:fs").readFileSync(require.resolve("../services/arenaMarket"), "utf8")));
});

test("the owner's diary adds up, refuses money that is not there, and compares from the first day", () => {
    let now = zero; const { createDiary } = require("../services/arenaDiary"), diary = createDiary(new Database(":memory:"), { clock: () => now }), see = () => diary.view([{ id: "luck", name: "x", equity: 900 }], () => 1200);
    assert.deepEqual([see().total, see().rivals.length, see().day], [20, 0, 0]);
    for (const bad of [undefined, {}, { coin: "A", spent: "5" }, { coin: "A", spent: 0 }, { coin: "A", spent: -1 }, { coin: "A", spent: NaN }, { coin: "<b>", spent: 1 }, { coin: "A", spent: 20.02 }]) assert.throws(() => diary.buy(bad));
    diary.buy({ coin: "pepe", spent: 5 }); diary.buy({ coin: "WIF", spent: 15 }); assert.throws(() => diary.buy({ coin: "A", spent: 0.5 })); assert.deepEqual([see().cash, see().total, see().rivals[0].total], [0, 20, 15]);
    diary.sell(1, { got: 9 }); assert.throws(() => diary.sell(1, { got: 9 })); assert.throws(() => diary.sell(2, {})); assert.equal(see().total, 24); diary.buy({ coin: "B", spent: 9 }); assert.throws(() => diary.remove(1), error => error.status === 409);
    diary.sell(2, { got: 0 }); now += 3 * DAY; assert.deepEqual([see().total, see().stop, see().day], [9, true, 4]); diary.remove(3); assert.equal(see().cash, 9);
    assert.ok(!/fetch|https?:|privateKey|apiKey/i.test(require("node:fs").readFileSync(require.resolve("../services/arenaDiary"), "utf8")));
});
