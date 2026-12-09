"use strict";

const { readJson } = require("./boundedJson");

const origin = "https://api.worldbank.org";
const internet = "IT.NET.USER.ZS";
const income = "NY.GDP.PCAP.CD";

async function indicator(country, code, fetchImpl) {
    const endpoint = new URL("/v2/country/" + country + "/indicator/" + code, origin);
    endpoint.search = new URLSearchParams({ format: "json", mrnev: "3" }).toString();
    const response = await fetchImpl(endpoint, { redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Indicator unavailable");
    }
    const payload = await readJson(response, 128 * 1024);
    if (!Array.isArray(payload?.[1])) throw new Error("Invalid indicator response");
    const observations = payload[1].filter(row =>
        row?.indicator?.id === code && row.country?.id === country &&
        typeof row.country.value === "string" && row.country.value.length <= 80 &&
        /^\d{4}$/.test(row.date) && Number.isFinite(row.value) && row.value >= 0 &&
        (code !== internet || row.value <= 100)
    ).sort((a, b) => Number(b.date) - Number(a.date));
    if (observations.length === 0) return null;
    const latest = observations[0];
    return { value: latest.value, year: latest.date, market: latest.country.value, source: endpoint.href };
}

function startMarketSignals(value, { fetchImpl = globalThis.fetch, intervalMs = 86_400_000 } = {}) {
    const codes = [...new Set((value || "").toUpperCase().split(",").map(code => code.trim()).filter(Boolean))];
    let snapshot = { status: "unconfigured", checkedAt: null, opportunities: [], failedCountries: [] };
    if (codes.length === 0) return { get: () => snapshot, refresh: async () => snapshot, close() {} };
    if (codes.length > 6 || codes.some(code => !/^[A-Z]{2}$/.test(code))) {
        throw new Error("World Bank country codes must contain up to six ISO alpha-2 codes");
    }
    snapshot = { ...snapshot, status: "loading" };
    const lastAvailable = new Map();
    let pending;
    let closed = false;
    async function refresh() {
        if (closed) return snapshot;
        if (pending) return pending;
        pending = (async () => {
            const opportunities = [];
            const failedCountries = [];
            for (const code of codes) {
                if (closed) break;
                const [useResult, incomeResult] = await Promise.allSettled([
                    indicator(code, internet, fetchImpl), indicator(code, income, fetchImpl)
                ]);
                const use = useResult.status === "fulfilled" ? useResult.value : null;
                const gdp = incomeResult.status === "fulfilled" ? incomeResult.value : null;
                if (useResult.status === "rejected" || incomeResult.status === "rejected" || !use) {
                    failedCountries.push(code);
                }
                if (!use) {
                    const last = lastAvailable.get(code);
                    if (last) opportunities.push({ ...last, marketEvidence: { ...last.marketEvidence, stale: true } });
                    continue;
                }
                const opportunity = {
                    market: use.market,
                    category: "market intelligence",
                    problem: "Validate how local small businesses collect and reconcile sales records",
                    offer: "Prototype a lightweight reporting workflow using a synthetic sales export",
                    requiresUpfrontSpend: false,
                    effortHours: 8,
                    sources: [use.source, ...(gdp ? [gdp.source] : [])],
                    status: "candidate_for_validation",
                    marketEvidence: {
                        countryCode: code,
                        internetUsePercent: use.value,
                        internetUseYear: use.year,
                        gdpPerCapitaUsd: gdp?.value ?? null,
                        gdpPerCapitaYear: gdp?.year ?? null,
                        stale: false
                    }
                };
                lastAvailable.set(code, opportunity);
                opportunities.push(opportunity);
            }
            if (!closed) snapshot = {
                status: failedCountries.length === 0 ? "scanned" :
                    opportunities.some(item => !item.marketEvidence.stale) ? "partial" : "unavailable",
                checkedAt: new Date().toISOString(), opportunities, failedCountries
            };
            return snapshot;
        })().finally(() => { pending = undefined; });
        return pending;
    }
    const timer = setInterval(() => { void refresh(); }, intervalMs);
    timer.unref();
    void refresh();
    return { get: () => snapshot, refresh, close() { closed = true; clearInterval(timer); } };
}

module.exports = { startMarketSignals };
