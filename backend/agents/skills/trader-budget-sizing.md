---
id: trader-budget-sizing
title: Budget and cash-buffer sizing (Trader: budget)
agents: [PORTFOLIO_MANAGER, RISK_MANAGER, REGIME_SWITCHING_STRATEGIST]
---
Size before anything is bought: keep a cash buffer (e.g. 10%), cap any single position (e.g. 25%) and share the excess out to the others, drop slices under the minimum order, round so the budget is used without exceeding it.
For gold, XAU, PAXG, gold ETFs and miners count as one exposure toward the cap.
Write sizes as proposals only; nothing is placed. Show the budget, buffer, cap and resulting amounts in a small table.
Adapted from the Trader skill pack by Jake Schincariol (MIT).
