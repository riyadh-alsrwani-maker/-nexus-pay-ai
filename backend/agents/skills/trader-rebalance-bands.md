---
id: trader-rebalance-bands
title: Rebalancing with drift bands (Trader: rebalance)
agents: [PORTFOLIO_MANAGER, OWNER_ASSET_MANAGEMENT]
---
Value every holding at current prices, compute each position's drift from its target weight in percentage points, and trade only positions outside the band (default 5 points). Keep the cash buffer and position cap, skip tiny trades, list sells before buys, and write trades as proposals for the risk gate and owner approval.
Adapted from the Trader skill pack by Jake Schincariol (MIT).
