"use strict";

// The review of a demo account's own closed trades, read by the owner in the morning. Three jobs, one after the other:
// the scout collects what really closed, the analyst scores every setup and side, and the brief names one next step.
// Every number comes from the account's trades. It places no order, changes no setting and asks no AI model.
const { ruleOf } = require("./mt5HighRiskLessons");

const DAY_MS = 86_400_000, WEEK_MS = 7 * DAY_MS;
const ENOUGH = 20;      // fewer trades than this say nothing about a setup
const CLEAR = 2;        // the average result must be this many standard errors away from zero
const BEST = 3;         // a gain that needs its best few trades is not proven
const round = value => Number(value.toFixed(2));
const total = trades => trades.reduce((sum, { profit }) => sum + profit, 0);

function verdictOf(trades) {
    const n = trades.length, net = total(trades);
    if (n < ENOUGH) return "few";
    const mean = net / n, error = Math.sqrt(trades.reduce((sum, { profit }) => sum + (profit - mean) ** 2, 0) / (n - 1) / n);
    if (mean < 0 && -mean > CLEAR * error) return "losing";
    const withoutBest = net - total([...trades].sort((a, b) => b.profit - a.profit).slice(0, BEST));
    return mean > 0 && mean > CLEAR * error && withoutBest > 0 ? "winning" : "unproven";
}
const summary = trades => ({ trades: trades.length, won: trades.filter(({ profit }) => profit > 0).length, net: round(total(trades)) });

// orders: the account's closed trades of the last two weeks at least, in any order.
function nightReview(orders, now) {
    const trades = orders.filter(order => order.closed_at !== null && Number.isFinite(order.profit))
        .map(order => ({ rule: ruleOf(order) ?? "other", side: order.side, profit: order.profit, age: now - Date.parse(order.closed_at) }));
    const week = trades.filter(({ age }) => age < WEEK_MS), before = trades.filter(({ age }) => age >= WEEK_MS && age < 2 * WEEK_MS);
    const kinds = new Map();
    for (const trade of week) kinds.set(trade.rule + ":" + trade.side, [...(kinds.get(trade.rule + ":" + trade.side) ?? []), trade]);
    const setups = [...kinds.values()].map(list => {
        const [{ rule, side }] = list, earlier = before.filter(trade => trade.rule === rule && trade.side === side), verdict = verdictOf(list);
        return { rule, side, ...summary(list), verdict, again: verdict === "losing" && verdictOf(earlier) === "losing" };
    }).sort((a, b) => a.net - b.net);
    const next = !week.length ? "wait" : setups.some(({ verdict }) => verdict === "losing") ? "stop" : setups.some(({ verdict }) => verdict === "winning") ? "keep" : "collect";
    return { day: summary(trades.filter(({ age }) => age < DAY_MS)), week: summary(week), before: summary(before), setups, next };
}

module.exports = { nightReview, REVIEW_MS: 2 * WEEK_MS };
