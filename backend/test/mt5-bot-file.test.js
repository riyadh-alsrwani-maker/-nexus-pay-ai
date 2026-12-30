"use strict";

// The bot file the owner downloads is public, so its defaults matter as much as the server's rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = name => fs.readFileSync(path.join(__dirname, "..", "public", "owner", name), "utf8");
const bot = read("MiracleMT5Execution.mq5");
const input = name => bot.match(new RegExp("^input\\s+\\w+\\s+" + name + "\\s*=\\s*(.*?);", "m"))?.[1];

test("the bot accepts the brokers in services/brokers.js, and never GTC", () => {
    assert.match(input("AllowedServers"), /^"Tickmill-Live,Tickmill-Demo,/);
    for (const name of ["MiracleMT5Execution.mq5", "MiracleMT5Setup.mq5", "MiracleMT5Setup.txt"]) assert.doesNotMatch(read(name), /GTC/i, name);
});

test("the published bot keeps the real account locked and holds no account number or secret", () => {
    assert.equal(input("AllowRealAccount"), "false");
    assert.equal(input("ExecutionLogin"), "0");
    assert.equal(input("SharedSecret"), '""');
});

test("the bot works with its defaults: only the key has to be entered", () => {
    assert.deepEqual(["Contracts", "MaxLossAtStop", "MaxDailyLossPercent", "TrailWithCandle"].map(input), ["100", "200.0", "LOSS_5", "false"]);
    assert.match(bot, /botLogin = ExecutionLogin > 0 \? ExecutionLogin : AccountInfoInteger\(ACCOUNT_LOGIN\)/);
});

test("the key is kept for each account and never written to the chart or the log", () => {
    assert.match(bot, /"miracle-key-" \+ IntegerToString\(botLogin\)/);
    for (const line of bot.split("\n").filter(text => /\b(Print|PrintFormat|Comment|Tell|Alert)\(/.test(text))) assert.doesNotMatch(line, /botSecret|SavedKey|\bpasted\b|, SharedSecret/);
    assert.equal(bot.match(/\bSharedSecret\b(?!:)/g).length, 2, "the input and the one place that reads it");
});

test("the owner page offers the version that the bot file holds", () => {
    const version = bot.match(/^#property version\s+"([\d.]+)"/m)[1];
    assert.ok(read("index.html").includes('download="MiracleMT5Setup-' + version + '.mq5"'));
    assert.deepEqual([...new Set(bot.match(/MIRACLE \d+\.\d+/g))], ["MIRACLE " + version]);
});

test("the public bot page offers the same version, and Tickmill until the server names more brokers", () => {
    const page = fs.readFileSync(path.join(__dirname, "..", "public", "bot", "index.html"), "utf8");
    const version = bot.match(/^#property version\s+"([\d.]+)"/m)[1];
    assert.ok(page.includes('download="MiracleMT5Setup-' + version + '.mq5"'));
    const offered = [...page.matchAll(/<option value="(.*?)">/g)].map(match => match[1]);
    assert.deepEqual(offered, ["tickmill"]);
    assert.doesNotMatch(page, /GTC/i);
});

test("every order passes the margin check before it is sent, and an unknown margin refuses it", () => {
    const execute = bot.slice(bot.indexOf("void Execute("), bot.indexOf("bool ParseOrder("));
    const check = execute.indexOf("if(!MarginAllows("), sent = execute.indexOf("trade.Buy(");
    assert.ok(check > 0 && check < sent);
    assert.equal(bot.match(/trade\.(Buy|Sell)\(/g).length, 2, "no other place opens a trade");
    const rule = bot.slice(bot.indexOf("bool MarginAllows("), bot.indexOf("void Execute("));
    assert.match(rule, /!OrderCalcMargin\([^)]*\) \|\| !MathIsValidNumber\(needed\)[^\n]*\n\s*return false/);
    assert.doesNotMatch(rule, /ACCOUNT_MARGIN_LEVEL/, "MT5 reports 0 with no open trade");
    assert.equal(input("MinMarginLevel"), "300.0");
});
