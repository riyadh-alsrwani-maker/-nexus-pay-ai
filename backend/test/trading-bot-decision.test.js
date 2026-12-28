"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = (...parts) => fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");
const page = { window: {} };
vm.runInNewContext(file("public", "owner", "trading-bot-decision.js"), page);
const { explain, rows } = page.window.tradingBotDecision;
const plain = value => JSON.parse(JSON.stringify(value)); // objects from the page's own realm

const NOW = Date.parse("2026-12-28T14:30:00Z"); // 17:30 in Riyadh
const NAMES = { gold: { label: "الذهب", owns: symbol => symbol.startsWith("XAU") }, bitcoin: { label: "BTC", owns: symbol => symbol.startsWith("BTC") } };
const gold = extra => ({ symbol: "XAUUSD", status: "connected", ...extra });
const quiet = { at: "2026-12-28T14:29:00Z", decision: "no momentum" };

test("every reason the server can give has its own Arabic words", () => {
    const desk = file("services", "mt5DemoDesk.js"), agent = file("services", "mt5DemoAgent.js");
    const steps = desk.slice(desk.indexOf("function decide("), desk.indexOf("function accept("));
    const reasons = [...steps.matchAll(/return "([^"]+)"/g), ...agent.matchAll(/(?:problem|decision): "([^"]+)"/g)].map(match => match[1]);
    assert.ok(reasons.length >= 17, "the reasons were found in the source");
    for (const reason of reasons) {
        const text = explain(reason.endsWith(": ") ? reason + "سبب" : reason);
        assert.doesNotMatch(text, /[A-Za-z]{3,}/, reason);
        assert.doesNotMatch(text, /غير معرّف/, reason);
    }
});

test("the agent's own words are kept, and an order is not called a trade", () => {
    assert.equal(explain("the AI agent chose to wait: الزخم ضعيف"), "اختار الانتظار: الزخم ضعيف");
    assert.equal(explain("the AI agent chose to enter: زخم واضح"), "وافق على الدخول، ولا تُعرف النتيجة بعد إعادة تشغيل الخادم: زخم واضح");
    assert.equal(explain("buy order queued by the AI agent, daily loss up to 20%: زخم واضح"), "جهّز أمر شراء لإرساله إلى MT5: زخم واضح");
    assert.equal(explain("sell order queued by the AI agent, daily loss up to 5%: هبوط"), "جهّز أمر بيع لإرساله إلى MT5: هبوط");
    assert.match(explain("something new"), /غير معرّف/);
});

test("a market shows its last decision, and the agent's last answer stays visible under it", () => {
    const answer = { at: "2026-12-28T05:35:10Z", side: "sell", decision: "the AI agent chose to wait: الأدلة متضاربة" };
    assert.deepEqual(plain(rows([{ markets: [gold({ ...quiet, answer })] }], { gold: true, bitcoin: false }, NAMES, NOW)), [{
        market: "الذهب", at: "5:29 م", text: "لا توجد فرصة دخول الآن.",
        answer: "آخر رد من الذكاء الاصطناعي 8:35 ص، على فرصة بيع: اختار الانتظار: الأدلة متضاربة"
    }]);
});

test("an answer that is also the last decision is written once", () => {
    const answer = { at: quiet.at, side: "buy", decision: "the AI agent did not answer in time" };
    const [row] = rows([{ markets: [gold({ at: quiet.at, decision: answer.decision, answer })] }], { gold: true }, NAMES, NOW);
    assert.equal(row.text, "لم يرد الذكاء الاصطناعي خلال دقيقة، فلم تُفتح صفقة.");
    assert.equal(row.answer, null);
});

test("accounts with their own decisions each get a line, and one that never reported does not", () => {
    const bought = gold({ at: quiet.at, decision: "buy order queued by the AI agent, daily loss up to 20%: زخم" });
    const refused = gold({ at: "2026-12-28T14:29:01Z", decision: "today's loss is already past the agent's risk level" });
    const both = rows([{ server: "GTC-Demo", markets: [bought] }, { server: "Tickmill-Demo", markets: [refused] }], { gold: true }, NAMES, NOW);
    assert.deepEqual(plain(both.map(row => row.market)), ["الذهب، GTC-Demo", "الذهب، Tickmill-Demo"]);
    assert.match(both[0].text, /أمر شراء/);
    assert.match(both[1].text, /خسارة اليوم/);
    const one = rows([{ server: "GTC-Demo", markets: [gold({ status: "waiting" })] }, { server: "Tickmill-Demo", markets: [refused] }], { gold: true }, NAMES, NOW);
    assert.deepEqual(plain(one.map(row => row.market)), ["الذهب"]);
});

test("an old decision is not shown as the state now when MT5 stopped reporting", () => {
    const [row] = rows([{ markets: [gold({ ...quiet, status: "stale" })] }], { gold: true }, NAMES, NOW);
    assert.equal(row.text, "انقطع الاتصال بـ MT5. آخر قرار قبل الانقطاع: لا توجد فرصة دخول الآن.");
});

test("a reply read back after a restart is called saved", () => {
    const answer = { at: "2026-12-28T05:35:10Z", side: "buy", decision: "the AI agent chose to enter: زخم", saved: true };
    const [row] = rows([{ markets: [gold({ ...quiet, answer })] }], { gold: true }, NAMES, NOW);
    assert.match(row.answer, /^آخر رد محفوظ من الذكاء الاصطناعي 8:35 ص، على فرصة شراء: .*لا تُعرف النتيجة/);
});

test("an older day is named", () => {
    const old = gold({ at: "2026-12-27T14:00:00Z", decision: "late candle" });
    assert.match(rows([{ markets: [old] }], { gold: true }, NAMES, NOW)[0].at, /27 ديسمبر/);
});

test("a market without a decision says so, and one that is switched off is left out", () => {
    assert.deepEqual(plain(rows([{ markets: [gold({ status: "waiting" })] }], { gold: true, bitcoin: false }, NAMES, NOW)),
        [{ market: "الذهب", at: "", text: "لا تصل أسعار من MT5. تأكد من أنه مفتوح.", answer: null }]);
    assert.equal(rows([{ markets: [gold()] }], { gold: true }, NAMES, NOW)[0].text, "لم يصل قرار بعد. انتظر دقيقة.");
    assert.equal(rows([{ markets: [gold(quiet)] }], { gold: false, bitcoin: false }, NAMES, NOW).length, 0);
    assert.equal(rows([], undefined, NAMES, NOW).length, 0);
});

test("the page loads the words before the code that uses them", () => {
    const html = file("public", "owner", "index.html");
    const words = html.indexOf("/owner/trading-bot-decision.js"), code = html.indexOf("/owner/trading-bot.js");
    assert.ok(words > 0 && words < code);
    assert.ok(html.includes('id="tb-decision"') && html.includes('id="tb-decision-lines"'));
});
