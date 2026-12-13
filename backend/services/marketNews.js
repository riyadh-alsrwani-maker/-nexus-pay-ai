"use strict";

const { isIP } = require("node:net");
const { readJson } = require("./boundedJson");

const marketNewsTopics = Object.freeze({
    equities: '("stock market" OR "equity markets")',
    fx: '("foreign exchange market" OR "currency market")',
    digitalAssets: '("digital assets" OR "cryptocurrency markets")'
});
const MAX_ARTICLES = 8;

function parseIndexedTime(value) {
    if (typeof value !== "string") return null;
    const date = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
    if (!date) return null;
    const [, year, month, day, hour, minute, second] = date;
    const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}.000Z`;
    const parsed = new Date(iso);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString() === iso ? iso : null;
}

function publisherUrl(value) {
    if (typeof value !== "string" || value.length > 1600 || /[\u0000-\u0020\u007f\\]/.test(value)) return null;
    let url;
    try { url = new URL(value); } catch { return null; }
    const host = url.hostname;
    if (url.protocol !== "https:" || url.username || url.password || url.port || isIP(host) ||
        !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*\.?$/i.test(host) ||
        /\.(?:localhost|local|internal|onion|home|lan)\.?$/i.test(host)) return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
        if (/^utm_/i.test(key) || ["gclid", "fbclid"].includes(key.toLowerCase())) url.searchParams.delete(key);
    }
    return url;
}

/** Reads article metadata only. Publisher destinations are displayed as links and never fetched here. */
async function readMarketNews(topic, { fetchImpl = globalThis.fetch } = {}) {
    if (typeof topic !== "string" || !Object.hasOwn(marketNewsTopics, topic)) throw new TypeError("Unknown market news topic");
    const url = new URL("https://api.gdeltproject.org/api/v2/doc/doc");
    url.search = new URLSearchParams({
        query: marketNewsTopics[topic], mode: "ArtList", format: "json",
        maxrecords: String(MAX_ARTICLES), timespan: "7d", sort: "DateDesc"
    }).toString();

    let articles;
    try {
        const response = await fetchImpl(url, { headers: { Accept: "application/json" },
            redirect: "error", signal: AbortSignal.timeout(8_000) });
        if (response.status !== 200 || !response.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
            void response.body?.cancel().catch(() => {});
            throw new Error("Unexpected news response");
        }
        articles = (await readJson(response, 64 * 1024))?.articles;
        if (!Array.isArray(articles) || articles.length > MAX_ARTICLES) throw new Error("Invalid article list");
    } catch {
        throw new Error("Market news metadata unavailable");
    }

    const items = [];
    const seen = new Set();
    for (const article of articles) {
        const title = typeof article?.title === "string" ? article.title.trim() : "";
        const link = publisherUrl(article?.url);
        const indexedAt = parseIndexedTime(article?.seendate);
        if (!link || !indexedAt || !title || title.length > 400 || /[\u0000-\u001f\u007f]/.test(title) || seen.has(link.href)) continue;
        seen.add(link.href);
        items.push({ title, url: link.href, domain: link.hostname, indexedAt });
    }
    return { source: "GDELT", topic, checkedAt: new Date().toISOString(), items };
}

module.exports = { marketNewsTopics, readMarketNews };
