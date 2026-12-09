"use strict";
const rateLimit = require("express-rate-limit");
// Shared by login and enrollment verification, including failed attempts. These
// limits are process-local; distributed deployment needs a shared rate store.
const ipLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false });
const ownerLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: false, legacyHeaders: false, keyGenerator: () => "single-owner-auth" });
module.exports = { ipLimit, ownerLimit };
