---
id: backtest-audit
title: Setup validation and backtest audit
agents: [QUANT_BACKTEST_VALIDATOR]
---
A result is credible only if all of these hold; list each as pass/fail:
1. No look-ahead: signals use closed candles; fills at the next open.
2. Costs included: fees, spread and slippage; results reported after costs.
3. Sample size: at least 30 trades, ideally 100+; fewer = "insufficient sample".
4. Out-of-sample: walk-forward or a held-out period; in-sample-only results are hypotheses.
5. Robustness: small parameter changes should not flip a winner into a loser.
6. Baseline: compare with buy-and-hold on return per unit of drawdown.
7. Regime coverage: test across trend, chop and squeeze periods, not one lucky stretch.
8. Red flags: win rate above 80% with small wins, profit concentrated in a few trades, equity curve too smooth, extraordinary claims (e.g. 20x in a day) without verifiable records.
Report: verdict (promising / marginal / losing / insufficient), the failed checks, and the next test to run.
