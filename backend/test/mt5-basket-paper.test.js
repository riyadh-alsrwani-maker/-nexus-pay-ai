"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { createShadow } = require("../services/mt5Shadow");
const { WARM_HOURS, createBasketPaper, basketSignal, basketPlan, carryBasket } = require("../services/mt5BasketPaper");

const START = Date.UTC(2027, 0, 11) / 1000, HOUR = 3600;
// Hours that climb two steps and fall one, then one strong hour with more volume. sign -1 turns everything over.
const climb = (sign = 1, count = WARM_HOURS) => {
    let close = 4000;
    return Array.from({ length: count }, (_, i) => {
        const strong = i === count - 1, move = strong ? 5 : i % 3 ? 2 : -3;
        close += sign * move;
        return { time: START + i * HOUR, high: close + 2, low: close - 2, close, volume: strong ? 200 : 100 };
    });
};
const quote = { bid: 4000, ask: 4000.2 };

test("a strong hour with the trend and enough volume is a signal, on both sides", () => {
    assert.equal(basketSignal(climb())?.side, "buy");
    assert.equal(basketSignal(climb(-1))?.side, "sell");
    assert.equal(basketSignal(climb().slice(1)), null, "too few hours");
    assert.equal(basketSignal(climb().map(hour => ({ ...hour, volume: 100 }))), null, "usual volume");
});

test("the stop is the wider of the candle and 1.5 usual ranges, and the target is twice as far", () => {
    const near = basketPlan({ side: "buy", atr: 10, low: 3999, high: 4001 }, quote);
    assert.deepEqual([near.stopLoss, near.takeProfit.toFixed(2)], [3985, "4030.60"]);
    assert.equal(basketPlan({ side: "buy", atr: 10, low: 3980, high: 4001 }, quote).stopLoss, 3977.5);
    const sell = basketPlan({ side: "sell", atr: 10, low: 3999, high: 4001 }, quote);
    assert.ok(Math.abs(sell.stopLoss - 4015.2) < 1e-9 && sell.takeProfit < 4000);
    assert.equal(basketPlan({ side: "buy", atr: 1.9, low: 3999, high: 4001 }, quote), null, "the spread is too wide");
});

test("the stop follows a closed hour, never backwards, and counts before the target", () => {
    const trade = { side: "buy", stop: 3985, target: 4030, spread: 0.2 }, bar = { open: 4010, high: 4012, low: 4008 };
    assert.deepEqual(carryBasket(trade, bar, null), { stop: 3985 });
    assert.deepEqual(carryBasket(trade, bar, { low: 4000, high: 4011, atr: 8 }), { stop: 3998 });
    assert.deepEqual(carryBasket(trade, bar, { low: 3980, high: 4011, atr: 8 }), { stop: 3985 });
    assert.deepEqual(carryBasket(trade, bar, { low: 4013, high: 4020, atr: 8 }), { stop: 3985 }, "a level past the price is not usable");
    assert.deepEqual(carryBasket(trade, { open: 4010, high: 4031, low: 3984 }, null), { exit: 3985 });
    assert.deepEqual(carryBasket(trade, { open: 3980, high: 3990, low: 3979 }, null), { exit: 3980 }, "a gap is paid in full");
    const sell = { side: "sell", stop: 4025, target: 3970, spread: 0.2 };
    assert.ok(Math.abs(carryBasket(sell, bar, { low: 4000, high: 4014, atr: 8 }).stop - 4016.2) < 1e-9);
});

const minutes = hour => Array.from({ length: 60 }, (_, i) => ({ time: hour.time + i * 60, open: hour.close, high: hour.high, low: hour.low, close: hour.close, volume: hour.volume / 60 }));

test("minutes become hours, a signal comes once, and a restart forgets no hour", () => {
    let kept = null;
    const memory = { read: () => structuredClone(kept), write: hours => { kept = hours; } };
    const hours = climb(), all = hours.flatMap(minutes), half = all.length - 90;
    const first = createBasketPaper(memory);
    for (let i = 0; i < half; i += 10) assert.equal(first.observe(all.slice(Math.max(0, i - 60), i + 10)), null);
    const second = createBasketPaper(memory);
    assert.equal(second.observe(all.slice(half - 60, half + 60)), null);
    assert.equal(second.observe(all.slice(-70))?.side, "buy");
    assert.equal(second.observe(all.slice(-70)), null, "only once");
    assert.deepEqual(kept.map(({ volume, ...hour }) => hour), hours.map(({ volume, ...hour }) => hour));
});

test("the comparison opens one paper trade on gold, moves its stop with the hours and closes it", () => {
    const db = new Database(":memory:"), hours = climb(), top = hours.at(-1).close, state = { now: 0 };
    const book = createShadow({ db, account: "a", clock: () => state.now * 1000, restSeconds: 300, basket: createBasketPaper() });
    const later = [top + 6, top + 12, top + 4].map((close, i) => ({ time: START + (hours.length + i) * HOUR, high: close + 2, low: close - 2, close, volume: 100 }));
    const all = [...hours, ...later].flatMap(minutes), rows = () => db.prepare("SELECT * FROM mt5_shadow_trades WHERE strategy = 'basket'").all();
    let stops = [];
    for (let i = 69; i < all.length; i++) {
        state.now = all[i].time + 62;
        book.step("XAUUSD", all.slice(i - 69, i + 1), { bid: all[i].close, ask: all[i].close + 0.2 });
        if (rows()[0]) stops.push(rows()[0].stop);
    }
    assert.equal(rows().length, 1);
    const [row] = rows();
    assert.equal(row.opened, hours.at(-1).time + HOUR + 2);
    assert.ok(new Set(stops).size > 1 && stops.every((stop, i) => !i || stop >= stops[i - 1]), "the stop only rises");
    assert.ok(row.closed && row.void === 0 && row.r > -1);
    db.close();
});
