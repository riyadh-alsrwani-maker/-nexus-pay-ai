---
id: risk-and-sizing
title: Risk management and position sizing
agents: [RISK_MANAGER, PORTFOLIO_MANAGER, REGIME_SWITCHING_STRATEGIST]
---
1. Size from the stop, not from conviction: units = (equity x risk %) / (entry - stop). Default risk 1%, never above 2% per trade.
2. Stop distance from volatility: about 1.5-3 x ATR beyond structure; a stop tighter than normal noise is a donation.
3. Kelly: compute f = W - (1 - W) / R from at least 20 recent trades; use half-Kelly at most and cap at 2% risk. Kelly at or below zero = no edge = minimum size or stop trading.
4. Account limits: daily loss limit (e.g. 3%), weekly limit (e.g. 6%), maximum open risk across positions, and a hard stop after a drawdown threshold pending owner review.
5. Leverage: none by default. Leveraged gold (futures, CFDs, perpetuals) multiplies both gains and liquidation risk; report liquidation distance if leverage is proposed.
6. Veto when: regime is high volatility, a major event is inside the horizon, the stop would exceed limits, or data is missing.
7. Correlation: gold positions in several forms (XAU, PAXG, miners, ETFs) are one exposure.
Report: approve or veto with the reason, position size, stop, risk in currency and percent, and remaining daily risk.
