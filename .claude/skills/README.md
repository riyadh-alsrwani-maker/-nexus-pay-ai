# Claude Code skills for this project

`nexus-ai-design` is the NEXUS design system skill (use it for any UI work in this repository).

`trader-*` folders are the Trader skill pack by Jake Schincariol (MIT, see `TRADER-SKILL-LICENSE`), copied unchanged from https://github.com/Jakeschincariol/trader-skill at commit 5189e79. Claude Code loads them automatically when it works in this repository.

They are written for US stocks (SEC filings, House disclosures, NYSE calendar). For the gold desk, the most relevant are `trader-risk`, `trader-budget`, `trader-broker` (approval-only tickets; it never places orders) and `trader-alerts`. The gold-specific playbooks used by the NEXUS agents themselves live in `backend/agents/skills/`.

The Python tools need Python 3.8+ and write to a `trader/` folder; SEC requests need `SEC_USER_AGENT` set to your name and email.

Condensed, gold-adapted versions of all eleven are distributed to the NEXUS agents in `backend/agents/skills/trader-*.md` (see `docs/GOLD-TRADING-DESK.md`).

Also included, unchanged except where noted:
- From tradermonty/claude-trading-skills (MIT, `TRADERMONTY-LICENSE`, commit 8f51761): backtest-expert, pre-trade-discipline-gate, signal-postmortem, exit-manager, drawdown-circuit-breaker, volatility-target-sizer, position-sizer, futures-position-sizer, cot-contrarian-detector, economic-calendar-fetcher, fxmacrodata-calendar, mt5-robot-tester, trading-strategy-auditor, trade-performance-coach, trader-memory-core. Some call public or keyed data APIs (FMP, FXMacroData); none places orders.
- `nexus-mt5-trading`: modified from ariadng/metatrader-mcp-server's `trading` skill (MIT, `MT5-MCP-LICENSE`, commit bd2ff59). The original executes trades without confirmation; this copy requires an explicit yes per order and a stop loss on every order.
