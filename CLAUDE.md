# MIRACLE

AI e-commerce for the Gulf and Africa: store analyzer, Live View with the agents on the globe, Salla/Zid/Shopify webhooks.
Backend in `backend/` (Node, Express, SQLite). Production entrypoint: `production/boot.js` on Railway (`railway.json`).
Run tests with `cd backend && npm test`. Never commit secrets; Railway variables hold them.

## Session start
At the start of any task-oriented session, load the `task-observer` skill (`.claude/skills/task-observer/`) so it can
log observations and propose skill improvements. Its workspace for this project is `.claude/task-observer/`.

## Mistakes not to repeat
Read these before work, and add a row after every mistake or correction from the owner:
@.claude/skills/miracle-lessons/SKILL.md

## Developer tools
See `docs/DEV-TOOLS.md`: claude-mem (memory across sessions), claude-code-setup (automation recommendations),
Headroom (context compression) and the optional OmniRoute gateway (local only, never in production).
