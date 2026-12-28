"use strict";

// The bot file the owner downloads is public, so its defaults matter as much as the server's rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = name => fs.readFileSync(path.join(__dirname, "..", "public", "owner", name), "utf8");
const bot = read("MiracleMT5Execution.mq5");
const input = name => bot.match(new RegExp("^input\\s+\\w+\\s+" + name + "\\s*=\\s*(.*?);", "m"))?.[1];

test("the bot accepts Tickmill only, with the demo and the real server", () => {
    assert.equal(input("AllowedServers"), '"Tickmill-Live,Tickmill-Demo"');
    for (const name of ["MiracleMT5Execution.mq5", "MiracleMT5Setup.mq5", "MiracleMT5Setup.txt"]) assert.doesNotMatch(read(name), /GTC/i, name);
});

test("the published bot keeps the real account locked and holds no account number or secret", () => {
    assert.equal(input("AllowRealAccount"), "false");
    assert.equal(input("ExecutionLogin"), "0");
    assert.equal(input("SharedSecret"), '""');
});

test("the owner page offers the version that the bot file holds", () => {
    const version = bot.match(/^#property version\s+"([\d.]+)"/m)[1];
    assert.ok(read("index.html").includes('download="MiracleMT5Setup-' + version + '.mq5"'));
    assert.deepEqual([...new Set(bot.match(/MIRACLE \d+\.\d+/g))], ["MIRACLE " + version]);
});

test("the public bot page offers the same version and only servers the bot accepts", () => {
    const page = fs.readFileSync(path.join(__dirname, "..", "public", "bot", "index.html"), "utf8");
    const version = bot.match(/^#property version\s+"([\d.]+)"/m)[1];
    assert.ok(page.includes('download="MiracleMT5Setup-' + version + '.mq5"'));
    const offered = [...page.matchAll(/<option>(.*?)<\/option>/g)].map(match => match[1]);
    assert.deepEqual(offered, ["Tickmill-Demo"]);
    assert.doesNotMatch(page, /GTC/i);
});
