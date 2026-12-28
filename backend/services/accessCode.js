"use strict";

// Codes sold as digital products. Only their SHA-256 digest is stored.
const { createHash, randomBytes } = require("node:crypto");

const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // no 0/O, 1/I/L or U
const digest = value => createHash("sha256").update(value).digest("hex");

function newCode(prefix) {
    const chars = [];
    while (chars.length < 15) for (const byte of randomBytes(24)) if (byte < 240 && chars.length < 15) chars.push(ALPHABET[byte % 30]);
    return prefix + "-" + [0, 5, 10].map(i => chars.slice(i, i + 5).join("")).join("-");
}
// Spaces and the dashes a phone may put in become the plain one.
const normalizeCode = value => (typeof value === "string" && value.length <= 40 ? value.trim().toUpperCase().replace(/[\s\u2010-\u2015]+/g, "-") : "");

module.exports = { newCode, normalizeCode, digest };