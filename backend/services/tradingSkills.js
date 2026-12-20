"use strict";

// Trading skills: Markdown playbooks in agents/skills, injected into trading agents' prompts.
// Each file starts with a small front matter block: id, title and the agents that use it.

const fs = require("node:fs");
const path = require("node:path");
const { agentById } = require("../agents/registry");

const SKILL_DIR = path.join(__dirname, "..", "agents", "skills");
const MAX_CONTEXT = 5000; // keeps owner input + prior evidence + skills under the 15,000-character provider limit

function parseSkill(file, text) {
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(text.replace(/\r\n/g, "\n"));
    if (!match) throw new Error(`Skill ${file} is missing its front matter`);
    const meta = Object.fromEntries(match[1].split("\n").map(line => {
        const at = line.indexOf(":");
        return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }));
    const agents = (meta.agents ?? "").replace(/^\[|\]$/g, "").split(",").map(s => s.trim()).filter(Boolean);
    if (!/^[a-z0-9-]{3,60}$/.test(meta.id ?? "") || meta.id + ".md" !== file) throw new Error(`Skill ${file} needs an id matching its file name`);
    if (!meta.title) throw new Error(`Skill ${file} needs a title`);
    if (!agents.length) throw new Error(`Skill ${file} lists no agents`);
    for (const id of agents) if (!agentById.has(id)) throw new Error(`Skill ${file} names unknown agent ${id}`);
    return { id: meta.id, title: meta.title, agents, body: match[2].trim() };
}

function loadSkills(dir = SKILL_DIR) {
    return fs.readdirSync(dir).filter(f => f.endsWith(".md")).sort().map(f => parseSkill(f, fs.readFileSync(path.join(dir, f), "utf8")));
}

const skills = loadSkills();
// Shared standards first, then the agent's specialist playbooks in file order.
const ordered = [...skills.filter(s => s.id === "desk-standards"), ...skills.filter(s => s.id !== "desk-standards")];

function skillsFor(agentId) {
    return ordered.filter(s => s.agents.includes(agentId));
}

function skillContext(agentId) {
    const parts = skillsFor(agentId).map(s => `## Skill: ${s.title}\n${s.body}`);
    if (!parts.length) return "";
    const text = "\n\nProfessional playbook (follow it):\n" + parts.join("\n\n");
    if (text.length > MAX_CONTEXT) throw new Error(`Skills for ${agentId} exceed ${MAX_CONTEXT} characters`);
    return text;
}

function catalog() {
    return ordered.map(({ id, title, agents, body }) => ({ id, title, agents, characters: body.length }));
}

module.exports = { skillContext, skillsFor, catalog, loadSkills, parseSkill, MAX_CONTEXT };
