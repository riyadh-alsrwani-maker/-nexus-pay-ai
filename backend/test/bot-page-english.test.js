"use strict";

// Every Arabic piece of the bot page, its scripts and the server's answers has an English pair, and no pair is left over.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const at = (...parts) => fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");
const ARABIC = /[\u0600-\u06FF]/;
let pairs;
vm.runInNewContext(at("public", "bot", "en.js"), { window: { miracle: { load: english => { pairs = { ...english }; } } } });

const page = at("public", "bot", "index.html");
const clean = text => text.replace(/\s+/g, " ").trim();
const inPage = [...page.replace(/<svg[\s\S]*?<\/svg>/g, "<svg>").split(/<[^>]*>/).map(clean), ...[...page.matchAll(/\b(?:aria-label|title|alt|content)="([^"]*)"/g)].map(match => match[1])];
// Comments hold no quoted Arabic, so every quoted Arabic string is shown to someone.
const quoted = file => [...file.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map(match => match[1]);
const inScripts = ["bot.js", "trade.js"].flatMap(name => quoted(at("public", "bot", name)));
// The size question and issuing codes are not on this page.
const OTHER = ["اختر المدة، وعددًا من 1 إلى 100.", "فعّل الرمز أولًا، ثم غيّر عدد العقود.", "اختر عدد العقود من 1 إلى 100.", "وافق أولًا على أن زيادة العقود تزيد الخسارة بالنسبة نفسها.",
    "الاشتراك غير موجود أو أُلغي من قبل.", "لا يوجد أمر معلّق في هذا الاشتراك."];
const inAnswers = [...quoted(at("services", "botPasses.js")), ...quoted(at("routes", "botPasses.js"))].filter(text => !OTHER.includes(text));
const shown = new Set([...inPage, ...inScripts, ...inAnswers].filter(text => ARABIC.test(text)));

test("nothing Arabic on the page is without English", () => {
    assert.deepEqual([...shown].filter(text => !Object.hasOwn(pairs, text)), []);
});

test("no English pair is left without its Arabic, and none is Arabic itself", () => {
    assert.deepEqual(Object.keys(pairs).filter(text => !shown.has(text)), []);
    assert.deepEqual(Object.values(pairs).filter(text => ARABIC.test(text) || !text.trim()), []);
});

test("the English keeps every number and the places for values", () => {
    const marks = text => (text.match(/\{\d\}|\d+(?:\.\d+)?/g) ?? []).sort();
    for (const [arabic, english] of Object.entries(pairs)) for (const mark of marks(arabic)) assert.ok(marks(english).includes(mark), arabic);
});

test("the English page still says that the rules lost and that trading can cost the capital", () => {
    const english = Object.values(pairs).join("\n");
    assert.match(english, /they lost money after the spread/);
    assert.match(english, /not a licensed capital market institution/);
    assert.doesNotMatch(english, /guaranteed profit|risk.free|any broker/i);
});
