"use strict";

const fs = require("node:fs");
const path = require("node:path");

const categories = new Set([
    "market research", "business opportunity discovery", "technical problem solving",
    "digital product development", "software services", "business automation",
    "data intelligence", "commercial partnerships", "market intelligence",
    "digital service delivery"
]);
const textFields = ["category", "market", "problem", "offer", "source"];
const maxBytes = 1024 * 1024;

function normalize(row) {
    if (!row || !textFields.every(field =>
        typeof row[field] === "string" && row[field].trim() && row[field].length <= 500
    )) {
        throw new Error("Expected category, market, problem, offer and source");
    }
    const result = Object.fromEntries(textFields.map(field => [field, row[field].trim()]));
    if (!categories.has(result.category)) {
        throw new Error("Unknown opportunity category");
    }
    if (typeof row.requiresUpfrontSpend !== "boolean" ||
        !Number.isSafeInteger(row.effortHours) || row.effortHours < 0) {
        throw new Error("Expected requiresUpfrontSpend and nonnegative integer effortHours");
    }
    return { ...result, requiresUpfrontSpend: row.requiresUpfrontSpend, effortHours: row.effortHours };
}

function readObservations(file) {
    const descriptor = fs.openSync(file, "r");
    try {
        const data = Buffer.alloc(maxBytes + 1);
        const length = fs.readSync(descriptor, data, 0, data.length, 0);
        if (length > maxBytes) {
            throw new Error("File exceeds 1 MiB");
        }
        const rows = JSON.parse(data.toString("utf8", 0, length).replace(/^\uFEFF/, ""));
        if (!Array.isArray(rows) || rows.length > 500) {
            throw new Error("Expected an array of up to 500 observations");
        }
        return rows;
    } finally {
        fs.closeSync(descriptor);
    }
}

function discover(inputDir) {
    const scannedAt = new Date().toISOString();
    if (!inputDir) {
        return { status: "unconfigured", scannedAt, opportunities: [], errors: [] };
    }

    const errors = [];
    const candidates = new Map();
    let files;
    try {
        files = fs.readdirSync(inputDir, { withFileTypes: true })
            .filter(entry => entry.isFile() && entry.name.endsWith(".json"))
            .map(entry => entry.name)
            .sort();
        if (files.length > 25) {
            throw new Error("Input directory must contain at most 25 JSON files");
        }
    } catch {
        return {
            status: "unavailable", scannedAt, opportunities: [],
            errors: [{ message: "Input directory unavailable or exceeds the 25-file limit" }]
        };
    }

    for (const file of files) {
        let observations;
        try {
            observations = readObservations(path.join(inputDir, file));
        } catch {
            errors.push({ file, message: "Unreadable file or invalid observation array" });
            continue;
        }

        observations.forEach((raw, index) => {
            let observation;
            try {
                observation = normalize(raw);
            } catch (error) {
                errors.push({ file, row: index + 1, message: error.message });
                return;
            }

            const { source, ...candidate } = observation;
            const key = JSON.stringify(
                [candidate.category, candidate.market, candidate.problem, candidate.offer]
                    .map(value => value.toLowerCase().replace(/\s+/g, " "))
            );
            const existing = candidates.get(key);
            if (existing) {
                existing.sources.add(source);
                existing.requiresUpfrontSpend ||= candidate.requiresUpfrontSpend;
                existing.effortHours = Math.max(existing.effortHours, candidate.effortHours);
            } else {
                candidates.set(key, { ...candidate, sources: new Set([source]) });
            }
        });
    }

    const opportunities = Array.from(candidates.values(), candidate => ({
        ...candidate,
        sources: [...candidate.sources].sort(),
        status: candidate.requiresUpfrontSpend ? "requires_owner_approval" : "candidate_for_validation"
    }));
    opportunities.sort((a, b) =>
        Number(a.requiresUpfrontSpend) - Number(b.requiresUpfrontSpend) ||
        b.sources.length - a.sources.length ||
        a.effortHours - b.effortHours
    );
    return { status: errors.length ? "partial" : "scanned", scannedAt, opportunities, errors };
}

function startDiscovery(inputDir, intervalMs = 60_000) {
    let report = discover(inputDir);
    const timer = inputDir ? setInterval(() => { report = discover(inputDir); }, intervalMs) : null;
    timer?.unref();
    const getReport = () => report;
    getReport.close = () => clearInterval(timer);
    return getReport;
}

module.exports = { discover, startDiscovery };
