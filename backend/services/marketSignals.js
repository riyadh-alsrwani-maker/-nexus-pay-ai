"use strict";

const { readJson } = require("./boundedJson");
const { openMarketState } = require("./worldBankState");
const { worldBank } = require("./worldBankConfig");
const { countries, excludedCountries } = worldBank;

const internet = "IT.NET.USER.ZS";
const gdpIndicator = "NY.GDP.MKTP.CD";
const legacyCodes = new Map(Object.entries(countries).map(([code, country]) => [country.alpha2, code]));

function indicatorUrl(country, code) {
    const endpoint = new URL(worldBank.baseUrl + "/country/" + country + "/indicator/" + code);
    endpoint.search = new URLSearchParams({ format: worldBank.format, per_page: String(worldBank.perPage), mrnev: "3" }).toString();
    return endpoint;
}

function validObservation(row, code) {
    return row && typeof row.year === "string" && /^\d{4}$/.test(row.year) &&
        Number.isFinite(row.value) && row.value >= 0 && (code !== internet || row.value <= 100);
}

async function indicator(country, code, fetchImpl) {
    const response = await fetchImpl(indicatorUrl(country, code), { redirect: "error", signal: AbortSignal.timeout(25_000) });
    if (response.status !== 200) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Indicator unavailable");
    }
    const payload = await readJson(response, 128 * 1024);
    if (!Array.isArray(payload?.[1])) throw new Error("Invalid indicator response");
    const observations = payload[1].filter(row =>
        row?.indicator?.id === code &&
        (row.countryiso3code === country || row.country?.id === countries[country].alpha2)
    ).map(row => ({ value: row.value, year: row.date }))
        .filter(row => validObservation(row, code))
        .sort((a, b) => Number(b.year) - Number(a.year));
    return observations[0] ?? null;
}

function opportunity(code, cached, current) {
    const { use, gdp } = cached;
    if (!use) return null;
    return {
        market: countries[code].name,
        category: "market intelligence",
        problem: "Validate how local small businesses collect and reconcile sales records",
        offer: "Prototype a lightweight reporting workflow using a synthetic sales export",
        requiresUpfrontSpend: false,
        effortHours: 8,
        sources: [indicatorUrl(code, internet).href, ...(gdp ? [indicatorUrl(code, gdpIndicator).href] : [])],
        status: "candidate_for_validation",
        marketEvidence: {
            countryCode: code,
            internetUsePercent: use.value,
            internetUseYear: use.year,
            internetUseLastVerifiedAt: use.checkedAt,
            gdpUsd: gdp?.value ?? null,
            gdpYear: gdp?.year ?? null,
            gdpLastVerifiedAt: gdp?.checkedAt ?? null,
            stale: !current.use || Boolean(gdp && !current.gdp)
        }
    };
}

function savedObservation(row, code) {
    if (!validObservation(row, code) || typeof row.checkedAt !== "string" || !Number.isFinite(Date.parse(row.checkedAt))) return null;
    return { value: row.value, year: row.year, checkedAt: row.checkedAt };
}

function startMarketSignals(value, { fetchImpl = globalThis.fetch, intervalMs = 86_400_000, statePath } = {}) {
    const requested = value === undefined ? Object.keys(countries).filter(code => countries[code].enabled) : value.toUpperCase().split(",").map(code => code.trim()).filter(Boolean);
    const codes = [...new Set(requested.filter(code => !excludedCountries.includes(code)).map(code => legacyCodes.get(code) ?? code))];
    let snapshot = { status: "unconfigured", checkedAt: null, opportunities: [], failedCountries: [], countryStatus: {}, cache: "disabled" };
    if (!worldBank.enabled || codes.length === 0) return { get: () => snapshot, refresh: async () => snapshot, close() {} };
    if (codes.some(code => !Object.hasOwn(countries, code) || !countries[code].enabled)) {
        throw new Error("World Bank country codes must be enabled in the country configuration");
    }

    const state = openMarketState(statePath);
    const lastAvailable = Object.fromEntries(codes.map(code => {
        const row = state.data[code];
        return [code, {
            use: savedObservation(row?.use, internet),
            gdp: savedObservation(row?.gdp, gdpIndicator),
            checkedAt: typeof row?.checkedAt === "string" && Number.isFinite(Date.parse(row.checkedAt)) ? row.checkedAt : null
        }];
    }));
    snapshot = {
        ...snapshot, status: "loading", cache: state.status,
        opportunities: codes.map(code => opportunity(code, lastAvailable[code], {})).filter(Boolean),
        countryStatus: Object.fromEntries(codes.map(code =>
            [code, { status: "pending_verification", checkedAt: lastAvailable[code].checkedAt }]))
    };
    let pending;
    let closed = false;
    async function refresh() {
        if (closed) return snapshot;
        if (pending) return pending;
        pending = (async () => {
            const opportunities = [];
            const failedCountries = [];
            const countryStatus = {};
            const results = new Map(codes.map(code => [code, {}]));
            const requests = codes.flatMap(country => [[country, "use", internet], [country, "gdp", gdpIndicator]]);
            for (let i = 0; i < requests.length && !closed; i += 5) {
                await Promise.all(requests.slice(i, i + 5).map(async ([country, name, code]) => {
                    try { results.get(country)[name] = await indicator(country, code, fetchImpl); }
                    catch { results.get(country)[name] = null; }
                }));
            }
            if (closed) return snapshot;
            for (const code of codes) {
                const incoming = results.get(code);
                const previous = lastAvailable[code];
                const use = incoming.use && (!previous.use || incoming.use.year >= previous.use.year) ? incoming.use : null;
                const gdp = incoming.gdp && (!previous.gdp || incoming.gdp.year >= previous.gdp.year) ? incoming.gdp : null;
                const checkedAt = new Date().toISOString();
                countryStatus[code] = {
                    status: use && gdp ? "verified" : use || gdp ? "partial" : "unavailable",
                    checkedAt,
                    indicators: { internetUse: Boolean(use), gdp: Boolean(gdp) }
                };
                if (!use || !gdp) failedCountries.push(code);
                const cached = lastAvailable[code] = {
                    use: use ? { ...use, checkedAt } : previous.use,
                    gdp: gdp ? { ...gdp, checkedAt } : previous.gdp,
                    checkedAt
                };
                const candidate = opportunity(code, cached, { use, gdp });
                if (candidate) opportunities.push(candidate);
            }
            state.save(lastAvailable);
            snapshot = {
                status: failedCountries.length === 0 ? "scanned" :
                    failedCountries.length < codes.length || Object.values(countryStatus).some(country => country.status === "partial")
                        ? "partial" : "unavailable",
                checkedAt: new Date().toISOString(), opportunities: opportunities.sort((a, b) => a.market.localeCompare(b.market)),
                failedCountries: failedCountries.sort(), countryStatus, cache: state.status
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
