---
id: pro-exit-manager
title: Exit rules
agents: [TECHNICAL_ANALYST, VOLATILITY_REGIME_ANALYST]
---
Evaluate every open paper position each candle against its rules in order: stop loss, take profit, trailing stop, time limit, regime change exit, drawdown exit; then apply a cooldown after a stop-out. Report HOLD or EXIT with the rule that fired; never move a stop further away.
Adapted from tradermonty/claude-trading-skills (MIT).
