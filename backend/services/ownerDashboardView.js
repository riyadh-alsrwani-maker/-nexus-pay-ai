"use strict";

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

function table(label, headers, rows) {
    const headings = headers.map(heading => `<th scope="col">${escapeHtml(heading)}</th>`).join("");
    const body = rows.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
    return `<section><h2>${escapeHtml(label)}</h2>${rows.length
        ? `<div class="scroll"><table><thead><tr>${headings}</tr></thead><tbody>${body}</tbody></table></div>`
        : "<p>No records.</p>"}</section>`;
}

function renderOwnerDashboard({ owner, wallets, finances, approvals }) {
    const ledger = ["Account", "Asset", "Amount", "Status", "Date"];
    const ledgerRows = rows => rows.map(row => [row.accountName, row.asset, row.amount, row.status, row.createdAt]);
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Owner financial dashboard | NEXUS PAY AI</title>
<link rel="stylesheet" href="/owner/dashboard.css"></head><body><main>
<header><p>NEXUS PAY AI</p><h1>Owner financial dashboard</h1>
<p>${escapeHtml(owner.username || owner.email)} &middot; ${escapeHtml(owner.role)} &middot; ${escapeHtml(owner.accountStatus)}</p></header>
${table("Registered wallets", ["Asset", "Network", "Address", "Registration", "Ownership", "Balance", "Observed at"],
        wallets.map(wallet => [wallet.asset, wallet.network, wallet.address, wallet.registrationStatus,
            wallet.ownershipStatus, wallet.balance.amount ?? wallet.balance.status, wallet.balance.observedAt]))}
${table("Financial report by asset", ["Asset", "Verified revenue", "Operating expenses", "Net profit", "Book asset balance"],
        finances.byAsset.map(report => [report.asset, report.verifiedRevenue.amount, report.operatingExpenses.amount,
            report.netProfit.amount, report.bookAssetBalance.amount]))}
<p>The report uses posted ledger lines. Wallet balances show their own observation status.
${finances.counts.excluded ? `Excluded ledger lines with invalid amounts or asset mismatches: ${finances.counts.excluded}.` : ""}</p>
${table(`Incoming transactions (${finances.counts.incoming})`, ledger, ledgerRows(finances.incoming))}
${table(`Outgoing transactions (${finances.counts.outgoing})`, ledger, ledgerRows(finances.outgoing))}
${table(`Settlement records (${finances.counts.settlements})`, ledger, ledgerRows(finances.settlements))}
${table("Financial approvals", ["ID", "Operation", "Asset", "Status", "Requested at"],
        approvals.map(approval => [approval.id, approval.operationType, approval.asset, approval.status, approval.createdAt]))}
</main></body></html>`;
}

module.exports = { renderOwnerDashboard };
