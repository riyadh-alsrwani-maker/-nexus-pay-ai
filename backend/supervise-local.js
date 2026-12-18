"use strict";

const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });

const executable = process.env.NEXUS_MODEL_EXECUTABLE;
const weights = process.env.NEXUS_MODEL_WEIGHTS;
const secret = process.env.NEXUS_AI_LOCAL_API_KEY;
const model = process.env.NEXUS_AI_LOCAL_MODEL;
const endpoint = new URL(process.env.NEXUS_AI_LOCAL_URL ?? "http://127.0.0.1:8080/v1/chat/completions");
if (![executable, weights].every(file => file && path.isAbsolute(file) && existsSync(file)) ||
    !secret || !model || endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" ||
    endpoint.pathname !== "/v1/chat/completions" || !endpoint.port || endpoint.username || endpoint.password ||
    endpoint.search || endpoint.hash || !process.env.DATABASE_PATH ||
    !existsSync(path.resolve(__dirname, process.env.DATABASE_PATH))) {
    throw new Error("Set valid local model paths, authenticated loopback endpoint, and existing owner database");
}

const modelEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LLAMA_API_KEY: secret };
const units = [
    { name: "model", file: executable, args: ["-m", weights, "--host", endpoint.hostname,
        "--port", endpoint.port, "--alias", model, "--offline", "-c", "4096", "--parallel", "1", "--threads", "2", "--threads-batch", "2"],
        cwd: path.dirname(executable), env: modelEnv },
    { name: "portal", file: process.execPath, args: [path.join(__dirname, "server.js")],
        cwd: __dirname, env: { ...process.env, NEXUS_INIT_NEW_DATABASE: "false",
            NEXUS_AI_LOCAL_URL: endpoint.href } }
];
let stopping = false;

function run(unit) {
    const started = Date.now();
    const child = spawn(unit.file, unit.args, { cwd: unit.cwd, env: unit.env, stdio: unit.name === "portal" ? ["ignore", "inherit", "inherit"] : "ignore", windowsHide: true });
    unit.child = child;
    child.once("spawn", () => console.log(`${unit.name} started (${child.pid})`));
    child.once("error", () => console.error(`${unit.name} failed to start`));
    child.once("close", () => {
        unit.child = null;
        if (stopping) return;
        unit.delay = Date.now() - started >= 60_000 ? 1_000 : Math.min(60_000, (unit.delay ?? 500) * 2);
        console.error(`${unit.name} stopped; retrying in ${unit.delay / 1000}s`);
        unit.timer = setTimeout(() => run(unit), unit.delay);
    });
}

function shutdown() {
    stopping = true;
    for (const unit of units) {
        clearTimeout(unit.timer);
        unit.child?.kill();
    }
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
for (const unit of units) run(unit);
