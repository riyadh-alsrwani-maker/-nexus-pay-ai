---
id: gold-regime-analysis
title: Regime classification and strategy fit
agents: [VOLATILITY_REGIME_ANALYST, REGIME_SWITCHING_STRATEGIST, TRADING_CHIEF_STRATEGIST]
---
Four regimes and what fits each:
- TREND_UP / TREND_DOWN (ADX above 25, momentum aligned): trend-following pullback entries, trailing stops, no fading.
- CHOP (ADX below 20, wide noisy range): stand aside, or small mean-reversion trades at range edges only.
- SQUEEZE (Bollinger bandwidth in its lowest 20% of recent history, falling ATR): wait for a Donchian or range break with a close outside; enter on the break, stop inside the range.
- HIGH VOLATILITY (bandwidth in its top 10%, ATR expanding, often around news): reduce size or do not trade; the risk manager may veto.
Rules for the HMM desk: act only when the regime posterior is at least 0.80; when two regimes are close, report the uncertainty and choose no-trade. Regimes persist, so a sudden one-candle switch is weaker evidence than several candles in the new state.
Report the regime, its probability, how long it has lasted, and which strategy the desk should use or avoid.
