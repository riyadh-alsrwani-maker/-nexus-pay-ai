"use strict";

async function readJson(response, limit = 1024 * 1024) {
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > limit) {
                void reader.cancel().catch(() => {});
                throw new Error("Response exceeds limit");
            }
            chunks.push(value);
        }
        return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
    } finally {
        reader.releaseLock();
    }
}

module.exports = { readJson };
