"use strict";

// The brokers a customer can choose. A broker is offered only when its id is in NEXUS_BOT_PASS_BROKERS, and it belongs
// there only after the bot has been tried on a demo account at that broker: spreads, stops and symbol names differ.
// To add one: its name and the server names MT5 shows for it, here and in AllowedServers of the bot file.
const DEFAULT = "tickmill";

const exact = name => Object.freeze({ example: name, pattern: name });
// Some brokers number their servers: Exness-MT5Trial, Exness-MT5Trial7 and so on.
const numbered = name => Object.freeze({ example: name + "7", pattern: name + "[0-9]{0,2}" });

const BROKERS = Object.freeze([
    Object.freeze({ id: "tickmill", name: "Tickmill", demo: exact("Tickmill-Demo"), real: exact("Tickmill-Live") }),
    Object.freeze({ id: "exness", name: "Exness", demo: numbered("Exness-MT5Trial"), real: numbered("Exness-MT5Real") })
]);
const KINDS = Object.freeze(["real", "demo"]);

const matches = ({ pattern }, server) => new RegExp("^(?:" + pattern + ")$").test(server);

// { broker, kind } for a server name, or null. Every known broker counts, so a pass that already runs never loses its terminal.
function findServer(server) {
    if (typeof server !== "string") return null;
    for (const broker of BROKERS) for (const kind of KINDS) if (matches(broker[kind], server)) return { broker, kind };
    return null;
}

function offeredBrokers(env) {
    const ids = (env.NEXUS_BOT_PASS_BROKERS?.trim() || DEFAULT).split(",").map(id => id.trim().toLowerCase()).filter(Boolean);
    const unknown = ids.find(id => !BROKERS.some(broker => broker.id === id));
    if (unknown) throw new RangeError("NEXUS_BOT_PASS_BROKERS names an unknown broker: " + unknown);
    return BROKERS.filter(broker => ids.includes(broker.id));
}

// The owner's partner link, NEXUS_BROKER_LINK_EXNESS for Exness. Anything but an https address is ignored.
function partnerLink(env, id) {
    try {
        const url = new URL(env["NEXUS_BROKER_LINK_" + id.toUpperCase()]);
        return url.protocol === "https:" ? url.href : null;
    } catch { return null; }
}

module.exports = { BROKERS, findServer, offeredBrokers, partnerLink };
