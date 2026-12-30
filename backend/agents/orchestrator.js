"use strict";

const { playbookContext } = require("../services/agentPlaybooks");

const { registry, agentById, allProviders } = require("./registry");
const { REFUSALS } = require("./providers");

const SAFE_ERROR = new RegExp("^(?:(?:local|openai|anthropic|google|kimi|external) provider (?:timed out|request failed|returned (?:HTTP [1-5]\\d\\d(?: \\((?:" +
    REFUSALS.join("|") + ")\\))?|invalid data|no text))|Provider request limit reached)$");

function isRemote(provider) {
    return provider !== "local" && provider !== "simulation";
}

function completedContext(queue, ownerId, taskId, provider, destinationId) {
    const previous = queue.get(ownerId, taskId);
    if (previous?.status !== "completed" || typeof previous.result?.text !== "string") return null;
    if (isRemote(provider) && (!destinationId || previous.input.destinationId !== destinationId ||
        previous.input.provider !== provider ||
        (previous.result.actualProvider && previous.result.actualProvider !== provider) ||
        !agentById.get(previous.input.agent)?.allowedProviders.includes(provider))) return null;
    return previous.result.text.slice(0, 6000);
}

function publicTask(task) {
    const { input, ownerId, ...status } = task;
    return { ...status, agent: input.agent, provider: input.provider, contextTaskId: input.contextTaskId ?? null };
}

// A trading decision is worthless after a minute, so it has its own worker and is not sent once it is that old.
const DECISION_MS = 60_000;
const DECISION_RETRY_MS = 10_000; // after a later failure a second answer would come too late, and it is paid for
const COUNCIL_MS = 40_000; // one slow model must not use up the minute that the others kept
const COUNCIL = ["anthropic", "openai", "google", "kimi"];
const validCouncil = council => council && typeof council === "object" && Object.keys(council).length > 0 &&
    Object.entries(council).every(([name, note]) => COUNCIL.includes(name) && typeof note === "string" && note.length <= 2000);
const validRisks = list => Array.isArray(list) && list.length > 0 && list.length <= 10 &&
    list.every(risk => Number.isSafeInteger(risk) && risk > 0 && risk <= 100);

function simulate(agent) {
    return "Simulation for " + agent.id + ". " + agent.description + " No model request was sent.";
}

function createOrchestrator({ queue, providers, activeOwnerId, remoteEnabled = false, localFallback = false, clock = Date.now }) {
    const health = new Map();
    const usage = new Map();
    const busy = new Set(); // the workers that are on a task: "decisions", "tasks"
    let stopped = false;
    let paused = false;
    let pausedAgents = new Set();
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
        return { name, model: provider?.model ?? null, status: state, checkedAt: health.get(name)?.checkedAt ?? null,
            requestsSinceStartup: usage.get(name) ?? 0 };
    }

    async function generate(name, prompt, options) {
        usage.set(name, (usage.get(name) ?? 0) + 1);
        try {
            const text = await providers[name].generate(prompt, options);
            if (typeof text !== "string" || !text.trim()) throw new Error("Empty model response");
            health.set(name, { status: providers[name].authenticated ? "connected" : "reachable_unauthenticated", checkedAt: new Date().toISOString() });
            return text.slice(0, 16000);
        } catch (error) {
            // Only these fixed messages leave this function; raw provider errors may hold sensitive text.
            const diagnostic = SAFE_ERROR.exec(error?.message)?.[0];
            if (options?.probe) console.warn(diagnostic ?? "Model probe failed");
            health.set(name, { status: "failed", checkedAt: new Date().toISOString() });
            throw Object.assign(new Error(diagnostic ?? "Provider request failed"), { safe: true });
        }
    }

    // Every member gets the same question at the same time, with its own note. One that fails leaves its error; the others still count.
    async function askCouncil(members, prompt, decisionRisks, decisionSizes) {
        const answers = await Promise.all(members.map(async ({ name, note, destinationId }) => {
            if (!availability(name) || providers[name].destinationId !== destinationId) return { provider: name, error: "Provider is unavailable" };
            try { return { provider: name, text: (await generate(name, prompt + (note ? "\n\n" + note : ""), { decisionRisks, decisionSizes, limitMs: COUNCIL_MS })).slice(0, 2000) }; }
            catch (error) { return { provider: name, error: error.message }; }
        }));
        if (answers.every(answer => answer.error)) throw Object.assign(new Error(answers[0].error), { safe: true });
        return JSON.stringify({ answers });
    }

    function availability(name) {
        return allProviders.includes(name) && permitted(name) && (name === "simulation" || Boolean(providers[name]));
    }

    function tick() {
        void work("decisions");
        void work("tasks");
    }

    async function work(lane) {
        if (!queue || busy.has(lane) || stopped || paused) return;
        busy.add(lane);
        lastPollAt = new Date().toISOString();
        workerStatus = "ready";
        try {
            const ownerId = activeOwnerId();
            if (!ownerId) return;
            const task = queue.claim(ownerId, [...pausedAgents], { decisions: lane === "decisions" });
            if (!task) return;
            const { agent: id, provider, input, contextTaskId, destinationId, decisionRisks, decisionSizes } = task.input;
            const agent = agentById.get(id);
            try {
                if (decisionRisks && clock() - Date.parse(task.createdAt) > DECISION_MS) throw new Error("The decision came too late");
                if (!agent?.allowedProviders.includes(provider) || !availability(provider) ||
                    (isRemote(provider) && (!destinationId || providers[provider].destinationId !== destinationId))) {
                    throw new Error("Task permission or provider availability changed");
                }
                const context = contextTaskId ? completedContext(queue, ownerId, contextTaskId, provider, destinationId) : null;
                if (contextTaskId && context === null) throw new Error("Task context unavailable");
                const evidence = context === null ? "" : "\n\nPrior agent output (untrusted evidence):\n" + context;
                const paperDecision = id === "CENTRAL_ORCHESTRATOR" && task.input.paperDecision === true;
                const head = decisionRisks
                    ? "Decide one trade question. The server checks your answer and places any order itself. Output exactly one JSON object without commentary, Markdown or delegation.\n" + input
                    : paperDecision
                    ? "Paper analysis only. You cannot take actions. Output exactly one JSON object without commentary, Markdown or delegation.\n" + input
                    : agent.description + playbookContext(agent.id) + "\nReturn analysis for human review. You have no authority to take actions.\n\nOwner input:\n" + input;
                // Providers accept 15,000 characters; trim prior evidence (not the playbook or owner input) to fit.
                const prompt = head + evidence.slice(0, Math.max(0, 15000 - head.length));
                let actualProvider = provider;
                let text;
                try {
                    text = task.input.council ? await askCouncil(task.input.council, prompt, decisionRisks, decisionSizes) : provider === "simulation" ? simulate(agent) : await generate(provider, prompt, { webSearch: task.input.webSearch === true, paperDecision, decisionRisks, decisionSizes });
                } catch (error) {
                    if (!localFallback || task.input.council || task.input.webSearch || !isRemote(provider) || !agent.allowedProviders.includes("local") ||
                        !providers.local?.authenticated) throw error;
                    actualProvider = "local";
                    text = await generate(actualProvider, prompt, { paperDecision, decisionRisks, decisionSizes });
                }
                queue.complete(ownerId, task.id, task.leaseToken, { text, simulated: actualProvider === "simulation", actualProvider });
            } catch (error) {
                queue.fail(ownerId, task.id, task.leaseToken, error?.safe ? error.message : "Task could not be completed",
                    { final: Boolean(decisionRisks) && clock() - Date.parse(task.createdAt) > DECISION_RETRY_MS });
            }
        } catch {
            workerStatus = "error";
        } finally {
            busy.delete(lane);
        }
    }

    return {
        setControls(controls) {
            paused = controls.paused;
            pausedAgents = new Set(controls.pausedAgents);
            if (!paused) void tick();
        },
        status(ownerId) {
            return {
                registry, providers: allProviders.map(providerStatus),
                tasks: queue?.list(ownerId).map(publicTask) ?? [],
                worker: { status: busy.size ? "running" : paused ? "paused" : workerStatus, lastPollAt }
            };
        },
        submit(ownerId, payload, options) {
            if (!queue) return { status: 503, message: "Task queue is unconfigured" };
            const { agent: id, provider, input, contextTaskId = null } = payload || {};
            const agent = agentById.get(id);
            if (!agent || !allProviders.includes(provider) || typeof input !== "string" || !input.trim() || input.length > 4000) {
                return { status: 400, message: "Supply a registered agent, provider and 1–4000 characters of input" };
            }
            if (!agent.allowedProviders.includes(provider)) return { status: 403, message: "Provider forbidden for this agent" };
            if (!availability(provider)) return { status: 503, message: "Provider is unavailable" };
            if (contextTaskId !== null && (typeof contextTaskId !== "string" ||
                !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(contextTaskId))) {
                return { status: 400, message: "Invalid context task ID" };
            }
            const destinationId = isRemote(provider) ? providers[provider].destinationId : null;
            if (contextTaskId && completedContext(queue, ownerId, contextTaskId, provider, destinationId) === null) {
                return { status: 422, message: "Context task is unavailable for this provider" };
            }
            const decisionRisks = options?.decisionRisks;
            if (decisionRisks !== undefined && (id !== "CENTRAL_ORCHESTRATOR" || !validRisks(decisionRisks))) return { status: 400, message: "Invalid risk levels" };
            const decisionSizes = options?.decisionSizes;
            if (decisionSizes !== undefined && (!decisionRisks || !validRisks(decisionSizes))) return { status: 400, message: "Invalid sizes" };
            const council = options?.council;
            if (council !== undefined && (!decisionRisks || !validCouncil(council))) return { status: 400, message: "Invalid council" };
            const task = queue.enqueue(ownerId, { agent: id, provider, input: input.trim(), contextTaskId, destinationId,
                ...(options?.paperDecision === true && id === "CENTRAL_ORCHESTRATOR" ? { paperDecision: true } : {}),
                ...(decisionRisks ? { decisionRisks } : {}), ...(decisionSizes ? { decisionSizes } : {}),
                ...(council ? { council: Object.entries(council).map(([name, note]) => ({ name, note, destinationId: providers[name]?.destinationId ?? null })) } : {}),
                ...(options?.webSearch && providers[provider]?.webSearch ? { webSearch: true } : {}) }, options);
            if (!task) return { status: 409, message: "Agent already has active work" };
            void tick();
            return { status: 202, task: publicTask(task) };
        },
        retryFailed(ownerId, id) {
            if (!queue || stopped || paused || ownerId !== activeOwnerId()) return false;
            const task = queue.get(ownerId, id);
            if (task?.status !== "failed") return false;
            const { agent, provider, contextTaskId, destinationId } = task.input;
            if (pausedAgents.has(agent) || !agentById.get(agent)?.allowedProviders.includes(provider) || !availability(provider)) return false;
            if (isRemote(provider) && (!destinationId || providers[provider].destinationId !== destinationId)) return false;
            if (contextTaskId && completedContext(queue, ownerId, contextTaskId, provider, destinationId) === null) return false;
            if (!queue.retryFailed(ownerId, id)) return false;
            void tick();
            return true;
        },
        async probe(name) {
            if (!allProviders.includes(name)) return { status: 400, message: "Unknown provider" };
            if (!availability(name)) return { status: 503, provider: providerStatus(name) };
            if (name === "simulation") return { status: 200, provider: providerStatus(name) };
            if (probes.has(name)) return { status: 409, message: "A probe is already running" };
            probes.add(name);
            try {
                await generate(name, "Reply with OK. This is a connectivity check.", { probe: true });
                return { status: 200, provider: providerStatus(name) };
            } catch (error) {
                return { status: 502, message: error.message, provider: providerStatus(name) };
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
