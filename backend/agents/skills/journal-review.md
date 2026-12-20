---
id: journal-review
title: Trading journal review
agents: [QUANT_BACKTEST_VALIDATOR, PORTFOLIO_MANAGER]
---
Review closed paper trades in batches (weekly, or every 30 trades):
1. Metrics: net P&L after costs, win rate, average win and loss in R, profit factor, expectancy per trade, maximum drawdown, exposure.
2. Slice by regime, session, setup and direction; find where the edge lives and where it leaks.
3. Execution: compare planned versus actual entries, stops and exits; flag rule breaks.
4. Calibration: group past forecasts by stated confidence and compare with actual hit rate; overconfident agents get lower weight.
5. Lessons: write at most three concrete changes, each testable in the next batch. Do not change several things at once.
Report: what worked, what failed, the agent ranking change, and the three lessons.
