"use strict";

const crypto = require("crypto");
const { promisify } = require("util");

const scrypt = promisify(crypto.scrypt);

const KEY_LENGTH = 64;

const OPTIONS = {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024
};

// Generate a secure password hash
async function hashPassword(password) {

    if (typeof password !== "string") {
        throw new Error("Invalid password");
    }

    if (password.length < 12 || password.length > 128) {
        throw new Error("Password must be 12-128 characters");
    }

    const salt = crypto.randomBytes(16);

    const derivedKey = await scrypt(
        password,
        salt,
        KEY_LENGTH,
        OPTIONS
    );

    return [
        "scrypt",
        OPTIONS.N,
        OPTIONS.r,
        OPTIONS.p,
        salt.toString("hex"),
        derivedKey.toString("hex")
    ].join("$");
}

// Verify a password
async function verifyPassword(password, storedHash) {

    try {

        if (
            typeof password !== "string" ||
            typeof storedHash !== "string"
        ) {
            return false;
        }

        const parts = storedHash.split("$");

        if (parts.length !== 6 || parts[0] !== "scrypt") {
            return false;
        }

        const N = Number(parts[1]);
        const r = Number(parts[2]);
        const p = Number(parts[3]);

        if (
            N !== OPTIONS.N ||
            r !== OPTIONS.r ||
            p !== OPTIONS.p
        ) {
            return false;
        }

        const salt = Buffer.from(parts[4], "hex");
        const expected = Buffer.from(parts[5], "hex");

        if (
            salt.length !== 16 ||
            expected.length !== KEY_LENGTH
        ) {
            return false;
        }

        const actual = await scrypt(
            password,
            salt,
            KEY_LENGTH,
            OPTIONS
        );

        return crypto.timingSafeEqual(actual, expected);

    } catch {
        return false;
    }
}

module.exports = {
    hashPassword,
    verifyPassword
};
