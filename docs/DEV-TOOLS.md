# Developer tools for MIRACLE (Claude Code)

These run on the developer's computer with Claude Code. None of them is part of the Railway service.

## claude-mem — memory across sessions
Enabled in `.claude/settings.json` (`claude-mem@thedotmack`). If it is not installed yet, inside Claude Code run
`/plugin marketplace add thedotmack/claude-mem` then `/plugin install claude-mem`, and restart Claude Code.
Memory is stored locally in `~/.claude-mem`. Anonymous usage analytics are on by default; turn them off with
`npx claude-mem telemetry disable`. It needs Node 20+, and installs Bun and uv if missing.

## claude-code-setup — recommended automations
Enabled in `.claude/settings.json`. Or install with `/plugin install claude-code-setup@claude-plugins-official`, then ask
"Set up Claude Code for this project". It only reads the code and recommends hooks, skills, MCP servers and subagents.

## Task Observer — improves the project's skills
In `.claude/skills/task-observer/` and activated from `CLAUDE.md`. It keeps observation logs in `.claude/task-observer/`
and proposes skill changes for your approval.

## Headroom — fewer tokens per session (Apache-2.0)
Context compression for coding agents (github.com/chopratejas/headroom).
```bash
pip install "headroom-ai[all]"
headroom wrap claude          # starts the local proxy and launches Claude Code through it
headroom perf                 # shows the savings
headroom unwrap claude        # undo
```
It runs locally; the original content stays in a local cache.

## OmniRoute — optional local AI gateway (use with care)
OmniRoute (github.com/diegosouzapw/OmniRoute) is a local proxy on `localhost:20128` that routes coding tools to many
providers with fallback. Use it only on your own computer, with your own API keys and within each provider's terms:
- Never point the Railway service or the MIRACLE agents at it; production calls go directly to the provider you set.
- It sees every prompt and key that passes through it. Independent reviews have reported security issues in some
  versions, so keep it updated, bind it to localhost, and enable its access protection before using it on a network.
```bash
npm i -g omniroute            # then open the dashboard on http://localhost:20128
ANTHROPIC_BASE_URL=http://localhost:20128 claude   # one session through the gateway
```

## Design skills — Design DNA, Motion Design, GSAP (all MIT)
In `.claude/skills/`: `design-dna` (zanwei), `motion-design` (LottieFiles) and six `gsap-*` skills (GreenSock, official).
They guide interface work on this repository. The GSAP library itself is `backend/public/owner/vendor/gsap.min.js`, under
GreenSock's standard no-charge licence (https://gsap.com/standard-license). MIRACLE's motion is the calm "Premium" style:
350–600 ms, no bounce, and still when the device asks for reduced motion.
