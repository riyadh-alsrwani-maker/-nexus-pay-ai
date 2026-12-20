# Gold Trading Desk

Paper-only research desk for gold. No broker connection, no orders, no API keys.

## What ships

- `services/indicators.js`: Wilder RSI/ATR/ADX, MACD, Bollinger, Supertrend, Stochastic, Donchian, OBV, rolling VWAP, regime classification and an indicator confluence score.
- `services/regimeHmm.js`: four-state Gaussian hidden Markov model (TREND_UP, TREND_DOWN, CHOP, SQUEEZE) on 10-candle momentum and log(high/low). Walk-forward: refit every 100 candles on the previous 400, filtered posteriors only. A test checks that adding future candles never changes past readings.
- `services/agentBacktest.js`: demo account. Each trading agent trades its own paper account on the same candles. Signals use closed candles; fills at the next open with 0.1% fees and 0.05% slippage; 2×ATR stops, 2R targets, 1% risk, no leverage; risk-manager veto in high volatility. `REGIME_SWITCHING_STRATEGIST` trades only at ≥80% HMM confidence, stands aside in CHOP, breaks out of SQUEEZE on a Donchian break, and sizes with half-Kelly from its last 50 trades, capped at 2% risk. Every account is compared with buy-and-hold on return per unit of drawdown; verdicts need ≥30 trades.
- `services/binanceMarketData.js`: read-only PAXG/USDT candles (gold-backed token) from Binance's market-data host. Unfinished candles are dropped.
- Owner portal: 3D command center (`command-center.js`, three.js vendored under `public/owner/vendor`, MIT) and the demo-account P&L report (`demo-account.js`, CSV export).

## API (owner session required)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/owner/agents/control/technicals` | Indicators, confluence and HMM regime for supplied candles |
| GET | `/api/owner/agents/control/market-data?symbol=PAXGUSDT&interval=1h` | Live candles + analysis |
| POST | `/api/owner/agents/control/agent-backtest` | Demo account on supplied candles (`{ candles, options }`) |
| GET | `/api/owner/agents/control/agent-backtest?symbol=PAXGUSDT&interval=1h` | Demo account on the last 999 live candles |

## Configuration

`NEXUS_MARKET_DATA_ENABLED=true` enables the two GET routes. The staging boot defaults it to `true`; set it to `false` to keep the desk on synthetic data.

## Agent changes

Removed: BUSINESS_DISCOVERY, PROBLEM_SOLVER, FINANCIAL_ANALYSIS, SECURITY and the enterprise AI request-analysis service (company registration, verification and the university network remain; stored `enterprise_requests` rows are untouched). The university finance track now uses OWNER_ASSET_MANAGEMENT.

Added: TRADING_CHIEF_STRATEGIST, REGIME_SWITCHING_STRATEGIST, TECHNICAL_ANALYST, MOMENTUM_ANALYST, VOLATILITY_REGIME_ANALYST, VOLUME_LIQUIDITY_ANALYST, NEWS_SENTIMENT_ANALYST, MACRO_ANALYST, QUANT_BACKTEST_VALIDATOR, RISK_MANAGER (private providers), PORTFOLIO_MANAGER (private providers).

Results are paper results on history and do not predict future returns.

## Trading skills

`backend/agents/skills/*.md` are professional playbooks (front matter: `id`, `title`, `agents`). `services/tradingSkills.js` validates them at startup and the orchestrator appends the matching playbooks to each trading agent's prompt (at most 5,000 characters per agent, so prompts stay under the 15,000-character provider limit). Every desk agent gets `desk-standards`, which fixes the report format (BIAS, CONFIDENCE, HORIZON, INVALIDATION, EVIDENCE, RISKS), plus its specialist skills: market structure, momentum, regime analysis, volume and liquidity, macro drivers, news and event risk, backtest audit, risk and sizing, trade plan and exits, journal review. `GET /api/owner/agents/control/trading-skills` lists them; the owner portal shows them in the demo-account section. To add a skill, add a Markdown file with the same front matter and run `npm test`.

### Trader skill pack

The 11 skills from the Trader pack (Jake Schincariol, MIT) are in two forms:
- `.claude/skills/trader-*`: unchanged originals with their Python tools, for Claude Code sessions on this repository.
- `backend/agents/skills/trader-*.md`: condensed, gold-adapted versions of each method, distributed to the NEXUS agents (risk gate → RISK_MANAGER, MARKET_PAPER_RESEARCH; budget sizing → PORTFOLIO_MANAGER, RISK_MANAGER, REGIME_SWITCHING_STRATEGIST; approval-only tickets → TRADING_CHIEF_STRATEGIST, PORTFOLIO_MANAGER; alerts → technical, momentum, volatility and volume analysts; news and disclosures → NEWS_SENTIMENT_ANALYST, MARKET_INTELLIGENCE; earnings and 13F → MACRO_ANALYST, MARKET_INTELLIGENCE; screener → MARKET_INTELLIGENCE, QUANT_BACKTEST_VALIDATOR, MARKET_PAPER_RESEARCH; rebalance and tax lots → PORTFOLIO_MANAGER, OWNER_ASSET_MANAGEMENT).

## Broker bridge (Tickmill / MetaTrader 5)

Approval-only. `POST /api/owner/agents/control/broker/propose {agent}` reads the latest closed PAXG daily candle and, if the chosen agent has a signal that the risk manager does not veto, creates a `proposed` ticket (side, reference price, cost-aware stop and target distances, risk fraction). The owner approves it by sending `confirm: "APPROVE"`; it then stays collectable for 30 minutes. The `NexusBridge.mq5` Expert Advisor in the owner's MT5 terminal polls `GET /api/bridge/mt5/next` with the `X-Nexus-Bridge-Token` header, sizes lots from its own equity and the symbol's contract size, places the order with SL/TP, moves the stop to breakeven after +1R, and reports `POST /api/bridge/mt5/result`. Limits: one open ticket, three tickets a day, risk per ticket `NEXUS_LIVE_MAX_RISK` (default 0.5%, max 2%), plus the EA's own risk, lot and daily-loss caps. The bridge returns 503 unless `NEXUS_LIVE_TRADING_ENABLED=true` and a 32+ character `NEXUS_MT5_BRIDGE_TOKEN` are set. Setup: `backend/integrations/mt5/README.md`.

### More professional skills
`.claude/skills` adds 15 skills from tradermonty/claude-trading-skills (MIT) and `nexus-mt5-trading`, a modified copy of the MetaTrader MCP Server skill (MIT) that never executes without an explicit yes. Condensed gold versions for the agents: `pro-pre-trade-gate`, `pro-drawdown-breaker` (RISK_MANAGER), `pro-exit-manager`, `pro-cot-positioning`, `pro-event-calendar`, `pro-strategy-audit`, `pro-signal-postmortem`, `pro-lot-sizing`.


## Binance execution (approval-only)

The owner picks **Binance** in the real-trading panel, an agent proposes a ticket from the last closed daily PAXG candle, and only after the owner types `APPROVE` does the server:

1. Check the account: trading allowed, no PAXG already held (free or locked), enough USDT.
2. Size the order: risk `NEXUS_LIVE_MAX_RISK` of the USDT balance over the stop distance, capped by `NEXUS_BINANCE_MAX_NOTIONAL` and the free balance; reject below the exchange minimum.
3. Buy at market, then place an OCO sell at once (take-profit limit + stop-loss limit). If the OCO fails, the bought quantity is sold at market immediately.
4. Mark the ticket `closed` when the OCO finishes.

Spot only: sell signals are not traded. Dry run (`NEXUS_BINANCE_DRY_RUN=true`, the default) validates the order with `/api/v3/order/test` and places nothing.

Owner setup (never paste keys in chat): create a Binance API key with **Spot trading only, withdrawals disabled, IP allow-list**, then set `NEXUS_BINANCE_API_KEY`, `NEXUS_BINANCE_API_SECRET` and `NEXUS_LIVE_TRADING_ENABLED=true` in Railway. Binance blocks US IP addresses, so the Railway service region must be outside the US, and the IP allow-list needs a static outbound IP.
