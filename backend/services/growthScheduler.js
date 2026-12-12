"use strict";

const riyadhDate = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit"
});

function dayInRiyadh(now) {
    const fields = Object.fromEntries(riyadhDate.formatToParts(now).map(({ type, value }) => [type, value]));
    return [fields.year, fields.month, fields.day].join("-");
}

function createGrowthScheduler({
    listEnabledOwners, claim, enqueue, snapshot, audit = () => {}, clock = Date.now, intervalMs = 60_000
}) {
    let pending;
    let closed = false;

    async function record(event) {
        try {
            await audit(event);
        } catch {
            // A failed audit observer must not repeat a claimed run.
        }
    }

    async function run() {
        const day = dayInRiyadh(clock());
        const owners = [...new Set(await listEnabledOwners())];
        if (closed || !owners.length) return;
        // The caller supplies an allowlisted projection of the existing public snapshot.
        const market = await snapshot();
        for (const ownerId of owners) {
            if (closed || dayInRiyadh(clock()) !== day) return;
            try {
                if (await claim(ownerId, day, market) !== true) continue;
                // Consume the claim before dispatch to prevent duplicate execution across processes.
                // If dispatch fails, leave the claim intact and record the missed run.
                const accepted = await enqueue(ownerId, { day, market });
                if (accepted === false) throw new Error("Dispatch declined");
                await record({ ownerId, day, status: "enqueued" });
            } catch {
                await record({ ownerId, day, status: "failed" });
            }
        }
    }

    function tick() {
        if (closed) return Promise.resolve();
        if (!pending) {
            pending = Promise.resolve().then(run).catch(() => record({ status: "failed" }))
                .finally(() => { pending = undefined; });
        }
        return pending;
    }

    const timer = setInterval(tick, intervalMs);
    timer.unref();
    return {
        tick,
        close() {
            closed = true;
            clearInterval(timer);
        }
    };
}

module.exports = { createGrowthScheduler };
