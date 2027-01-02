# NexusGridAI Pro — Multi-Agent Grid Expert Advisor for MetaTrader 5

NexusGridAI Pro is an original Expert Advisor that combines an ATR-adaptive
grid with a voting council instead of a single signal:

- **Professor council** — physics (price velocity, acceleration, spring
  mean-reversion), mathematics (regression slope, R², z-score, persistence)
  and chart reading (swing structure, support/resistance, breakout vs
  rejection).
- **Candle expert** — engulfing, hammer/shooting star, doji and wick
  rejection read in context.
- **Indicator voting** — EMA/SMA, RSI, MACD, Stochastic, Bollinger Bands,
  ATR, VWAP approximation, ADX, Ichimoku, Fibonacci zones, pivot points,
  volume and support/resistance. No single indicator decides alone.
- **Regime and session gates** — range allows both sides, a strong trend
  allows only the trend side, high volatility pauses entries; optional
  London/New York session filter and maximum-spread filter.
- **Basket risk management** — basket target, hard basket stop, trailing
  basket lock, cycle target, daily-loss limit, maximum drawdown kill
  switch, maximum open trades and total lots.
- **Per-position trailing stop loss** — activates only after profit,
  respects broker stops/freeze levels, moves only toward profit.
- **Lot-raise guard** — a base lot above 0.01 is reduced to 0.01 on
  accounts below the configured equity threshold, and entries are refused
  when the free-margin buffer would be breached.
- **On-chart panel** with a CLOSE ALL button; the EA manages only its own
  symbol and magic number.

## Pricing (MQL5 Market rental)

- **1 month: 30 USD** (trial rental)
- **3 months: 500 USD**
- **Activations: 5**

Licensing, activation, encryption and delivery are handled by MQL5 Market.
This edition contains no external license check, no DLL and no web request.

## Recommended use

1. Test in the Strategy Tester and on a demo account first, with your
   broker's real spread and slippage.
2. Use a hedging account. Start with the default 0.01 base lot.
3. The defaults are tuned for XAUUSD M1; for BTCUSD widen the minimum grid
   step and maximum spread and reduce basket target/stop to your account
   size, and disable sessions for 24/7 crypto symbols.
4. Adjust session hours to your broker's server time.
5. Never run two grid EAs on the same symbol and account at the same time.

## Risk warning

Trading involves substantial risk of loss. Grid trading can lose quickly in
a strong trend or news event. Past performance, backtests and demo results
do not guarantee future results. No profit is promised or guaranteed. Only
trade with money you can afford to lose, and review the risk settings before
any live use.
