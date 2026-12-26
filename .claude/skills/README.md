# Claude Code skills for this project

`nexus-ai-design` is the NEXUS design system skill (use it for any UI work in this repository).

`miracle-lessons` lists our own past mistakes with the check that prevents each one. `CLAUDE.md` loads it in every session.

## Marketing team (Anthropic knowledge-work plugins)
`brand-review`, `campaign-plan`, `competitive-brief`, `content-creation`, `draft-content`, `email-sequence`,
`performance-report` and `seo-audit` are copied unchanged from https://github.com/anthropics/knowledge-work-plugins
(`marketing`, commit cda82fc), Apache License 2.0 (see `MARKETING-LICENSE`). `.claude/CONNECTORS.md` is the plugin's
connector notes that the skills link to. Condensed, Gulf-adapted playbooks for the MIRACLE marketing agents live in
`backend/agents/playbooks/` (see `docs/STORE-STUDIO.md`).

## Design skills (2027 redesign)
- Emil Kowalski design-engineering skills (`emil-design-eng`, `animate`, `review-animations`, `apple-design`, and the rest of
  github.com/emilkowalski/skills, commit 82d613b), MIT — `licenses/EMILKOWALSKI-MIT.txt`.
- `impeccable` from github.com/pbakaus/impeccable (commit 509ebf4), Apache-2.0 — `licenses/IMPECCABLE-*`. Its launcher
  downloads its engine on first run.
- `design-taste-frontend` and `taste-copywriting` from github.com/Leonxlnx/taste-skill (commit bada7b7), MIT —
  `licenses/TASTE-SKILL-MIT.txt`. The 112 MB `assets/` image library was left out of the repo; for the full skill run
  `npx skills add https://github.com/Leonxlnx/taste-skill --skill design-taste-frontend`.
- `taste` (design DNA extractor: `/taste <url>`) from github.com/senlindesign/taste-skill (commit 6dce223), MIT per its README;
  it needs the Playwright MCP server.

## MCP servers for development (`.mcp.json`)
- `playwright`: `npx @playwright/mcp` — browser automation for `/taste`, `impeccable` checks and UI tests.
- `figma`: Figma's remote MCP server (https://mcp.figma.com/mcp); Claude Code asks you to sign in to Figma on first use.
- `tradingcalc`: https://tradingcalc.io/api/mcp. No account; 100 calls a day per address. It receives only the arguments of each call.
- `tradeos`: https://ai.tradeos.xyz/api/agent/mcp/mcp-call. Claude Code asks you to sign in to TradeOS on first use; analyses use that account's balance.

## Lead finder
`lead-finder` is copied unchanged from Anthropic's knowledge-work-plugins (`small-business/skills/lead-finder`, commit cda82fc,
Apache-2.0). The shared notes it links to (`connector-neutrality.md`, `personal-data.md`, `untrusted-content.md`, ...) are in
`.claude/shared/` with the license. The MIRACLE agent `LEAD_RESEARCHER` uses a condensed playbook in
`backend/agents/playbooks/lead-finder.md`: business contact routes only, sources for every claim, drafts only.

## Anthropic official skills
`frontend-design`, `webapp-testing`, `mcp-builder`, `skill-creator`, `claude-api`, `theme-factory`, `canvas-design`,
`web-artifacts-builder`, `internal-comms`, `xlsx` and `pdf` are copied unchanged from https://github.com/anthropics/skills
(commit noted in the PR), each with its own `LICENSE.txt` (Apache-2.0). Useful here for: UI work (`frontend-design`,
`theme-factory`), testing the portal with Playwright (`webapp-testing`), building MCP servers for Salla/Zid (`mcp-builder`),
writing new project skills (`skill-creator`), Claude API integration for the agents (`claude-api`), reports (`xlsx`, `pdf`).

## Sales team (Anthropic sales plugin)
The 36 skills of Anthropic's `sales` plugin (knowledge-work-plugins, commit cda82fc, Apache-2.0, `licenses/SALES-APACHE-2.0.txt`)
are copied unchanged (account-research, call-prep, draft-outreach, handle-objection, pipeline-review, forecast, ...).
`.claude/SALES-CONNECTORS.md` is that plugin's connector notes. The MIRACLE sales agents (SALES_LEAD, ACCOUNT_RESEARCHER,
OUTREACH_WRITER, CALL_COACH, DEAL_ANALYST) use condensed playbooks in `backend/agents/playbooks/sales-*.md`.

## Harvey (Sellbird) sales skills
The nine sales skill files of Harvey v0.3.0 (github.com/ethanplusai/sellbird, commit e2632eb) are in
`backend/agents/playbooks/harvey/`, unchanged, under that release's MIT License (`LICENSE` in the same folder). Later
Sellbird releases (0.4+) are AGPL-3.0 and were deliberately not used, so MIRACLE keeps its own license. `manifest.json`
maps each file to the MIRACLE agents that receive it in their prompts.

## Task Observer (rebelytics, CC BY 4.0)
`task-observer/` is copied unchanged from github.com/rebelytics/one-skill-to-rule-them-all (skills/task-observer),
© Eoghan Henn / rebelytics.com, licensed under Creative Commons Attribution 4.0 (see `task-observer/LICENSE`).
It watches multi-step sessions and proposes new or improved skills. `CLAUDE.md` asks every session to load it.

## Plugins enabled for this project (`.claude/settings.json`)
- `claude-mem@thedotmack` — persistent memory across Claude Code sessions (github.com/thedotmack/claude-mem).
- `claude-code-setup@claude-plugins-official` — Anthropic's plugin that recommends hooks, skills, MCP servers and subagents.
Claude Code asks to trust the marketplaces the first time the project is opened.

## Trading skills
`miracle-day-trader` is MIRACLE's own skill: it runs the project's engine (`backend/scripts/day-trader.js`), the same rules the academy and
the 24-hour paper room use. Start there.
The `trader-*` skills are by Jake Schincariol, MIT (`TRADER-SKILL-LICENSE`), copied unchanged:
- Day Trader v2 (github.com/Jakeschincariol/day-trader-skill, commit 3d0f4ef): scanner, news, entry, exit, timemachine, budget, risk, alerts, analyst, pelosi, broker.
- First pack (github.com/Jakeschincariol/trader-skill): copycat, rebalance, screener, tax.
`trader-broker` can prepare real orders for a broker the user connects to Claude. MIRACLE itself connects to none; keep it on paper.

Added 2026-12-26, both MIT and copied unchanged. They help whoever works in Claude Code; the portal's agents do not call them:
- `tradingcalc` (github.com/SKalinin909/tradingcalc-mcp, plugin 1.0.5, `licenses/TRADINGCALC-MIT.txt`): exact trading math such as lot size,
  pip value, margin, VaR and Sharpe. Never put an account number, a token or a customer's details in a call.
- `tradeos-analyze` (github.com/TradeOS-AI/tradeos-mcp, plugin 1.0.6, skill `analyze`, `licenses/TRADEOS-MIT.txt`): chart analysis and market
  news. Its output is an outside opinion: it does not pass the strategy lab or the risk gate, and it is not a reason to trade.
