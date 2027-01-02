"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createLanguages, LANGUAGES } = require("../services/miracleMarketing/languages");

test("12 global languages with markets and currencies", () => {
  const l = createLanguages();
  const codes = l.languages().map((x) => x.code);
  for (const c of ["ar","en","es","zh","fr","de","pt","hi","ja","ko","tr","id"]) assert.ok(codes.includes(c), c);
  assert.strictEqual(LANGUAGES.length, 12);
  assert.strictEqual(l.languages().find((x) => x.code === "ar").dir, "rtl");
  assert.ok(l.languages().every((x) => x.markets.length && x.currencies.length));
  assert.strictEqual(l.publishingEnabled, false);
});

test("localize surfaces with native review gate and risk warning", () => {
  const l = createLanguages();
  for (const code of ["fr","de","pt","hi","ja","ko","tr","id"]) {
    const r = l.localize({ code, surface: "social", sensitive: true });
    assert.strictEqual(r.ok, true, code);
    assert.strictEqual(r.status, "draft_requires_native_review");
    assert.ok(r.riskWarning && r.riskWarning.length > 5, code);
    assert.deepStrictEqual(r.channels, ["tiktok","instagram","youtube","x"]);
  }
  assert.strictEqual(l.localize({ code: "xx" }).ok, false);
});

test("forbidden profit claims blocked in multiple languages", () => {
  const l = createLanguages();
  assert.strictEqual(l.checkClaims("guaranteed profit").ok, false);
  assert.strictEqual(l.checkClaims("ربح مضمون").ok, false);
  assert.strictEqual(l.checkClaims("original digital products").ok, true);
});

test("content calendar rotates languages and channels as drafts", () => {
  const cal = createLanguages().calendar(14);
  assert.strictEqual(cal.length, 14);
  assert.ok(new Set(cal.map((c) => c.language)).size >= 12);
  assert.ok(cal.every((c) => c.status === "draft_requires_native_review"));
});
