"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const format = "nexus-world-bank/v1";
const maxBytes = 64 * 1024;

function readState(filename) {
    const entry = fs.lstatSync(filename);
    if (!entry.isFile() || entry.nlink !== 1 || entry.size > maxBytes) throw new Error("Invalid market state file");
    const bytes = fs.readFileSync(filename, "utf8");
    if (Buffer.byteLength(bytes) > maxBytes) throw new Error("Market state exceeds limit");
    const value = JSON.parse(bytes);
    if (value?.format !== format || !value.countries ||
        typeof value.countries !== "object" || Array.isArray(value.countries)) throw new Error("Invalid market state");
    return value.countries;
}

function openMarketState(filename) {
    if (!filename) return { data: {}, status: "disabled", save() {} };
    const target = path.resolve(filename);
    let data = {};
    try {
        data = readState(target);
    } catch (error) {
        if (error.code !== "ENOENT") return { data, status: "unavailable", save() {} };
    }
    return {
        data,
        status: "available",
        save(countries) {
            const temporary = target + "." + randomUUID() + ".tmp";
            let ownsTemporary = false;
            try {
                try { readState(target); } catch (error) { if (error.code !== "ENOENT") throw error; }
                const descriptor = fs.openSync(temporary, "wx", 0o600);
                ownsTemporary = true;
                try {
                    fs.writeFileSync(descriptor, JSON.stringify({ format, countries }, null, 2) + "\n");
                    fs.fsyncSync(descriptor);
                } finally {
                    fs.closeSync(descriptor);
                }
                fs.renameSync(temporary, target);
                this.status = "available";
            } catch {
                this.status = "unavailable";
            } finally {
                if (ownsTemporary) {
                    try { fs.unlinkSync(temporary); } catch { /* Renamed or already absent. */ }
                }
            }
        }
    };
}

module.exports = { openMarketState };
