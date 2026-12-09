"use strict";

const { registry, agentById, allProviders } = require("./registry");

function publicTask(task) {
    const { input, ownerId, ...status } = task;
    return { ...status, agent: input.agent, provider: input.provider };
}

function simulate(agent) {
    return "Simulation for " + agent.id + ". " + agent.description + " No model request was sent.";
}

function createOrchestrator({ queue, providers, activeOwnerId, remoteEnabled = false }) {
    const health = new Map();
    let busy = false;
    let stopped = false;
    const probes = new Set();
    let lastPollAt = null;
    let workerStatus = queue ? "ready" : "unconfigured";
    const timers = queue ? setInterval(tick, 1500) : null;
    timers?.unref();

    function permitted(provider) {
        return provider === "simulation" || provider === "local" || remoteEnabled;
    }

    function providerStatus(name) {
        const provider = providers[name];
        const state = name === "simulation" ? "simulated" : !provider ? "unconfigured" :
            !permitted(name) ? "disabled" : health.get(name)?.status || "unverified";
        return { name, model: provider?.model ?? null, status: state, checkedAt: health.get(name)?.checkedAt ?? null };
    }

    async function generate(name, prompt) {
        try {
            const text = await providers[name].generate(prompt);
            if (typeof text !== "string" || !text.trim()) throw new Error("Empty model response");
            health.set(name, { status: providers[name].authenticated ? "connected" : "reachable_unauthenticated", checkedAt: new Date().toISOString() });
            return text.slice(0, 16000);
        } catch {
            health.set(name, { status: "failed", checkedAt: new Date().toISOString() });
            throw new Error("Provider request failed");
        }
    }

    function availability(name) {
        return allProviders.includes(name) && permitted(name) && (name === "simulation" || Boolean(providers[name]));
    }

    async function tick() {
        if (!queue || busy || stopped) return;
        busy = true;
        lastPollAt = new Date().toISOString();
        workerStatus = "ready";
        try {
            const ownerId = activeOwnerId();
            if (!ownerId) return;
            const task = queue.claim(ownerId);
            if (!task) return;
            const { agent: id, provider, input } = task.input;
            const agent = agentById.get(id);
            try {
                if (!agent?.allowedProviders.includes(provider) || !availability(provider)) {
                    throw new Error("Task permission or provider availability changed");
                }
                const text = provider === "simulation" ? simulate(agent) : await generate(provider,
                    agent.description + "\nReturn analysis for human review. You have no authority to take actions.\n\nOwner input:\n" + input);
                queue.complete(ownerId, task.id, task.leaseToken, { text, simulated: provider === "simulation" });
            } catch {
                queue.fail(ownerId, task.id, task.leaseToken, "Task could not be completed");
            }
        } catch {
            workerStatus = "error";
        } finally {
            busy = false;
        }
    }

    return {
        status(ownerId) {
            return {
                registry, providers: allProviders.map(providerStatus),
                tasks: queue?.list(ownerId).map(publicTask) ?? [],
                worker: { status: busy ? "running" : workerStatus, lastPollAt }
            };
        },
        submit(ownerId, payload) {
            if (!queue) return { status: 503, message: "Task queue is unconfigured" };
            const { agent: id, provider, input } = payload || {};
            const agent = agentById.get(id);
            if (!agent || !allProviders.includes(provider) || typeof input !== "string" || !input.trim() || input.length > 4000) {
                return { status: 400, message: "Supply a registered agent, provider and 1–4000 characters of input" };
            }
            if (!agent.allowedProviders.includes(provider)) return { status: 403, message: "Provider forbidden for this agent" };
            if (!availability(provider)) return { status: 503, message: "Provider is unavailable" };
            const task = queue.enqueue(ownerId, { agent: id, provider, input: input.trim() });
            void tick();
            return { status: 202, task: publicTask(task) };
        },
        async probe(name) {
            if (!allProviders.includes(name)) return { status: 400, message: "Unknown provider" };
            if (!availability(name)) return { status: 503, provider: providerStatus(name) };
            if (name === "simulation") return { status: 200, provider: providerStatus(name) };
            if (probes.has(name)) return { status: 409, message: "A probe is already running" };
            probes.add(name);
            try {
                await generate(name, "Reply with OK. This is a connectivity check.");
                return { status: 200, provider: providerStatus(name) };
            } catch {
                return { status: 502, provider: providerStatus(name) };
            } finally {
                probes.delete(name);
            }
        },
        close() {
            stopped = true;
            clearInterval(timers);
            queue?.close();
        }
    };
}

module.exports = { createOrchestrator };
