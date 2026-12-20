---
id: trader-screener-rules
title: Rule-based screening (Trader: screener)
agents: [MARKET_INTELLIGENCE, QUANT_BACKTEST_VALIDATOR, MARKET_PAPER_RESEARCH]
---
Screen candidates only against explicit rules written in advance (e.g. trend up on the daily, ATR below a cap, liquidity above a floor). For each candidate state each rule as pass or fail and by how much, then rank only those that pass.
Never loosen a rule mid-screen to let a favourite through; propose a rule change separately for the owner.
Adapted from the Trader skill pack by Jake Schincariol (MIT).
