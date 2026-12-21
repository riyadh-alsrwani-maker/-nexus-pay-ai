"use strict";

// Fetches a public web page for analysis. Blocks private, loopback and link-local addresses (SSRF),
// pins the checked address for the connection (no DNS rebinding), follows at most 3 redirects with the
// same checks, and caps time and size.

const dns = require("node:dns");
const net = require("node:net");
const https = require("node:https");
const http = require("node:http");

class FetchError extends Error {}

const blocked4 = [
    ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
    ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
    ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]
];
const toInt = ip => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);

function isPublicAddress(address) {
    if (net.isIPv4(address)) {
        const value = toInt(address);
        return !blocked4.some(([base, bits]) => Math.floor(value / 2 ** (32 - bits)) === Math.floor(toInt(base) / 2 ** (32 - bits)));
    }
    if (net.isIPv6(address)) {
        const a = address.toLowerCase();
        const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (mapped) return isPublicAddress(mapped[1]);
        if (a === "::" || a === "::1") return false;
        return !/^(fc|fd|fe8|fe9|fea|feb|ff|64:ff9b:|2001:db8|100::)/.test(a);
    }
    return false;
}

function checkedUrl(raw) {
    let url;
    try { url = new URL(String(raw).trim()); } catch { throw new FetchError("Invalid URL"); }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new FetchError("Only http and https links are allowed");
    if (url.username || url.password) throw new FetchError("Links with credentials are not allowed");
    if (url.port && !["80", "443"].includes(url.port)) throw new FetchError("Only standard web ports are allowed");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) {
        throw new FetchError("Use a public store domain name");
    }
    return url;
}

function guardedLookup(hostname, options, callback) {
    dns.lookup(hostname, { all: true }, (error, addresses) => {
        if (error) return callback(error);
        const safe = addresses.filter(entry => isPublicAddress(entry.address));
        if (!safe.length || safe.length !== addresses.length) return callback(new FetchError("Store address is not public"));
        if (options && options.all) return callback(null, safe);
        return callback(null, safe[0].address, safe[0].family);
    });
}

function requestOnce(url, { timeoutMs, maxBytes }) {
    return new Promise((resolve, reject) => {
        const client = url.protocol === "https:" ? https : http;
        const req = client.request(url, { method: "GET", lookup: guardedLookup, timeout: timeoutMs, headers: {
            "User-Agent": "Mozilla/5.0 (compatible; NexusStoreStudio/1.0; +https://nexus-pay-ai-production.up.railway.app)",
            "Accept": "text/html,application/json;q=0.9,*/*;q=0.5", "Accept-Language": "ar,en;q=0.8", "Accept-Encoding": "identity"
        } }, res => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                return resolve({ redirect: new URL(res.headers.location, url) });
            }
            const chunks = [];
            let size = 0;
            res.on("data", chunk => {
                size += chunk.length;
                if (size > maxBytes) { req.destroy(); return reject(new FetchError("Page is too large")); }
                chunks.push(chunk);
            });
            res.on("end", () => resolve({ status: res.statusCode, contentType: String(res.headers["content-type"] ?? ""),
                body: Buffer.concat(chunks).toString("utf8"), url }));
            res.on("error", () => reject(new FetchError("Store connection failed")));
        });
        req.on("timeout", () => req.destroy(new FetchError("Store took too long to respond")));
        req.on("error", error => reject(error instanceof FetchError ? error : new FetchError("Store could not be reached")));
        req.end();
    });
}

async function safeFetch(raw, { timeoutMs = 10_000, maxBytes = 3_000_000, maxRedirects = 3 } = {}) {
    let url = checkedUrl(raw);
    for (let hop = 0; hop <= maxRedirects; hop++) {
        const result = await requestOnce(url, { timeoutMs, maxBytes });
        if (!result.redirect) {
            if (result.status >= 400) throw new FetchError("Store returned HTTP " + result.status);
            return result;
        }
        url = checkedUrl(result.redirect.href);
    }
    throw new FetchError("Too many redirects");
}

module.exports = { safeFetch, checkedUrl, isPublicAddress, FetchError };
