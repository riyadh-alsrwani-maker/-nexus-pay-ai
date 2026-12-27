"use strict";

// One memory for every AI trading agent: the paper room, the arena and the MT5 demo desk. Before an agent
// decides, it is shown what the others hold, how they are doing and what they decided last. It only informs:
// each agent keeps its own rules, limits and account, and nothing here can place an order.
const MAX_INPUT = 4000; // the task queue refuses longer questions

function createTradingMind() {
    const sources = new Map();

    function read(reader) {
        const known = {};
        for (const [name, source] of sources) {
            if (name === reader) continue;
            try {
                const value = source();
                if (value) known[name] = value;
            } catch (error) { console.error("Trading memory, " + name + ":", error.message); }
        }
        return known;
    }
    // The same runtime, with the memory placed before each question. A question that leaves no room is sent as it was.
    function share(runtime, reader) {
        return { ...runtime, submit(ownerId, input) {
            const known = read(reader);
            const full = "Shared memory of the other trading agents, as information only: " + JSON.stringify(known) + "\n" + input;
            return runtime.submit(ownerId, Object.keys(known).length && full.length <= MAX_INPUT ? full : input);
        } };
    }
    return { add: (name, source) => { sources.set(name, source); }, read, share };
}

// The arena's thinking player: what it holds and its last remark.
function arenaMemory(db, player) {
    const open = db.prepare("SELECT symbol FROM arena_trades WHERE player=? AND closed IS NULL ORDER BY id").all(player).map(row => row.symbol);
    const note = db.prepare("SELECT note FROM arena_state").get()?.note ?? null;
    return open.length || note ? { open, ...(note ? { note } : {}) } : null;
}

module.exports = { createTradingMind, arenaMemory };
