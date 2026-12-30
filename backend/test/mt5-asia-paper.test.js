"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createShadow } = require("../services/mt5Shadow");
const { createSessionBreakout } = require("../services/mt5SessionBreakout");
const { carryAsia, swing } = require("../services/mt5AsiaPaper");

const MIDNIGHT = Date.UTC(2027, 0, 13, 22) / 1000; // 0:00 broker time on 14 January: 17:00 in New York
const at = (hour, minute = 0) => MIDNIGHT + hour * 3600 + minute * 60;
const bar = (time, open, high = open + 1, low = open - 1) => ({ time, open, high, low, close: open, volume: 100 });
const buy = { strategy: "asiaTrail", side: "buy", opened: at(10), entry: 100, stop: 90, target: 103.5, risk: 10, spread: 0.2 };
const sell = { ...buy, side: "sell", stop: 110, target: 96.5 };
// Five five-minute candles that end at 11:25. The middle one is the lowest (or highest, when turned over).
const dip = (sign = 1) => Array.from({ length: 25 }, (_, i) => {
    const edge = 100 + sign * [12, 10, 8, 11, 13][Math.floor(i / 5)];
    return { ...bar(at(11, i), edge + sign), high: edge + (sign > 0 ? 3 : 0), low: edge - (sign > 0 ? 0 : 3) };
});

test("a swing is known only when the second candle after it has closed", () => {
    assert.equal(swing(dip(), 1), 108);
    assert.equal(swing(dip(-1), -1), 92);
    assert.equal(swing(dip().slice(0, -1), 1), null, "the last candle is not complete");
    assert.equal(swing(dip().slice(5), 1), null, "too little history");
    const level = dip().map((item, i) => (i < 5 ? { ...item, low: 108 } : item));
    assert.equal(swing(level, 1), null, "another candle reached the same low");
});

test("the fixed way keeps its stop and ends at the target or the stop", () => {
    const fixed = { ...buy, strategy: "asiaTarget" }, carry = item => carryAsia(fixed, item, [item]);
    assert.deepEqual(carry(bar(at(11), 101, 103.4, 91)), { stop: 90 });
    assert.deepEqual(carry(bar(at(11), 101, 103.5, 91)), { exit: 103.5 });
    assert.deepEqual(carry(bar(at(11), 101, 104, 89)), { exit: 90 }, "a candle that touches both is a loss");
    assert.deepEqual(carry(bar(at(11), 88, 104, 87)), { exit: 88 }, "a gap is paid in full");
    assert.deepEqual(carry(bar(at(23), 101)), { stop: 90 }, "it may stay over night");
});

test("the trailing way protects the entry after one stop of profit, and has no target", () => {
    const carry = (trade, item, bars = [item]) => carryAsia(trade, item, bars);
    assert.deepEqual(carry(buy, bar(at(11), 105, 109.9, 104)), { stop: 90 }, "past the target of the other way, not yet one stop ahead");
    assert.deepEqual(carry(buy, bar(at(11), 105, 110, 104)), { stop: 100 });
    assert.deepEqual(carry(sell, bar(at(11), 95, 96, 89.8)), { stop: 100 }, "the ask is one stop ahead");
    assert.deepEqual(carry(sell, bar(at(11), 95, 96, 89.9)), { stop: 110 }, "only the bid is");
    assert.deepEqual(carry({ ...buy, stop: 100 }, bar(at(11), 105, 106, 100)), { exit: 100 });
});

test("the trailing stop follows swings, never backwards", () => {
    const up = dip(), down = dip(-1);
    assert.deepEqual(carryAsia({ ...buy, stop: 100 }, up.at(-1), up), { stop: 108 });
    assert.deepEqual(carryAsia({ ...buy, stop: 109 }, up.at(-1), up), { stop: 109 });
    const early = { ...buy, entry: 107, stop: 97 };
    assert.deepEqual(carryAsia(early, { ...up.at(-1), high: 116.9 }, up), { stop: 97 }, "swings do not count before the entry is protected");
    const { stop } = carryAsia({ ...sell, stop: 100 }, down.at(-1), down);
    assert.ok(Math.abs(stop - 92.2) < 1e-9, "a sell is stopped at the ask");
});

test("the trailing way ends at 22:51 broker time", () => {
    const quiet = bar(at(22, 50), 104, 105, 103);
    assert.deepEqual(carryAsia(buy, quiet, [quiet]), { stop: 90 });
    assert.deepEqual(carryAsia(buy, bar(at(22, 51), 104, 105, 80), []), { exit: 104 });
    assert.deepEqual(carryAsia(sell, bar(at(22, 51), 96, 97, 95), []), { exit: 96.2 });
});

function replay({ symbol = "XAUUSD", asia = createSessionBreakout(), until = at(23), quoted = true }) {
    const db = new Database(":memory:"), state = { now: 0 }, bars = [];
    const book = createShadow({ db, account: "a", clock: () => state.now * 1000, restSeconds: 300, asia });
    for (let time = at(1); time < until; time += 60) {
        const close = time < at(9, 40) ? 4000 : time < at(12) ? 4012 : 4035, edge = time === at(5) ? 10 : 1;
        bars.push({ time, open: close, close, high: close + edge, low: close - edge, volume: 100 });
        if (bars.length < 70) continue;
        state.now = time + 62;
        book.step(symbol, bars.slice(-70), quoted ? { bid: close, ask: close + 0.2 } : null);
    }
    const rows = db.prepare("SELECT * FROM mt5_shadow_trades WHERE strategy LIKE 'asia%' ORDER BY strategy").all();
    db.close();
    return rows;
}

test("one breakout opens both ways out, with the same entry and stop, and each ends in its own way", () => {
    const [target, trail] = replay({});
    assert.deepEqual([target.strategy, trail.strategy], ["asiaTarget", "asiaTrail"]);
    assert.deepEqual([target.side, target.entry, target.risk], [trail.side, trail.entry, trail.risk]);
    assert.ok(Math.abs(target.r - 0.35) < 0.02, "out at its target: " + target.r);
    assert.equal(trail.closed, at(22, 52));
    assert.ok(trail.r > 1, "still in the move at the end of the day: " + trail.r);
});

test("nothing is opened on bitcoin, without the breakout, or without a usable price", () => {
    assert.deepEqual(replay({ symbol: "BTCUSDT", until: at(10) }), []);
    assert.deepEqual(replay({ asia: null, until: at(10) }), []);
    assert.deepEqual(replay({ quoted: false, until: at(10) }), []);
});
