"use strict";

// The market study: what each product sells for in Saudi shops, and the most we may pay for it delivered. Prices were read from the
// shops; the ceiling is computed here from the owner's own fees and limits, so it moves when he changes them.
const study = require("../data/marketStudy.json");

const cents = value => Math.floor(value * 100 + 1e-6) / 100;
// Room for the product and its shipping together. Above 30 SAR a light item can usually fit; under 20 it rarely does.
const GO = 30, MAYBE = 20;

function ceiling(price, s) {
    const net = price / (1 + s.vatPercent / 100), left = net - price * s.feePercent / 100 - s.feeFixed;
    return Math.max(0, cents(Math.min(left - s.minProfit, left - net * s.minMargin / 100)));
}
function verdictOf(product, room) {
    if (room < MAYBE) return "skip";
    return room >= GO && !product.flags.includes("heavy") && !product.flags.includes("fragile") ? "go" : "maybe";
}
const RANK = { go: 0, maybe: 1, skip: 2 };
function products(settings) {
    return study.products.map(product => {
        const price = Math.floor(product.local), maxCost = ceiling(price, settings);
        return { ...product, price, maxCost, verdict: verdictOf(product, maxCost) };
    }).sort((a, b) => RANK[a.verdict] - RANK[b.verdict] || b.maxCost - a.maxCost);
}
const view = settings => ({ checkedOn: study.checkedOn, note: study.note, strategy: study.strategy, products: products(settings) });
// What the search agent looks for first, best room first.
const phrases = settings => products(settings).filter(product => product.verdict !== "skip").map(product => product.query);
// The chief executive's short version.
function brief(settings) {
    const all = products(settings), row = p => `${p.name} | ${p.price} | ${p.maxCost}`;
    return [`Market study ${study.checkedOn}. Sell at or under the local price; reject when supplier cost + shipping passes the ceiling (name | price SAR | ceiling SAR):`,
        ...all.filter(p => p.verdict === "go").map(row), "Only with cheap shipping: " + all.filter(p => p.verdict === "maybe").map(row).join("; "),
        "Not alone, margin too thin: " + all.filter(p => p.verdict === "skip").map(p => p.name).join("، "),
        `Plan: ${study.strategy.goal}. Order: ${study.strategy.steps.map(step => step.phase).join(" > ")}. ${study.strategy.rules.join("؛ ")}.`].join("\n");
}
module.exports = { ceiling, products, view, phrases, brief };
