"use strict";

// Follows the room's decisions on a DEMO account. The exchange module supplies buy, sell and sellable, and is the only place
// that knows an address or a key; each one fixes its demo address in code, so nothing here can reach a live account.
const { createHash } = require("node:crypto");
const { readiness } = require("./readiness");

const orderId = (key, side) => side + createHash("sha256").update(key).digest("hex").slice(0, 30);

function createDemoFollower(db, { name, config, clock = Date.now, buy, sell, sellable }) {
    const T = name + "_demo_trades", S = name + "_demo_state"; // `name` comes from code, never from a request
    db.exec(`CREATE TABLE IF NOT EXISTS ${T} (key TEXT PRIMARY KEY, symbol TEXT NOT NULL, status TEXT NOT NULL, spend REAL NOT NULL, size REAL,
            bought REAL, sold REAL, note TEXT, opened_at TEXT NOT NULL, closed_at TEXT);
        CREATE TABLE IF NOT EXISTS ${S} (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL);
        INSERT OR IGNORE INTO ${S} VALUES (1, 0);`);
    const iso = () => new Date(clock()).toISOString();
    const paused = () => Boolean(db.prepare(`SELECT paused FROM ${S}`).get().paused);
    let lastError = null, lastRun = null;

    // Runs once an hour with everything the room holds. New ideas are bought; ideas the room has left are sold.
    async function follow(decision) {
        if (!config || !decision) return;
        lastRun = iso(); lastError = null;
        const held = new Set(decision.open.map(p => p.key));
        for (const row of db.prepare(`SELECT * FROM ${T} WHERE status IN ('buying','open')`).all()) try {
            if (row.status === "buying") {
                const filled = await buy(row.key, row.symbol, row.spend.toFixed(2), true); // look it up; never send it an hour late
                if (filled.missing) { db.prepare(`UPDATE ${T} SET status='refused',note='never arrived' WHERE key=?`).run(row.key); continue; }
                if (!filled.done) continue;
                db.prepare(`UPDATE ${T} SET status='open',size=?,bought=? WHERE key=?`).run(filled.size, filled.price, row.key); row.size = filled.size;
            }
            if (held.has(row.key)) continue; // leaving is allowed even while paused
            const size = await sellable(row.symbol, row.size);
            const sold = size ? await sell(row.key, row.symbol, size) : { done: true, price: null };
            if (sold.done) db.prepare(`UPDATE ${T} SET status='closed',sold=?,closed_at=?,note=? WHERE key=?`).run(sold.price, iso(), size ? null : "no balance to sell", row.key);
        } catch (error) { lastError = error.message; }
        if (paused()) return;
        for (const idea of decision.open.filter(p => p.isNew && clock() - Date.parse(p.time) < 20 * 60_000)) try { // later than that is a different trade
            const spend = Math.floor(config.budget * Math.min(0.25, idea.share) * 100) / 100;
            if (spend < 10 || !db.prepare(`INSERT OR IGNORE INTO ${T}(key,symbol,status,spend,opened_at) VALUES (?,?,'buying',?,?)`).run(idea.key, idea.symbol, spend, iso()).changes) continue;
            const filled = await buy(idea.key, idea.symbol, spend.toFixed(2));
            if (filled.done) db.prepare(`UPDATE ${T} SET status='open',size=?,bought=? WHERE key=?`).run(filled.size, filled.price, idea.key);
        } catch (error) {
            lastError = error.message;
            if (error.refused) db.prepare(`UPDATE ${T} SET status='refused',note=? WHERE key=?`).run(error.message, idea.key);
        }
    }
    return {
        follow,
        exam: audits => (config ? readiness({ budget: config.budget, audits, clock,
            trades: db.prepare(`SELECT status,spend,bought,sold,opened_at AS openedAt,closed_at AS closedAt FROM ${T}`).all() }) : null),
        setPaused: value => { db.prepare(`UPDATE ${S} SET paused=?`).run(Number(value)); return paused(); },
        view: () => ({ configured: Boolean(config), mode: "demo", budget: config?.budget ?? null, paused: paused(), lastRun, lastError,
            trades: db.prepare(`SELECT symbol,status,spend,bought,sold,opened_at AS openedAt,closed_at AS closedAt FROM ${T} ORDER BY opened_at DESC LIMIT 20`).all() })
    };
}

module.exports = { createDemoFollower, orderId };
