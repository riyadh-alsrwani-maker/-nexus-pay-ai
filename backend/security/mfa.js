"use strict";

const crypto = require("crypto");

const ISSUER = "NEXUS PAY AI";
const STEP_SECONDS = 30;
const CODE_LENGTH = 6;

// Generate Base32 secret
function base32Encode(buffer) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0;
    let value = 0;
    let output = "";

    for (const byte of buffer) {
        value = (value << 8) | byte;
        bits += 8;

        while (bits >= 5) {
            output += alphabet[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }

    if (bits > 0) {
        output += alphabet[(value << (5 - bits)) & 31];
    }

    return output;
}

// Decode Base32 secret
function base32Decode(input) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const clean = input.replace(/=+$/g, "").toUpperCase();

    let bits = 0;
    let value = 0;
    const output = [];

    for (const char of clean) {
        const index = alphabet.indexOf(char);

        if (index === -1) {
            throw new Error("Invalid MFA secret");
        }

        value = (value << 5) | index;
        bits += 5;

        if (bits >= 8) {
            output.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }

    return Buffer.from(output);
}

// Encryption key from environment
function getEncryptionKey() {
    const key = process.env.MFA_ENCRYPTION_KEY;

    if (
        typeof key !== "string" ||
        !/^[a-f0-9]{64}$/i.test(key)
    ) {
        throw new Error("MFA encryption key is not configured");
    }

    return Buffer.from(key, "hex");
}

// Encrypt MFA secret
function encryptSecret(secret, key = getEncryptionKey()) {
    const iv = crypto.randomBytes(12);

    const cipher = crypto.createCipheriv(
        "aes-256-gcm",
        key,
        iv
    );

    const encrypted = Buffer.concat([
        cipher.update(secret, "utf8"),
        cipher.final()
    ]);

    const tag = cipher.getAuthTag();

    return [
        iv.toString("hex"),
        tag.toString("hex"),
        encrypted.toString("hex")
    ].join(":");
}

// Decrypt MFA secret
function decryptSecret(data, key = getEncryptionKey()) {
    const parts = data.split(":");

    if (parts.length !== 3) {
        throw new Error("Invalid encrypted MFA secret");
    }

    const [ivHex, tagHex, encryptedHex] = parts;

    if (
        !/^[a-f0-9]{24}$/i.test(ivHex) ||
        !/^[a-f0-9]{32}$/i.test(tagHex) ||
        !/^(?:[a-f0-9]{2})+$/i.test(encryptedHex)
    ) {
        throw new Error("Invalid encrypted MFA data");
    }

    const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(ivHex, "hex")
    );

    decipher.setAuthTag(Buffer.from(tagHex, "hex"));

    return Buffer.concat([
        decipher.update(Buffer.from(encryptedHex, "hex")),
        decipher.final()
    ]).toString("utf8");
}

// Generate TOTP code
function generateCode(secret, timestamp = Date.now()) {
    const key = base32Decode(secret);

    const counter = Math.floor(
        timestamp / 1000 / STEP_SECONDS
    );

    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));

    const hmac = crypto
        .createHmac("sha1", key)
        .update(message)
        .digest();

    const offset = hmac[hmac.length - 1] & 0x0f;

    const binary =
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);

    return String(binary % 1000000).padStart(
        CODE_LENGTH,
        "0"
    );
}

// Verify TOTP code
function verifyCode(secret, code) {
    if (
        typeof code !== "string" ||
        !/^\d{6}$/.test(code)
    ) {
        return false;
    }

    const now = Date.now();

    for (let offset = -1; offset <= 1; offset++) {
        const expected = generateCode(
            secret,
            now + offset * STEP_SECONDS * 1000
        );

        const a = Buffer.from(expected);
        const b = Buffer.from(code);

        if (crypto.timingSafeEqual(a, b)) {
            return true;
        }
    }

    return false;
}

// Generate new MFA setup
function createMfaSetup(email, key) {
    if (
        typeof email !== "string" ||
        email.length > 254
    ) {
        throw new Error("Invalid owner email");
    }

    const secret = base32Encode(
        crypto.randomBytes(20)
    );

    const account = encodeURIComponent(email);

    const uri =
        `otpauth://totp/${encodeURIComponent(ISSUER)}:${account}` +
        `?secret=${secret}` +
        `&issuer=${encodeURIComponent(ISSUER)}` +
        `&algorithm=SHA1&digits=6&period=30`;

    return {
        secret,
        encryptedSecret: encryptSecret(secret, key),
        otpauthUrl: uri
    };
}

module.exports = {
    createMfaSetup,
    encryptSecret,
    decryptSecret,
    generateCode,
    verifyCode
};
