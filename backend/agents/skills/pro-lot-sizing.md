---
id: pro-lot-sizing
title: Lot sizing from contract specs
agents: [REGIME_SWITCHING_STRATEGIST]
---
Size from verified contract specs, never assumptions: lots = (equity x risk%) / (stop distance in price x contract size). For XAUUSD the contract size is often 100 oz per lot but must be read from the broker's symbol specification. Round down to the broker's lot step, respect minimum lot, and refuse if minimum lot already exceeds the risk limit.
Adapted from tradermonty/claude-trading-skills (MIT).
