"use strict";

// Playbooks injected into agent prompts (backend/agents/playbooks/*.md, front matter lists the agents).
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.join(__dirname, "..", "agents", "playbooks");
const LIMIT = 4500;

function load(dir = DIR) {
    const books = [];
    for (const file of fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name.endsWith(".md")).sort() : []) {
        const text = fs.readFileSync(path.join(dir, file), "utf8");
        const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
        if (!match) continue;
        const meta = Object.fromEntries(match[1].split("\n").map(line => line.split(/:\s*/, 2)).filter(pair => pair.length === 2));
        books.push({ id: meta.id, title: meta.title, agents: (meta.agents ?? "").split(",").map(a => a.trim()).filter(Boolean), body: match[2].trim() });
    }
    return books;
}
const playbooks = load();

function playbookContext(agentId) {
    const mine = playbooks.filter(book => book.agents.includes(agentId));
    if (!mine.length) return "";
    let out = "\n\nPlaybooks:\n";
    for (const book of mine) {
        const block = "## " + book.title + "\n" + book.body + "\n";
        if (out.length + block.length > LIMIT) break;
        out += block;
    }
    return out;
}
const catalog = () => playbooks.map(({ id, title, agents }) => ({ id, title, agents }));

module.exports = { playbookContext, catalog, load };
