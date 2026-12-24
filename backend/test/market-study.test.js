"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const rules = require("../services/profitRules");
const study = require("../services/marketStudy");
const data = require("../data/marketStudy.json");
const { skills } = require("../data/ceoSkills.json");

test("paying the ceiling still leaves the owner's profit and margin, and one riyal more does not", () => {
    for (const p of study.products(rules.DEFAULTS).filter(p => p.verdict !== "skip")) {
        const at = cost => rules.margin(p.price, { cost, shipping: 0 }, rules.DEFAULTS), ok = m => m.profit >= rules.DEFAULTS.minProfit && m.percent >= rules.DEFAULTS.minMargin;
        assert.ok(p.price <= p.local, p.id); assert.ok(ok(at(p.maxCost)), p.id); assert.ok(!ok(at(p.maxCost + 1)), p.id);
    }
});
test("the study is ordered, searchable, sourced and never offers a blocked product", () => {
    const all = study.products(rules.DEFAULTS), go = all.filter(p => p.verdict === "go");
    assert.equal(new Set(all.map(p => p.id)).size, all.length); assert.ok(go.length >= 3);
    assert.equal(study.phrases(rules.DEFAULTS)[0], all[0].query);
    for (const p of all) { assert.match(p.query, /^[a-z ]+$/); assert.ok(!rules.blocked({ name: p.query + " " + p.name, category: "" }), p.id); if (p.source) assert.equal(new URL(p.source).protocol, "https:"); }
    assert.ok(all.filter(p => p.verdict === "go").every(p => !p.flags.includes("heavy") && !p.flags.includes("fragile")));
});
test("the plan uses the chief executive's real skills and its brief fits his state", () => {
    const known = new Set(skills.map(s => s.id)), ids = new Set(data.products.map(p => p.id));
    for (const step of data.strategy.steps) for (const id of step.skills) assert.ok(known.has(id), id);
    for (const bundle of data.strategy.bundles) for (const id of bundle.items) assert.ok(ids.has(id), id);
    const brief = study.brief(rules.DEFAULTS); assert.ok(brief.length < 1700, String(brief.length)); assert.match(brief, /موزع علب المشروبات/);
});
test("stricter owner limits lower every ceiling", () => {
    const strict = study.products({ ...rules.DEFAULTS, minMargin: 30 });
    for (const p of strict) assert.ok(p.maxCost <= study.products(rules.DEFAULTS).find(q => q.id === p.id).maxCost);
});
