"use strict";

const bankActions = new Set(["deposit", "transfer", "receive"]);

function normalizeSaudiIban(value) {
    if (typeof value !== "string" || value.length > 40) return null;
    const iban = value.toUpperCase().replace(/\s/g, "");
    if (!/^SA\d{4}[A-Z0-9]{18}$/.test(iban)) return null;
    const numeric = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
    return BigInt(numeric) % 97n === 1n ? iban : null;
}

function ownerBankAccount(env = process.env) {
    const iban = normalizeSaudiIban(env.NEXUS_OWNER_BANK_IBAN);
    return iban ? { iban, currency: "SAR", verification: "format_valid", mode: "review_only" } : null;
}

module.exports = { bankActions, normalizeSaudiIban, ownerBankAccount };
