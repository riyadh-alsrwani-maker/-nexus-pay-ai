"use strict";

// What the high-risk demo mode learns from its own closed trades. A kind of trade is a setup and a side.
// After every second loss in a row that kind rests for half an hour, and the AI agent sees every kind's results.
// On 2026 gold prices this rest made the average loss of a trade a little smaller (21 cents instead of 23). With
// the mode's three-minute pause between trades it left about 90 trades a day. It is a brake on repeating a losing trade, not proof of a profit.
const { isHighRisk } = require("./mt5HighRisk");

const LOSSES = 2, REST_MS = 30 * 60_000;
const ruleOf = order => /\| M1 (\w+): move [^|]*$/.exec(order.rationale)?.[1] ?? null;
const kindOf = ({ rule = "momentum", side }) => rule + ":" + side;

// orders: newest first, as the execution bridge lists them.
function lessons(orders) {
    const kinds = new Map();
    for (const order of orders) {
        const rule = isHighRisk(order) ? ruleOf(order) : null;
        if (!rule || order.closed_at === null || !Number.isFinite(order.profit)) continue;
        const key = kindOf({ rule, side: order.side }), won = order.profit > 0;
        const known = kinds.get(key) ?? { setup: rule, side: order.side, trades: 0, won: 0, net: 0, lossesInARow: 0, lastClosed: Date.parse(order.closed_at) };
        kinds.set(key, { ...known, trades: known.trades + 1, won: known.won + (won ? 1 : 0), net: Number((known.net + order.profit).toFixed(2)),
            lossesInARow: known.lossesInARow + (!won && known.won === 0 ? 1 : 0) });
    }
    return [...kinds.values()];
}

// Whether this kind of trade has just lost twice in a row.
function keepsLosing(learned, signal, now) {
    const lesson = learned.find(({ setup, side }) => kindOf({ rule: setup, side }) === kindOf(signal));
    return Boolean(lesson) && lesson.lossesInARow > 0 && lesson.lossesInARow % LOSSES === 0 && now - lesson.lastClosed < REST_MS;
}

module.exports = { lessons, keepsLosing, ruleOf };
