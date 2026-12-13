"use strict";
const crypto = require("crypto");
const { generateCode } = require("./mfa");
// Return the matching TOTP step; caller must persist it atomically and reject
// any step that was previously used by the owner.
function matchingStep(secret, code, now = Date.now()) {
    if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
    const currentStep = Math.floor(now / 30000);
    for (const offset of [-1, 0, 1]) {
        const step = currentStep + offset;
        if (step < 0) continue;
        const expected = generateCode(secret, step * 30000);
        if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return step;
    }
    return null;
}
module.exports = { matchingStep };
