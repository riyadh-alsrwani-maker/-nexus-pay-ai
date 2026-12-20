---
id: pro-drawdown-breaker
title: Drawdown circuit breaker
agents: [RISK_MANAGER]
---
Use realised P&L only. Stop new risk for the day after the daily loss limit, for the week after the weekly limit, and pause for owner review after the monthly limit or a losing streak (e.g. 3 losses in a row). Survival first: the breaker informs the gate; it never places or cancels orders itself.
Adapted from tradermonty/claude-trading-skills (MIT).
