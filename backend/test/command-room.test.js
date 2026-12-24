"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createCommandRoom, parseProposal, cycleHours, RULES } = require("../services/commandRoom");
const { createSolanaReader, solanaEndpoint } = require("../services/solanaReader");
const { createPaperDesk, supportedBrokers } = require("../services/paperDesk");
const MIN = 60_000, HOUR = 60 * MIN, zero = Date.parse("2027-01-04T00:00:00Z"), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const WALLET = "11111111111111111111111111111111"; // the public system program address

// A market the test moves by hand: a flat price with a steady range, and five-minute candles written as they happen.
function world({ reply, ready = true, db = new Database(":memory:"), now = zero + 1 * MIN } = {}) {
    const w = { db, now, price: { "BTC-USDT": 100, "ETH-USDT": 50 }, volume: 9e7, lag: 0, spread: 0.0002, down: false, ready, reply, asked: [], five: [], fetched: [] };
    w.market = {
        fetchQuotes: async () => { if (w.down) throw new Error("https://secret.example offline"); return Object.entries(w.price).map(([id, p]) => ({ id, bid: p * (1 - w.spread / 2), ask: p * (1 + w.spread / 2), volume: w.volume, change: 0.01, listed: 1, time: w.now - w.lag })); },
        fetchCandles: async ({ symbol, interval, limit }) => {
            if (w.down) throw new Error("offline"); w.fetched.push(interval);
            if (interval === "5m") return { candles: w.five.filter(c => c.symbol === symbol).slice(-limit) };
            const p = w.price[symbol], end = Math.floor(w.now / HOUR) * HOUR; return { candles: Array.from({ length: limit }, (_, i) => ({ time: new Date(end - (limit - i) * HOUR).toISOString(), open: p, high: p * 1.01, low: p * 0.99, close: p * (1 + (i % 2) * 0.001), volume: 10 })) };
        } };
    w.runtime = { activeOwnerId: () => 1, ready: () => w.ready, submit: (_o, text) => { w.asked.push(text); return "t" + w.asked.length; }, result: () => (w.reply === undefined ? { status: "running" } : w.reply === null ? { status: "failed" } : { status: "completed", text: typeof w.reply === "string" ? w.reply : JSON.stringify(w.reply) }) };
    w.start = () => (w.room = createCommandRoom(w.db, { market: w.market, runtime: w.runtime, enabled: () => true, clock: () => w.now, everyHours: 4 }));
    w.start(); w.go = async (ms = 0) => { w.now += ms; await w.room.tick(); return w.room.view(); }; return w;
}
const buy = extra => ({ action: "buy", symbol: "BTC-USDT", entry: 100, stop: 96, target: 110, why: "RSI متوازن", against: "الحجم عادي", ...extra });

test("a proposal passes the gate, becomes one paper trade with its costs, and closes at its target", async () => {
    const w = world(); let v = await w.go(); assert.ok(v.running); assert.equal(v.completed, null); assert.equal(v.account.winRate, null); assert.match(w.asked[0], /imaginary money/); assert.equal(v.facts.length, 2);
    w.reply = buy(); v = await w.go(MIN); assert.equal(v.completed.outcome, "accepted"); assert.equal(v.completed.checks.length, 13); assert.ok(v.completed.checks.every(c => c.pass)); assert.equal(v.open.length, 1);
    const t = v.open[0], fill = 100 * 1.0001 * (1 + RULES.slip); near(t.entry, fill); near(t.fees, t.units * fill * RULES.fee); near(t.paid, t.units * fill * (1 + RULES.fee)); assert.ok(t.paid <= 2000 + 1e-6);
    assert.equal(v.account.realized, 0); assert.equal(v.account.winRate, null); assert.ok(v.account.unrealized < 0, "costs are visible at once"); near(v.account.equity, v.account.start + v.account.realized + v.account.unrealized); near(v.account.cash, 10_000 - t.paid);
    w.now += 6 * MIN; w.five.push({ symbol: "BTC-USDT", time: new Date(zero + 5 * MIN).toISOString(), open: 100, high: 111, low: 99, close: 110 }); w.now = zero + 12 * MIN; v = await w.go();
    assert.equal(v.open.length, 0); assert.equal(v.closed[0].ended, "target"); assert.equal(v.account.winRate, 1); near(v.account.realized, t.units * 110 * 0.999 - t.paid); near(v.account.equity, 10_000 + v.account.realized); assert.equal(v.account.unrealized, 0);
    assert.equal(v.review.verdict, "early"); assert.ok(v.review.balanced); w.room.close();
});

test("a candle that touches both levels counts the stop, and a gap is paid in full", async () => {
    for (const [open, exit] of [[100, 96], [90, 90]]) {
        const w = world({ reply: buy() }); await w.go(); await w.go(MIN); w.five.push({ symbol: "BTC-USDT", time: new Date(zero + 5 * MIN).toISOString(), open, high: 120, low: 85, close: 90 });
        const v = await w.go(10 * MIN); assert.equal(v.closed[0].ended, "stop"); near(v.closed[0].exit, exit * (1 - RULES.slip)); assert.equal(v.account.winRate, 0); assert.ok(v.account.realized < 0); w.room.close();
    }
});

test("the gate refuses a repeated coin, stale prices, an old proposal, a moved price, a weak reward and a bad plan, and says why", async () => {
    const id = v => v.completed.checks.filter(c => !c.pass).map(c => c.id);
    let w = world({ reply: buy() }); await w.go(); await w.go(MIN); let v = await w.go(4 * HOUR); assert.ok(v.running); v = await w.go(MIN);
    assert.equal(v.completed.outcome, "rejected"); assert.deepEqual(id(v), ["duplicate"]); assert.match(v.completed.reason, /يوجد مركز مفتوح/); assert.equal(v.open.length, 1);
    assert.throws(() => w.db.prepare("INSERT INTO command_trades(cycle_id,symbol,units,entry,paid,fees,stop,target,why,opened,checked) SELECT cycle_id,symbol,units,entry,paid,fees,stop,target,why,opened,checked FROM command_trades").run(), /UNIQUE/); w.room.close();
    for (const [change, reply, wanted] of [[x => { x.price["BTC-USDT"] = 103; }, buy(), "moved"], [() => {}, buy({ target: 104 }), "reward"], [() => {}, buy({ stop: 101 }), "plan"], [() => {}, buy({ stop: 99.5 }), "distance"], [() => {}, buy({ stop: 80, target: 160 }), "distance"], [x => { x.volume = 1000; }, buy(), "liquidity"], [x => { x.spread = 0.01; }, buy(), "liquidity"]]) {
        w = world({ reply }); await w.go(); change(w); v = await w.go(MIN); assert.equal(v.completed.outcome, "rejected", wanted); assert.ok(id(v).includes(wanted), wanted); assert.equal(v.open.length, 0); w.room.close();
    }
    // Only this coin's price is old: the feed itself is alive, so the gate is what stops it.
    w = world({ reply: buy() }); await w.go(); const all = w.market.fetchQuotes; w.market.fetchQuotes = async () => (await all()).map(c => (c.id === "BTC-USDT" ? { ...c, time: c.time - 10 * MIN } : c)); v = await w.go(MIN); assert.ok(id(v).includes("fresh")); assert.equal(v.open.length, 0); w.room.close();
    // The answer arrives during an outage and is judged too late.
    w = world(); await w.go(); w.reply = buy(); w.down = true; v = await w.go(MIN); assert.equal(v.feed.status, "offline"); assert.ok(v.running); w.down = false; v = await w.go(45 * MIN); assert.ok(id(v).includes("prompt")); assert.equal(v.open.length, 0); w.room.close();
});

test("an outage or stale feed opens nothing, keeps the record, and a restart counts what happened meanwhile", async () => {
    const w = world({ reply: buy() }); await w.go(); await w.go(MIN); const before = JSON.stringify([w.room.view().account, w.room.view().open]);
    w.down = true; let v = await w.go(10 * MIN); assert.equal(v.feed.status, "offline"); assert.ok(!JSON.stringify(v).includes("secret.example")); assert.equal(JSON.stringify([v.account, v.open]), before);
    w.down = false; w.lag = 10 * MIN; v = await w.go(10 * MIN); assert.equal(v.feed.status, "stale"); assert.equal(JSON.stringify([v.account, v.open]), before);
    w.room.close(); w.lag = 0; w.five.push({ symbol: "BTC-USDT", time: new Date(zero + 30 * MIN).toISOString(), open: 100, high: 100, low: 95, close: 99 }); w.now += HOUR; w.start(); assert.equal(JSON.stringify(w.room.view().account), JSON.stringify(JSON.parse(before)[0]));
    v = await w.go(); assert.equal(v.feed.status, "live"); assert.equal(v.closed.length, 1); assert.equal(v.closed[0].ended, "stop"); assert.equal(v.closed[0].closed, zero + 35 * MIN); assert.equal(v.decisions.length, 1);
    const n = w.asked.length; await w.go(MIN); assert.equal(w.asked.length, n, "a cycle is not repeated after a restart"); w.room.close();
});

test("a pending answer survives a restart; waiting, nonsense and a missing model never open a trade", async () => {
    let w = world(); await w.go(); w.room.close(); w.start(); w.reply = buy(); let v = await w.go(MIN); assert.equal(v.completed.outcome, "accepted"); assert.equal(w.asked.length, 1); w.room.close();
    for (const [reply, outcome] of [[{ action: "wait", why: "الأدلة متضاربة" }, "wait"], ["لا أعرف", "invalid"], [buy({ symbol: "FAKE-USDT" }), "invalid"], [buy({ stop: "96" }), "invalid"], [{ ...buy(), why: "" }, "invalid"], [{ action: "sell", why: "x" }, "invalid"]]) { w = world({ reply }); await w.go(); v = await w.go(MIN); assert.equal(v.completed.outcome, outcome); assert.equal(v.open.length, 0); w.room.close(); }
    w = world({ ready: false }); for (let i = 0; i < 4; i++) v = await w.go(11 * MIN); assert.equal(v.latest.outcome, "no_model"); assert.equal(v.completed, null); assert.equal(v.decisions.length, 1); assert.equal(v.model, false); w.room.close();
    w = world({ reply: null }); await w.go(); v = await w.go(MIN); assert.equal(v.latest.outcome, "no_answer"); w.room.close();
    assert.equal(parseProposal("[]"), null); assert.deepEqual([cycleHours({}), cycleHours({ NEXUS_COMMAND_CYCLE_HOURS: "1" }), cycleHours({ NEXUS_COMMAND_CYCLE_HOURS: "0" })], [4, 1, 4]);
    const off = createCommandRoom(new Database(":memory:"), { market: { fetchQuotes: () => assert.fail("off") } }); await off.tick(); assert.equal(off.view().feed.status, "off"); off.close();
    for (const file of ["commandRoom", "paperDesk"]) assert.ok(!/OK-ACCESS|trade\/order|createHmac|api-key/i.test(require("node:fs").readFileSync(require.resolve("../services/" + file), "utf8")));
});

test("a subscriber who joins mid-trade is credited only with what happened after joining, beyond the last twenty trades too", async () => {
    const w = world({ reply: buy() }); await w.go(); await w.go(MIN); w.price["BTC-USDT"] = 104; await w.go(6 * MIN); const early = w.room.view().open[0].pnl; assert.ok(early > 0);
    const desk = createPaperDesk(w.db, { room: w.room, solana: null, licensed: () => true, clock: () => w.now }), student = { id: 3 }, see = async () => (await desk.view(student)).board; w.now += 1; desk.save(student, { mode: "paper" });
    let b = await see(); near(b.account.equity, 10_000); near(b.open[0].pnl, 0); assert.ok(b.open[0].before); assert.equal(b.decisions.length, 0);
    w.price["BTC-USDT"] = 106; await w.go(6 * MIN); b = await see(); assert.ok(b.open[0].pnl > 0 && b.open[0].pnl < w.room.view().open[0].pnl); near(b.account.equity, 10_000 + b.open[0].pnl);
    const time = Math.ceil(w.now / (5 * MIN)) * 5 * MIN; w.five.push({ symbol: "BTC-USDT", time: new Date(time).toISOString(), open: 106, high: 111, low: 105, close: 110 }); w.now = time + 6 * MIN; await w.go(); b = await see(); assert.equal(b.account.closed, 1); near(b.account.equity, 10_000 + b.account.realized); assert.ok(b.account.realized < w.room.view().account.realized);
    for (let i = 0; i < 25; i++) w.db.prepare("INSERT INTO command_trades(cycle_id,symbol,units,entry,paid,fees,stop,target,why,opened,checked,exit,got,ended,closed) VALUES (1,'ETH-USDT',1,1,100,0,1,1,'x',?,?,1,101,'target',?)").run(w.now, w.now, w.now); assert.equal((await see()).account.closed, 26); w.room.close();
});

test("the bar a trade opened in can stop it, but never pays its target", async () => {
    for (const [high, low, ended] of [[120, 99, undefined], [100, 95, "stop"]]) { const w = world({ reply: buy() }); await w.go(); await w.go(MIN); w.five.push({ symbol: "BTC-USDT", time: new Date(zero).toISOString(), open: 100, high, low, close: 100 }); const v = await w.go(6 * MIN); assert.equal(v.closed[0]?.ended, ended); w.room.close(); }
});

test("tokenised gold is offered to this room only, and the chief executive's briefing carries the paper result", async () => {
    const { fetchQuotes, fetchCoins } = require("../services/arenaMarket"), row = instId => ({ instId, last: "2", open24h: "1", bidPx: "1.9", askPx: "2.1", volCcy24h: "9", ts: "7" }), fetchImpl = async url => { const id = new URL(url).searchParams.get("instId"); return id === "PAXG-USDT" ? Response.json({ code: "51001", data: [] }) : Response.json({ code: "0", data: [row(id)] }); };
    assert.deepEqual((await fetchQuotes(["BTC-USDT", "XAUT-USDT", "PAXG-USDT"], { fetchImpl, env: {} })).map(c => [c.id, c.bid, c.time]), [["BTC-USDT", 1.9, 7], ["XAUT-USDT", 1.9, 7]]); await assert.rejects(fetchQuotes(["BTC-USDT"], { fetchImpl: async () => new Response("", { status: 403 }), env: {} }), e => e.detail === "HTTP 403"); assert.equal(typeof fetchCoins, "function");
    const w = world({ reply: buy({ symbol: "XAUT-USDT" }) }); w.price["XAUT-USDT"] = 100; assert.deepEqual(w.room.evidence(), []); await w.go(); const v = await w.go(MIN); assert.equal(v.open[0].symbol, "XAUT-USDT"); assert.ok(v.metals.includes("XAUT-USDT"));
    const [line] = w.room.evidence(); assert.equal(line.type, "own_paper_trading"); assert.deepEqual([line.closed, line.open, line.last.outcome], [0, ["XAUT-USDT"], "accepted"]); w.room.close();
});

test("the trading skills reach the chief executive, exist as playbooks, and the request fits the agents' limit", async () => {
    const { SKILLS } = require("../services/commandRoom"), files = require("node:fs").readdirSync(require("node:path").join(__dirname, "../agents/playbooks"));
    for (const s of SKILLS) assert.ok(files.includes(s.id + ".md"), s.id);
    const w = world(); Object.assign(w.price, { "SOL-USDT": 160.123, "XRP-USDT": 0.79081, "DOGE-USDT": 0.0502512, "LTC-USDT": 42.4123, "XAUT-USDT": 3624.17, "PAXG-USDT": 3618.17 }); const v = await w.go(); assert.equal(v.facts.length, 8); assert.match(w.asked[0], /Your trading skills:/); assert.ok(w.asked[0].length < 3900, String(w.asked[0].length)); assert.equal(v.skills.length, SKILLS.length); w.room.close();
});

test("prices are asked for every minute, the curve keeps one point in five, and a refusal names its code only", async () => {
    let asked = 0; const w = world({ reply: { action: "wait", why: "x" } }), quotes = w.market.fetchQuotes; w.market.fetchQuotes = async () => { asked++; return quotes(); }; await w.go(); await w.go(MIN); const n = asked, points = () => w.db.prepare("SELECT COUNT(*) AS n FROM command_equity").get().n, before = points();
    for (let i = 0; i < 10; i++) await w.go(MIN); assert.equal(asked - n, 10); assert.equal(points() - before, 2);
    w.market.fetchQuotes = async () => { throw Object.assign(new Error("https://secret.example"), { detail: "HTTP 451" }); }; let v = await w.go(MIN); assert.deepEqual([v.feed.status, v.feed.detail], ["offline", "HTTP 451"]); assert.ok(!JSON.stringify(v).includes("secret.example")); w.market.fetchQuotes = quotes; v = await w.go(MIN); assert.deepEqual([v.feed.status, v.feed.detail], ["live", null]); w.room.close();
    const old = new Database(":memory:"); old.exec("CREATE TABLE command_feed (id INTEGER PRIMARY KEY CHECK(id=1), ok INTEGER, failed INTEGER, failure TEXT); INSERT INTO command_feed VALUES (1,5,NULL,NULL)"); const room = createCommandRoom(old, { market: {} }); assert.equal(room.view().feed.ok, 5); room.close();
});

test("the owner can start a cycle early, but not twice on the same prices", async () => {
    const w = world(); assert.equal(w.room.runNow().started, true); await new Promise(done => setTimeout(done, 30)); assert.equal(w.asked.length, 1); assert.equal(w.room.runNow().reason, "running"); w.reply = { action: "wait", why: "x" }; await w.go(MIN);
    assert.deepEqual(w.room.runNow(), { started: false, reason: "soon", minutes: 14 }); w.reply = undefined; w.now += 15 * MIN; assert.equal(w.room.runNow().started, true); await new Promise(done => setTimeout(done, 30)); assert.equal(w.asked.length, 2); await w.go(MIN); assert.equal(w.asked.length, 2); w.room.close();
    const off = createCommandRoom(new Database(":memory:"), { market: {} }); assert.equal(off.runNow().reason, "off"); off.close();
});

test("the owner's switch stops new trades, keeps watching open ones, and survives a restart", async () => {
    const w = world({ reply: buy() }); await w.go(); await w.go(MIN); assert.equal(w.room.view().open.length, 1); w.room.setHalted(true); w.room.close(); w.start(); assert.equal(w.room.view().halted, true); assert.equal(w.room.runNow().reason, "halted");
    const n = w.asked.length; w.five.push({ symbol: "BTC-USDT", time: new Date(zero + 5 * MIN).toISOString(), open: 100, high: 100, low: 90, close: 92 }); let v = await w.go(5 * HOUR); assert.equal(w.asked.length, n, "the model is not asked while paused"); assert.equal(v.closed[0].ended, "stop");
    w.room.setHalted(false); w.reply = undefined; await w.go(MIN); assert.equal(w.asked.length, n + 1); w.reply = buy({ symbol: "ETH-USDT", entry: 50, stop: 48, target: 55 }); w.room.setHalted(true); v = await w.go(MIN); assert.equal(v.completed.outcome, "rejected"); assert.equal(v.completed.checks[0].id, "halted"); assert.equal(v.open.length, 0); w.room.close();
});

test("the day's limit counts what open positions would lose at their stops", () => {
    const { riskGate } = require("../services/commandRoom"), now = 1e12, open = ["ETH-USDT", "SOL-USDT"].map(symbol => ({ symbol, paid: 1500, units: 15, stop: 92 }));
    const gate = list => riskGate({ proposal: { symbol: "BTC-USDT", entry: 100, stop: 96, target: 110 }, quote: { ask: 100, bid: 99.99, volume: 9e7, time: now }, atr: 2, account: { equity: 10_000, cash: 10_000 - 1500 * list.length }, open: list, dayStart: 10_000, proposedAt: now, now });
    assert.equal(gate([]).pass, true); assert.deepEqual(gate(open).checks.filter(c => !c.pass).map(c => c.id), ["reserved"]);
});

test("the candle reader, the scanner and the time machine work on closed candles, and the odds decide nothing", async () => {
    const w = world({ reply: buy() }); let v = await w.go(); const E = require("../public/academy/engine"), known = [...Object.keys(E.PATTERNS), "breakout_20", "bull_flag", "reclaim_ma20", "oversold", "oversold_bounce"];
    for (const f of v.facts) { assert.ok(Array.isArray(f.shapes)); assert.ok(f.shapes.every(id => known.includes(id))); assert.ok(w.asked[0].split("\n").some(line => line.startsWith(f.symbol) && line.endsWith("," + (f.shapes.join("+") || "none")))); }
    v = await w.go(MIN); const o = v.completed.proposal.odds; assert.equal(v.completed.outcome, "accepted"); near(o.target + o.stop + o.neither, 1); assert.equal(o.replays, 10_000); assert.equal(o.sample, 399); w.room.close();
    const x = world({ reply: buy() }); await x.go(); x.market.fetchCandles = async () => { throw new Error("offline"); }; v = await x.go(MIN); assert.equal(v.completed.outcome, "accepted", "no history, no odds, same decision"); assert.equal(v.completed.proposal.odds, undefined); x.room.close();
});

test("two server processes on one ledger ask once and open one trade", async () => {
    const w = world({ reply: buy() }), twin = createCommandRoom(w.db, { market: w.market, runtime: w.runtime, enabled: () => true, clock: () => w.now, everyHours: 4 });
    await Promise.all([w.room.tick(), twin.tick()]); assert.equal(w.asked.length, 1); w.now += MIN; await Promise.all([w.room.tick(), twin.tick()]); const v = w.room.view(); assert.equal(v.open.length, 1); assert.equal(v.decisions.length, 1); twin.close(); w.room.close();
});

test("missing numbers never pass the gate", () => {
    const { riskGate } = require("../services/commandRoom"), now = 1e12, full = () => ({ proposal: { symbol: "BTC-USDT", entry: 100, stop: 96, target: 110 }, quote: { ask: 100, bid: 99.99, volume: 9e7, time: now }, atr: 2, account: { equity: 10_000, cash: 10_000 }, open: [], dayStart: 10_000, proposedAt: now, now });
    assert.equal(riskGate(full()).pass, true);
    for (const [part, key] of [["proposal", "stop"], ["proposal", "target"], ["quote", "ask"], ["quote", "bid"], ["quote", "volume"], ["quote", "time"], ["account", "equity"], ["account", "cash"], [null, "atr"], [null, "dayStart"], [null, "proposedAt"]]) for (const bad of [undefined, NaN]) { const x = full(); (part ? x[part] : x)[key] = bad; assert.equal(riskGate(x).pass, false, key); }
});

test("gold tokens count as one exposure", async () => {
    const w = world({ reply: buy({ symbol: "XAUT-USDT" }) }); Object.assign(w.price, { "XAUT-USDT": 100, "PAXG-USDT": 100 }); await w.go(); await w.go(MIN); w.reply = buy({ symbol: "PAXG-USDT" }); await w.go(4 * HOUR); const v = await w.go(MIN);
    assert.equal(v.completed.outcome, "rejected"); assert.ok(v.completed.checks.some(c => c.id === "duplicate" && !c.pass)); assert.equal(v.open.length, 1); w.room.close();
});

test("the owner's chart holds closed candles only, is cached, and refuses an unknown market", async () => {
    const w = world(); w.market.fetchCandles = async ({ limit }) => { w.fetched.push(limit); return { candles: Array.from({ length: limit }, (_, i) => ({ time: new Date(zero - (limit - i) * HOUR).toISOString(), open: 100, high: 101, low: 99, close: 100 + i % 3, volume: 5 })) }; };
    const c = await w.room.chart("BTC-USDT"); await w.room.chart("BTC-USDT"); assert.deepEqual(w.fetched, [400]); assert.equal(c.bars.length, 120); assert.ok(c.bars.at(-1)[0] < w.now && c.bars.every(b => b.length === 11 && b[6] > 0 && b[8] > 0)); await assert.rejects(w.room.chart("FAKE-USDT"), RangeError); w.room.close();
});

test("a long outage falls back to hourly candles and an old position closes on time", async () => {
    const w = world({ reply: buy() }); await w.go(); await w.go(MIN); w.fetched.length = 0; const v = await w.go(120 * HOUR); assert.ok(w.fetched.includes("1h") && !w.fetched.includes("5m")); assert.equal(v.closed[0].ended, "time"); w.room.close();
});

test("the Solana reader calls two read methods only and says connected only after an answer", async () => {
    const calls = [], ok = async (_u, o) => { const { method } = JSON.parse(o.body); calls.push(method); return Response.json({ result: method === "getBalance" ? { value: 2_500_000_000 } : [{ signature: "abc", blockTime: 10, err: null }, { signature: "def", blockTime: null, err: {} }] }); };
    const reader = createSolanaReader({ fetchImpl: ok, endpoint: "https://rpc.example/", clock: () => 5 }), seen = await reader.read(WALLET); assert.equal(seen.status, "connected"); assert.equal(seen.sol, 2.5); assert.deepEqual(seen.transactions.map(t => t.failed), [false, true]);
    await reader.read(WALLET); assert.deepEqual(calls.sort(), ["getBalance", "getSignaturesForAddress"]);
    assert.equal((await reader.read("0x123")).status, "invalid"); assert.equal((await createSolanaReader({ endpoint: null, fetchImpl: () => assert.fail() }).read(WALLET)).status, "no_source");
    assert.deepEqual(await createSolanaReader({ endpoint: "https://rpc.example/?key=s", fetchImpl: async () => { throw new Error("key=s"); } }).read(WALLET), { status: "unavailable" });
    assert.equal(solanaEndpoint({ NEXUS_SOLANA_RPC_URL: "http://x.example" }), null); assert.equal(solanaEndpoint({}), null);
});

test("a subscriber starts at once from a fresh balance, and a saved broker is never called connected", async () => {
    const w = world({ reply: buy() }); await w.go(); await w.go(MIN); w.five.push({ symbol: "BTC-USDT", time: new Date(zero + 5 * MIN).toISOString(), open: 100, high: 111, low: 99, close: 110 }); await w.go(12 * MIN);
    let licensed = false; const make = () => createPaperDesk(w.db, { room: w.room, solana: createSolanaReader({ endpoint: null }), brokers: supportedBrokers({ NEXUS_SUPPORTED_BROKERS: "demo:Demo Broker,<b>:x,bad" }), licensed: () => licensed, seal: x => "sealed:" + Buffer.from(x).toString("hex"), clock: () => w.now });
    const desk = make(), student = { id: 7 }; await assert.rejects(desk.view(null), e => e.status === 402); assert.throws(() => desk.save(null, { mode: "paper" }), e => e.status === 402);
    let v = await desk.view(student); assert.deepEqual([v.joined, v.board, v.broker, v.wallet], [null, null, null, null]); assert.deepEqual(v.brokers, [{ id: "demo", name: "Demo Broker" }]);
    desk.save(student, { mode: "paper" }); assert.equal((await desk.view(student)).board.state, "unlicensed"); licensed = true; v = await desk.view(student); near(v.board.account.equity, 10_000); assert.equal(v.board.account.closed, 0); assert.equal(v.board.account.winRate, null); assert.equal(v.board.closed.length, 0);
    const joined = v.joined; w.now += HOUR; desk.save(student, { mode: "paper" }); assert.equal((await desk.view(student)).joined, joined);
    for (const bad of [{ mode: "broker", brokerId: "other", accountId: "12345" }, { mode: "broker", brokerId: "demo", accountId: "a b" }, { mode: "solana", walletAddress: "nope" }, { mode: "x" }, undefined]) assert.throws(() => desk.save(student, bad), e => e.status === 400);
    desk.save(student, { mode: "broker", brokerId: "demo", accountId: "AB-123456" }); desk.save(student, { mode: "solana", walletAddress: WALLET }); v = await desk.view(student);
    assert.deepEqual(v.broker, { name: "Demo Broker", hint: "3456", status: "awaiting_authorization" }); assert.equal(v.wallet.status, "no_source"); assert.ok(!JSON.stringify(v).includes("AB-123456")); assert.ok(!JSON.stringify(w.db.prepare("SELECT * FROM paper_setups").all()).includes("AB-123456"));
    assert.equal((await desk.view({ id: 8 })).wallet, null); desk.remove(student, "broker"); desk.remove(student, "solana"); v = await desk.view(student); assert.deepEqual([v.broker, v.wallet, v.joined], [null, null, joined]); w.room.close();
});
