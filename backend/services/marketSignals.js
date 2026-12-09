"use strict";

const { readJson } = require("./boundedJson");
const { worldBank } = require("./worldBankConfig");
const { countries, excludedCountries } = worldBank;

const internet = "IT.NET.USER.ZS";
const gdpIndicator = "NY.GDP.MKTP.CD";
const legacyCodes = new Map(Object.entries(countries).map(([code, country]) => [country.alpha2, code]));

async function indicator(country, code, fetchImpl) {
    const endpoint = new URL(worldBank.baseUrl + "/country/" + country + "/indicator/" + code);
    endpoint.search = new URLSearchParams({ format: worldBank.format, per_page: String(worldBank.perPage), mrnev: "3" }).toString();
    const response = await fetchImpl(endpoint, { redirect: "error", signal: AbortSignal.timeout(8000) });
    if (response.status !== 200) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Indicator unavailable");
    }
    const payload = await readJson(response, 128 * 1024);
    if (!Array.isArray(payload?.[1])) throw new Error("Invalid indicator response");
    const observations = payload[1].filter(row =>
        row?.indicator?.id === code &&
        (row.countryiso3code === country || row.country?.id === countries[country].alpha2) &&
        /^\d{4}$/.test(row.date) && Number.isFinite(row.value) && row.value >= 0 &&
        (code !== internet || row.value <= 100)
    ).sort((a, b) => Number(b.date) - Number(a.date));
    if (observations.length === 0) return null;
    const latest = observations[0];
    return { value: latest.value, year: latest.date, source: endpoint.href };
}

function startMarketSignals(value, { fetchImpl = globalThis.fetch, intervalMs = 86_400_000 } = {}) {
    const requested = value === undefined ? Object.keys(countries).filter(code => countries[code].enabled) : value.toUpperCase().split(",").map(code => code.trim()).filter(Boolean);
    const codes = [...new Set(requested.filter(code => !excludedCountries.includes(code)).map(code => legacyCodes.get(code) ?? code))];
    let snapshot = { status: "unconfigured", checkedAt: null, opportunities: [], failedCountries: [], countryStatus: {} };
    if (!worldBank.enabled || codes.length === 0) return { get: () => snapshot, refresh: async () => snapshot, close() {} };
    if (codes.some(code => !Object.hasOwn(countries, code) || !countries[code].enabled)) {
        throw new Error("World Bank country codes must be enabled in the country configuration");
    }
    snapshot = { ...snapshot, status: "loading", countryStatus: Object.fromEntries(codes.map(code =>
        [code, { status: "pending_verification", checkedAt: null }])) };
    const lastAvailable = new Map();
    let pending;
    let closed = false;
    async function refresh() {
        if (closed) return snapshot;
        if (pending) return pending;
        pending = (async () => {
            const opportunities = [];
            const failedCountries = [];
            const countryStatus = {};
            async function scanCountry(code) {
                const [useResult, incomeResult] = await Promise.allSettled([
                    indicator(code, internet, fetchImpl), indicator(code, gdpIndicator, fetchImpl)
                ]);
                const use = useResult.status === "fulfilled" ? useResult.value : null;
                const gdp = incomeResult.status === "fulfilled" ? incomeResult.value : null;
                countryStatus[code] = {
                    status: use && gdp ? "verified" : use || gdp ? "partial" : "unavailable",
                    checkedAt: new Date().toISOString(),
                    indicators: { internetUse: Boolean(use), gdp: Boolean(gdp) }
                };
                if (!use || !gdp) failedCountries.push(code);
                if (!use) {
                    const last = lastAvailable.get(code);
                    if (last) opportunities.push({ ...last, marketEvidence: { ...last.marketEvidence, stale: true } });
                    return;
                }
                const opportunity = {
                    market: countries[code].name,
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
                        gdpUsd: gdp?.value ?? null,
                        gdpYear: gdp?.year ?? null,
                        stale: false
                    }
                };
                lastAvailable.set(code, opportunity);
                opportunities.push(opportunity);
            }
            for (let i = 0; i < codes.length && !closed; i += 3) {
                await Promise.all(codes.slice(i, i + 3).map(scanCountry));
            }
            opportunities.sort((a, b) => a.market.localeCompare(b.market));
            if (!closed) snapshot = {
                status: failedCountries.length === 0 ? "scanned" :
                    opportunities.some(item => !item.marketEvidence.stale) ? "partial" : "unavailable",
                checkedAt: new Date().toISOString(), opportunities, failedCountries: failedCountries.sort(), countryStatus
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
