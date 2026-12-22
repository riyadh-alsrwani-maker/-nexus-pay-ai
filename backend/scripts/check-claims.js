#!/usr/bin/env node
"use strict";

// The honest auditor's reading of a marketing text. Usage: node backend/scripts/check-claims.js post.txt   (or pipe the text in)
const fs = require("node:fs");
const { checkClaims } = require("../services/claimCheck");

const result = checkClaims(fs.readFileSync(process.argv[2] ?? 0, "utf8"));
console.log(JSON.stringify(result, null, 2));
if (result.verdict === "BLOCK") process.exitCode = 1;
