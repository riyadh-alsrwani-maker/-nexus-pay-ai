"use strict";

const fs = require("node:fs");

function readInvestmentLinks(file) {
    if (!file) return { status: "unconfigured", links: new Map() };
    try {
        const info = fs.lstatSync(file);
        if (!info.isFile() || info.size > 128 * 1024) throw new Error();
        const records = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!Array.isArray(records) || records.length > 500) throw new Error();
        const links = new Map();
        const entries = new Set();
        for (const { investmentId, journalEntryId, principalLineId, opportunityId } of records) {
            if (![investmentId, journalEntryId, principalLineId].every(id => Number.isSafeInteger(id) && id > 0) ||
                (opportunityId !== undefined && (typeof opportunityId !== "string" || !/^[a-f0-9]{64}$/.test(opportunityId))) ||
                links.has(investmentId) || entries.has(journalEntryId)) throw new Error();
            entries.add(journalEntryId);
            links.set(investmentId, { journalEntryId, principalLineId, opportunityId: opportunityId ?? null });
        }
        return { status: "configured", links };
    } catch {
        return { status: "invalid", links: new Map() };
    }
}

function reconcileInvestment(db, ownerId, position, link) {
    if (!link) return { status: "unlinked" };
    const invalid = { status: "unverified" };
    if (!["active", "closed"].includes(position.status)) return invalid;
    const lines = db.prepare(`SELECT l.id, l.amount_atoms AS atoms, l.asset_decimals AS decimals,
        l.direction, l.asset_code AS asset, a.asset_code AS accountAsset, a.owner_id AS ownerId,
        lower(a.account_type) AS accountType, e.entry_status AS status, e.reference_code AS reference
        FROM journal_lines l LEFT JOIN financial_accounts a ON a.id = l.account_id
        JOIN journal_entries e ON e.id = l.journal_entry_id WHERE e.id = ? LIMIT 501`).all(link.journalEntryId);
    if (lines.length < 2 || lines.length > 500 || lines.some(line => line.ownerId !== ownerId ||
        line.status !== "posted" || line.asset !== position.asset || line.accountAsset !== position.asset ||
        !["debit", "credit"].includes(line.direction) ||
        !/^[0-9]{1,100}$/.test(line.atoms) || !Number.isInteger(line.decimals) || line.decimals < 0 || line.decimals > 30)) return invalid;
    const principal = lines.find(line => line.id === link.principalLineId);
    if (!principal || principal.direction !== "debit" || principal.accountType !== "investment") return invalid;
    const precision = Math.max(position.recordedPrincipal.assetDecimals, ...lines.map(line => line.decimals));
    const normalized = (atoms, decimals) => BigInt(atoms) * 10n ** BigInt(precision - decimals);
    const sum = lines.reduce((total, line) => total + (line.direction === "debit" ? 1n : -1n) *
        normalized(line.atoms, line.decimals), 0n);
    const recorded = normalized(position.recordedPrincipal.amountAtoms, position.recordedPrincipal.assetDecimals);
    if (sum !== 0n || recorded <= 0n || normalized(principal.atoms, principal.decimals) !== recorded) return invalid;
    return { status: "principal_matched", reference: principal.reference, opportunityId: link.opportunityId };
}

module.exports = { readInvestmentLinks, reconcileInvestment };
