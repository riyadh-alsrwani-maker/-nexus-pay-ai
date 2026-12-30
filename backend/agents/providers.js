"use strict";

const { createHash } = require("node:crypto");
const { readJson } = require("../services/boundedJson");

const openaiCompatible = {
    request: (model, prompt, key, maxTokens = 2048) => ({
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        body: { model, messages: [{ role: "user", content: prompt }], max_tokens: maxTokens }
    }),
    text: result => result?.choices?.[0]?.message?.content
};

// Reasoning models count their thinking in this limit and refuse the older max_tokens. A ceiling, not a target.
const reasoningChat = extra => ({
    request: (model, prompt, key, maxTokens = 8192) => ({
        headers: { Authorization: `Bearer ${key}` },
        body: { model, messages: [{ role: "user", content: prompt }], max_completion_tokens: Math.max(maxTokens, 1024), ...extra }
    }),
    text: openaiCompatible.text
});

const ollama = {
    request: (model, prompt, key, maxTokens = 1024) => ({
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        body: { model, prompt, stream: false, options: { num_predict: maxTokens } }
    }),
    text: result => result?.done === true ? result.response : null
};

const adapters = {
    openai: reasoningChat(),
    kimi: reasoningChat({ reasoning_effort: "low" }), // Kimi always thinks, and its default effort is too slow for a trade
    anthropic: {
        // A ceiling, not a target. Claude may think before it writes, and at 2,048 the thinking alone could use it up and leave no text.
        request: (model, prompt, key, maxTokens = 8192) => ({
            headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
            body: { model, max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }
        }),
        text: result => result?.content?.filter(part => part.type === "text").map(part => part.text).join("\n")
    },
    google: {
        request: (model, prompt, key, maxTokens = 2048) => ({
            headers: { "x-goog-api-key": key },
            body: {
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { maxOutputTokens: maxTokens }
            }
        }),
        text: result => result?.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("\n")
    },
    local: openaiCompatible,
    external: openaiCompatible
};

// Claude's reply to a trading question can only have this shape. A wait answers with risk 0.
// sizes: the numbers of contracts the agent may choose from, for trades whose size it decides.
const decisionSchema = (risks, sizes) => ({
    type: "object", additionalProperties: false, required: ["action", "why", "risk", ...(sizes ? ["contracts"] : [])],
    properties: { action: { type: "string", enum: ["wait", "enter"] }, why: { type: "string" }, risk: { type: "integer", enum: [0, ...risks] },
        ...(sizes ? { contracts: { type: "integer", enum: [0, ...sizes] } } : {}) }
});
const DECISION_TIMEOUT_MS = 55_000; // the bot stops waiting after a minute

// Why a provider refused, as one of these fixed names: its own text may repeat the prompt or parts of a key.
const REFUSALS = Object.freeze(["credit too low", "invalid_request_error", "authentication_error", "billing_error", "permission_error",
    "not_found_error", "request_too_large", "rate_limit_error", "api_error", "overloaded_error"]);
const NO_CREDIT = " (" + REFUSALS[0] + ")";
async function refusalOf(response) {
    try {
        const { error } = await readJson(response, 16 * 1024);
        const reason = /credit balance is too low/i.test(error?.message) ? REFUSALS[0] : error?.type;
        return REFUSALS.includes(reason) ? " (" + reason + ")" : "";
    } catch { return ""; } // not JSON, or too long: the status alone is reported
}

function endpointFor(value, name, model) {
    try {
        const endpoint = new URL(value);
        const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
        const permittedProtocol = name === "local"
            ? loopback && ["http:", "https:"].includes(endpoint.protocol)
            : endpoint.protocol === "https:";
        if (!permittedProtocol || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
            throw new Error();
        }
        if (name === "google") {
            endpoint.pathname = endpoint.pathname.replace(/\/$/, "") + "/" +
                encodeURIComponent(model) + ":generateContent";
        }
        return endpoint.href;
    } catch {
        throw new Error(`Invalid ${name} provider endpoint`);
    }
}

function reportedUsage(name, native, result) {
    const [input, output] = native ? [result?.prompt_eval_count, result?.eval_count] : name === "anthropic"
        ? [result?.usage?.input_tokens, result?.usage?.output_tokens] : name === "google"
            ? [result?.usageMetadata?.promptTokenCount, result?.usageMetadata?.candidatesTokenCount]
            : [result?.usage?.prompt_tokens, result?.usage?.completion_tokens];
    return [input, output].every(count => Number.isSafeInteger(count) && count >= 0 && count <= 1_000_000_000)
        ? { input, output } : null;
}

function createProviders({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs, reserveRequest, releaseRequest, recordUsage, onInvalid } = {}) {
    const providers = {};
    for (const [name, defaultAdapter] of Object.entries(adapters)) {
        const prefix = `NEXUS_AI_${name.toUpperCase()}`;
        const url = env[`${prefix}_URL`];
        const model = env[`${prefix}_MODEL`];
        const key = env[`${prefix}_API_KEY`];
        if ((name === "external" && env.NEXUS_AI_EXTERNAL_AUTHORIZED !== "true") ||
            !url || !model || (!key && name !== "local")) {
            continue;
        }
        const native = name === "local" && env.NEXUS_AI_LOCAL_PROTOCOL === "ollama";
        const adapter = native ? ollama : defaultAdapter;
        let endpoint;
        try {
            endpoint = endpointFor(url, name, model);
            if (native && (new URL(endpoint).pathname !== "/api/generate" || /(?:-cloud|:cloud)$/i.test(model))) {
                throw new Error("Native Ollama requires a local model and /api/generate");
            }
        } catch (error) {
            if (!onInvalid) throw error;
            onInvalid(name);
            continue;
        }
        providers[name] = {
            name,
            model,
            authenticated: Boolean(key),
            destinationId: createHash("sha256").update(JSON.stringify([endpoint, model, key ?? null])).digest("hex"),
            webSearch: name === "anthropic",
            async generate(prompt, { probe = false, webSearch = false, paperDecision = false, decisionRisks, decisionSizes, limitMs } = {}) {
                if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 15000) {
                    throw new Error("Provider requires a nonempty prompt of up to 15000 characters");
                }
                if (webSearch && name !== "anthropic") throw new Error("Provider has no web search");
                const day = new Date().toISOString().slice(0, 10);
                if (reserveRequest && !reserveRequest(name, day)) throw new Error("Provider request limit reached");
                const request = adapter.request(model, prompt, key, probe ? 12 : webSearch ? 8192 : undefined);
                if ((paperDecision || decisionRisks) && !webSearch && !probe) {
                    if (name === "anthropic") {
                        request.body.output_config = { format: { type: "json_schema", schema: decisionRisks ? decisionSchema(decisionRisks, decisionSizes) : {
                            type: "object", additionalProperties: false, required: ["action", "why"],
                            properties: {
                                action: { type: "string", enum: ["wait", "buy"] },
                                why: { type: "string" }, against: { type: "string" },
                                symbol: { type: "string" }, entry: { type: "number" },
                                stop: { type: "number" }, target: { type: "number" }
                            }
                        } } };
                    } else if (decisionRisks && (name === "openai" || name === "kimi")) {
                        request.body.response_format = { type: "json_schema", json_schema: { name: "decision", strict: true, schema: decisionSchema(decisionRisks, decisionSizes) } };
                    } else if (native) request.body.format = "json";
                    else if (name === "local" || name === "openai" || name === "kimi") request.body.response_format = { type: "json_object" };
                    else if (name === "google") request.body.generationConfig.responseMimeType = "application/json";
                }
                if (webSearch) request.body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 5,
                    user_location: { type: "approximate", country: "SA", timezone: "Asia/Riyadh" } }];
                const signal = AbortSignal.timeout(timeoutMs ?? limitMs ?? (name === "local" ? 45_000 : decisionRisks ? DECISION_TIMEOUT_MS : webSearch ? 180_000 : 150_000));
                async function send() {
                    let response;
                    try {
                        response = await fetchImpl(endpoint, {
                            method: "POST",
                            headers: { "Content-Type": "application/json", ...request.headers },
                            body: JSON.stringify(request.body),
                            redirect: "error",
                            signal
                        });
                    } catch {
                        throw new Error(signal.aborted ? `${name} provider timed out` : `${name} provider request failed`);
                    }
                    if (!response.ok) {
                        const reason = await refusalOf(response);
                        // Nothing was answered or billed: neither a refused check nor an empty credit may use up the day's requests.
                        if (probe || reason === NO_CREDIT) releaseRequest?.(name, day);
                        throw new Error(`${name} provider returned HTTP ${response.status}${reason}`);
                    }
                    try {
                        const result = await readJson(response, webSearch ? 4 * 1024 * 1024 : undefined);
                        const usage = reportedUsage(name, native, result);
                        if (usage) recordUsage?.(name, day, usage);
                        return result;
                    } catch {
                        throw new Error(signal.aborted ? `${name} provider timed out` : `${name} provider returned invalid data`);
                    }
                }
                let result = await send(), output;
                // Cited search answers arrive split into many text blocks; joining without separators keeps JSON intact.
                const searchText = part => (Array.isArray(part?.content) ? part.content : []).filter(block => block.type === "text").map(block => block.text).join("");
                if (webSearch) {
                    output = searchText(result);
                    // A long search turn may pause: the paused content goes back unchanged and the model carries on. Each step is a counted request.
                    for (let step = 0; step < 2 && result?.stop_reason === "pause_turn"; step++) {
                        if (reserveRequest && !reserveRequest(name, day)) throw new Error("Provider request limit reached");
                        request.body.messages = [...request.body.messages, { role: "assistant", content: result.content }];
                        result = await send();
                        output += searchText(result);
                    }
                } else {
                    try { output = adapter.text(result); } catch { throw new Error(`${name} provider returned invalid data`); }
                }
                if (typeof output !== "string" || !output.trim()) {
                    throw new Error(`${name} provider returned no text`);
                }
                return output;
            }
        };
    }

    return providers;
}

module.exports = { createProviders, REFUSALS };
