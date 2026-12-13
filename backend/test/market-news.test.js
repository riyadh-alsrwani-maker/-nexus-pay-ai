"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { marketNewsTopics, readMarketNews } = require("../services/marketNews");

test("market news metadata uses a locked endpoint and sanitizes publisher links", async () => {
    const article = { title: " Example market headline ", url: "https://publisher.example/story?id=42&utm_medium=social#part",
        seendate: "20261212T030000Z", domain: "untrusted.example" };
    let calls = 0;
    const result = await readMarketNews("equities", { fetchImpl(url, options) {
        calls++;
        assert.equal(url.origin + url.pathname, "https://api.gdeltproject.org/api/v2/doc/doc");
        assert.equal(url.searchParams.get("query"), marketNewsTopics.equities);
        assert.equal(url.searchParams.get("maxrecords"), "8");
        assert.equal(url.searchParams.get("timespan"), "7d");
        assert.equal(options.redirect, "error");
        assert.ok(options.signal instanceof AbortSignal);
        return Response.json({ articles: [article, { ...article, url: "https://publisher.example/story?id=42" },
            { ...article, url: "https://127.1/article" }, { ...article, url: "https://[::1]/article" },
            { ...article, url: "https://user:password@publisher.example/story" },
            { ...article, url: "javascript:alert(1)" }, { ...article, url: "http://publisher.example/insecure" },
            { ...article, seendate: "20261131T030000Z" }
        ] });
    } });
    assert.equal(calls, 1);
    assert.equal(result.source, "GDELT");
    assert.ok(Number.isFinite(Date.parse(result.checkedAt)));
    assert.deepEqual(result.items, [{ title: "Example market headline", url: "https://publisher.example/story?id=42",
        domain: "publisher.example", indexedAt: "2026-12-12T03:00:00.000Z" }]);
});

test("market news distinguishes no articles from provider and validation errors", async () => {
    const fail = () => { throw Error("Private upstream detail"); };
    for (const topic of ["https://example.invalid", "constructor", "fx&timespan=1y", null]) {
        await assert.rejects(readMarketNews(topic, { fetchImpl: fail }), { message: "Unknown market news topic" });
    }
    const result = await readMarketNews("digitalAssets", { fetchImpl: () => Response.json({ articles: [] }) });
    assert.deepEqual(result.items, []);
    for (const fetchImpl of [fail, () => new Response(null, { status: 429 }),
        () => new Response("query unavailable", { headers: { "content-type": "text/plain" } }),
        () => Response.json({ articles: null }), () => Response.json({ articles: Array(9).fill({}) }),
        () => Response.json({ articles: [], oversized: "x".repeat(65_536) })]) {
        await assert.rejects(readMarketNews("fx", { fetchImpl }), { message: "Market news metadata unavailable" });
    }
});
