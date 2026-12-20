---
id: pro-pre-trade-gate
title: Pre-trade discipline gate
agents: [RISK_MANAGER, REGIME_SWITCHING_STRATEGIST]
---
Block an entry unless every answer is yes: written plan with entry, stop and target; size within the risk limit; regime allows the setup; no circuit breaker active; not within the cooldown after a loss (no revenge trades); no high-impact event inside the holding window. Output PROCEED or BLOCK with the failed items; never soften a BLOCK.
Adapted from tradermonty/claude-trading-skills (MIT).
