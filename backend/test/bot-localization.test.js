"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { botPage, allBotPages, T } = require("../services/miracleMarketing/botLocalization");

test("every market has full bot page in local language with 500 USD local price", () => {
  const pages = allBotPages();
  assert.ok(pages.length >= 25);
  assert.strictEqual(Object.keys(T).length, 12);
  for (const p of pages) {
    assert.strictEqual(p.ok, true, p.market);
    assert.ok(p.title.includes("NexusGridAI Pro"), p.market);
    assert.ok(p.desc.length > 40 && p.risk.length > 40, p.market);
    assert.strictEqual(p.features.length, 5);
    assert.strictEqual(p.install.length, 6);
    assert.ok(p.support.length > 30 && p.faq.length === 3);
    assert.strictEqual(p.price.equivalentUsd, 500);
    assert.ok(p.price.amount > 0 && p.price.currency);
    assert.strictEqual(p.publishingEnabled, false);
  }
});

test("known markets map language/currency/price correctly", () => {
  const sa = botPage({ market: "SA" });
  assert.strictEqual(sa.language, "ar"); assert.strictEqual(sa.dir, "rtl");
  assert.deepStrictEqual([sa.price.amount, sa.price.currency], [1875, "SAR"]);
  const gb = botPage({ market: "GB" });
  assert.strictEqual(gb.language, "en"); assert.strictEqual(gb.price.currency, "GBP");
  assert.strictEqual(gb.price.amount, 395);
  const jp = botPage({ market: "JP" });
  assert.strictEqual(jp.language, "ja"); assert.strictEqual(jp.price.amount, 78000);
  assert.strictEqual(botPage({ market: "KP" }).ok, false);
});
