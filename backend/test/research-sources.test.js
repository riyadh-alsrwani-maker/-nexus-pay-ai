"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { readResearchSources, researchTopics } = require("../services/researchSources");

test("Crossref reader uses a fixed endpoint, validates and deduplicates citations", async () => {
    const record = { DOI: "10.1234/Example.1", title: [" Public research  "], issued: { "date-parts": [[2025, 1]] },
        URL: "https://example.invalid/ignored", abstract: "Ignored text" };
    const result = await readResearchSources("ai", { fetchImpl(url, options) {
        assert.equal(url.origin + url.pathname, "https://api.crossref.org/works");
        assert.equal(url.searchParams.get("query.bibliographic"), researchTopics.ai);
        assert.equal(url.searchParams.get("rows"), "5");
        assert.equal(options.redirect, "error");
        assert.ok(options.signal instanceof AbortSignal);
        return Response.json({ message: { items: [
            record, record, { ...record, DOI: "10.1234/a/../../b" }, { ...record, DOI: "//example.invalid" },
            { ...record, DOI: "10.1234/Other", issued: null }
        ] } });
    } });
    assert.equal(result.source, "Crossref");
    assert.ok(Number.isFinite(Date.parse(result.checkedAt)));
    assert.deepEqual(result.items, [
        { doi: "10.1234/example.1", title: "Public research", year: 2025, url: "https://doi.org/10.1234/example.1" },
        { doi: "10.1234/other", title: "Public research", year: null, url: "https://doi.org/10.1234/other" }
    ]);
});

test("Crossref reader distinguishes an empty list from failures", async () => {
    const fetchImpl = () => { throw Error("Do not disclose provider error detail"); };
    for (const topic of ["https://example.invalid", "constructor", {}, null]) {
        await assert.rejects(readResearchSources(topic, { fetchImpl }), { message: "Unknown public research topic" });
    }
    const result = await readResearchSources("markets", { fetchImpl: () => Response.json({ message: { items: [] } }) });
    assert.deepEqual(result.items, []);
    const responses = [
        () => new Response(null, { status: 503 }),
        () => Response.json({ message: { items: {} } }),
        () => Response.json({ message: { items: Array(6).fill({}) } }),
        () => new Response("{", { headers: { "content-type": "application/json" } }),
        () => Response.json({ message: { items: [], oversized: "x".repeat(65_536) } }),
        () => new Response("<html></html>", { headers: { "content-type": "text/html" } }),
        fetchImpl
    ];
    for (const stub of responses) {
        await assert.rejects(readResearchSources("opportunities", { fetchImpl: stub }), { message: "Crossref metadata unavailable" });
    }
});
