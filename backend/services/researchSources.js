"use strict";

const { readJson } = require("./boundedJson");

const researchTopics = Object.freeze({
    ai: "artificial intelligence evaluation reliability",
    markets: "market intelligence small business digital adoption",
    opportunities: "entrepreneurship business opportunity discovery"
});

const MAX_ITEMS = 5;
const MAX_RESPONSE_BYTES = 64 * 1024;

async function readResearchSources(topic, { fetchImpl = globalThis.fetch } = {}) {
    if (typeof topic !== "string" || !Object.hasOwn(researchTopics, topic)) {
        throw new TypeError("Unknown public research topic");
    }

    const url = new URL("https://api.crossref.org/works");
    url.searchParams.set("query.bibliographic", researchTopics[topic]);
    url.searchParams.set("select", "DOI,title,issued");
    url.searchParams.set("rows", String(MAX_ITEMS));
    const since = new Date();
    since.setUTCFullYear(since.getUTCFullYear() - 1);
    url.searchParams.set("filter", "from-pub-date:" + since.toISOString().slice(0, 10));
    url.searchParams.set("sort", "published");
    url.searchParams.set("order", "desc");

    let records;
    try {
        const response = await fetchImpl(url, {
            headers: { Accept: "application/json" },
            redirect: "error",
            signal: AbortSignal.timeout(8_000)
        });
        if (response.status !== 200 || !response.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
            void response.body?.cancel().catch(() => {});
            throw new Error("Unexpected research response");
        }
        records = (await readJson(response, MAX_RESPONSE_BYTES))?.message?.items;
        if (!Array.isArray(records) || records.length > MAX_ITEMS) throw new Error("Invalid works list");
    } catch {
        throw new Error("Crossref metadata unavailable");
    }

    const items = [];
    const seen = new Set();
    for (const record of records) {
        const doi = typeof record?.DOI === "string" ? record.DOI.toLowerCase() : "";
        const title = Array.isArray(record?.title) && typeof record.title[0] === "string" ? record.title[0].trim() : "";
        if (!/^10\.\d{4,9}\/[a-z0-9][a-z0-9._/;():-]{0,240}$/.test(doi) ||
            doi.split("/").some(segment => segment === "." || segment === "..") ||
            seen.has(doi) || !title || title.length > 400 || /[\u0000-\u001f\u007f]/.test(title)) continue;
        const year = record.issued?.["date-parts"]?.[0]?.[0];
        seen.add(doi);
        items.push({ doi, title, year: Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : null,
            url: "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/") });
    }
    return { source: "Crossref", topic, checkedAt: new Date().toISOString(), items };
}

module.exports = { researchTopics, readResearchSources };
