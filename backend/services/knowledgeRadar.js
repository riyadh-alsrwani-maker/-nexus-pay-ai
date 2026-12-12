"use strict";

function createKnowledgeRadar({ enabled, read, clock = Date.now }) {
    const snapshots = new Map();
    const attempts = new Map();
    const topics = ["ai", "markets", "opportunities"];
    function status() {
        return topics.map(topic => snapshots.get(topic) ?? {
            topic, state: enabled ? "pending" : "disabled", items: []
        });
    }
    async function refresh(topic) {
        if (!enabled || !topics.includes(topic)) return;
        const now = clock();
        if (attempts.has(topic) && now - attempts.get(topic) < 60 * 60_000) return;
        attempts.set(topic, now);
        try {
            const snapshot = await read(topic);
            snapshots.set(topic, { ...snapshot, state: snapshot.items.length ? "available" : "empty" });
        } catch {
            snapshots.set(topic, { topic, items: [], ...(snapshots.get(topic) ?? {}), state: "unavailable",
                lastAttemptAt: new Date(now).toISOString() });
        }
    }
    return { enabled, status, async refreshAll() { await Promise.all(topics.map(refresh)); } };
}

module.exports = { createKnowledgeRadar };
