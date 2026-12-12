"use strict";

const ledgerQuery = `
    SELECT l.id, l.asset_code AS asset, l.amount_atoms AS amountAtoms,
           l.asset_decimals AS assetDecimals, l.direction, e.id AS entryId,
           e.entry_status AS status, e.created_at AS createdAt,
           a.id AS accountId, a.account_name AS accountName,
           lower(a.account_type) AS accountType, a.asset_code AS accountAsset
    FROM financial_accounts a
    JOIN journal_lines l ON l.account_id = a.id
    JOIN journal_entries e ON e.id = l.journal_entry_id
    WHERE a.owner_id = ?
    ORDER BY e.created_at DESC, l.id DESC
`;

function amountUnits(value, decimals) {
    const sign = value < 0n ? "-" : "";
    const digits = (value < 0n ? -value : value).toString().padStart(decimals + 1, "0");
    return decimals === 0 ? sign + digits : sign + digits.slice(0, -decimals) + "." + digits.slice(-decimals);
}

function serialize(value, assetDecimals) {
    return { amount: amountUnits(value, assetDecimals), amountAtoms: value.toString(), assetDecimals };
}

function fetchOwnerInvestments(db, ownerId) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'investment_positions'").get()) return [];
    const positions = db.prepare(`SELECT id, investment_name AS name, asset_code AS asset,
        investment_status AS status, invested_atoms AS principal, current_value_atoms AS valuation,
        asset_decimals AS decimals FROM investment_positions WHERE owner_id = ? ORDER BY id DESC LIMIT 100`).all(ownerId);
    const valid = value => typeof value === "string" && /^\d{1,100}$/.test(value);
    return positions.flatMap(({ principal, valuation, decimals, ...position }) => {
        if (!valid(principal) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) return [];
        const invested = serialize(BigInt(principal), decimals);
        const recordedValuation = valid(valuation) ? serialize(BigInt(valuation), decimals) : null;
        return [{ ...position, recordedPrincipal: invested, recordedValuation, postedTransactionLinked: false }];
    });
}

function addAmount(totals, asset, key, signedAtoms, decimals) {
    const total = totals.get(asset) || { asset, decimals, revenue: 0n, expense: 0n, assets: 0n };
    if (decimals > total.decimals) {
        const scale = 10n ** BigInt(decimals - total.decimals);
        total.revenue *= scale;
        total.expense *= scale;
        total.assets *= scale;
        total.decimals = decimals;
    }
    total[key] += signedAtoms * 10n ** BigInt(total.decimals - decimals);
    totals.set(asset, total);
}

function fetchOwnerFinances(db, ownerId) {
    const totals = new Map();
    const daily = new Map();
    const movements = new Map();
    const cutoff = new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10);
    const recent = { incoming: [], outgoing: [], settlements: [] };
    const counts = { incoming: 0, outgoing: 0, settlements: 0, excluded: 0 };
    for (const row of db.prepare(ledgerQuery).iterate(ownerId)) {
        const { id, asset, amountAtoms, assetDecimals, direction, entryId, status, createdAt,
            accountId, accountName, accountType, accountAsset } = row;
        if (asset !== accountAsset || !["debit", "credit"].includes(direction) || !/^\d{1,78}$/.test(amountAtoms) ||
            !Number.isInteger(assetDecimals) || assetDecimals < 0 || assetDecimals > 30) {
            counts.excluded++;
            continue;
        }
        const atoms = BigInt(amountAtoms);
        const record = { id, entryId, accountId, accountName, asset, ...serialize(atoms, assetDecimals),
            direction, status, createdAt };
        const debit = direction === "debit";
        if (accountType === "settlement") {
            counts.settlements++;
            if (recent.settlements.length < 100) recent.settlements.push(record);
        }
        if (status !== "posted") continue;
        const day = createdAt?.slice(0, 10);
        const recordDaily = (key, value) => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || day < cutoff) return;
            if (!daily.has(day)) daily.set(day, new Map());
            addAmount(daily.get(day), asset, key, value, assetDecimals);
        };
        if (accountType === "revenue") {
            addAmount(totals, asset, "revenue", debit ? -atoms : atoms, assetDecimals);
            recordDaily("revenue", debit ? -atoms : atoms);
        } else if (accountType === "expense") {
            addAmount(totals, asset, "expense", debit ? atoms : -atoms, assetDecimals);
        } else if (accountType === "asset" || accountType === "wallet") {
            addAmount(totals, asset, "assets", debit ? atoms : -atoms, assetDecimals);
            recordDaily("assets", debit ? atoms : -atoms);
            const key = JSON.stringify([entryId, asset]);
            let movement = movements.get(key);
            if (!movement) {
                movement = { record, lines: 0, amounts: new Map() };
                movements.set(key, movement);
            }
            movement.lines++;
            addAmount(movement.amounts, asset, "assets", debit ? atoms : -atoms, assetDecimals);
        }
    }

    for (const { record, lines, amounts } of movements.values()) {
        const { assets: net, decimals } = amounts.get(record.asset);
        if (!net) continue;
        const incoming = net > 0n;
        const flow = incoming ? "incoming" : "outgoing";
        counts[flow]++;
        if (recent[flow].length < 100) recent[flow].push({
            ...record,
            ...(lines === 1 ? {} : { accountId: null, accountName: null }),
            ...serialize(incoming ? net : -net, decimals),
            direction: incoming ? "debit" : "credit"
        });
    }
    const byAsset = Array.from(totals.values()).sort((a, b) => a.asset.localeCompare(b.asset))
        .map(({ asset, decimals, revenue, expense, assets }) => ({
            asset,
            verifiedRevenue: serialize(revenue, decimals),
            operatingExpenses: serialize(expense, decimals),
            netProfit: serialize(revenue - expense, decimals),
            bookAssetBalance: serialize(assets, decimals)
        }));

    const history = [...daily].sort(([a], [b]) => a.localeCompare(b)).flatMap(([day, assets]) =>
        [...assets.values()].map(({ asset, decimals, revenue, assets: movement }) => ({
            day, asset, revenue: serialize(revenue, decimals), assetMovement: serialize(movement, decimals)
        })));
    return { ...recent, counts, byAsset, history };
}

module.exports = { fetchOwnerFinances, fetchOwnerInvestments };
