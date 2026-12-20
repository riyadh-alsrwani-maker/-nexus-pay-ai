# NexusBridge for MetaTrader 5 (Tickmill and other MT5 brokers)

Approval-only bridge: NEXUS proposes a gold ticket from an agent's signal on the latest closed daily candle, you approve it in the owner portal (typing `APPROVE`), and this Expert Advisor, running in your own MT5 terminal, places it with a stop loss and take profit. NEXUS never sees your broker login or password and never places orders itself.

## Server (Railway variables)
| Variable | Value |
|---|---|
| `NEXUS_LIVE_TRADING_ENABLED` | `true` to open the bridge (default off) |
| `NEXUS_MT5_BRIDGE_TOKEN` | a random secret, 32+ characters (e.g. `openssl rand -hex 32`) |
| `NEXUS_MT5_SYMBOL` | your broker's gold symbol, default `XAUUSD` |
| `NEXUS_LIVE_MAX_RISK` | risk per ticket as a fraction, default `0.005` (0.5%), maximum `0.02` |
| `NEXUS_MARKET_DATA_ENABLED` | `true` (the proposal reads PAXG/USDT daily candles) |

The server allows one open ticket at a time and at most 3 tickets a day; an approved ticket expires after 30 minutes if the EA has not collected it.

## MT5 terminal
1. Copy `NexusBridge.mq5` into `MQL5/Experts`, compile it in MetaEditor.
2. Tools → Options → Expert Advisors: enable *Allow algorithmic trading* and *Allow WebRequest for listed URL*, and add your NEXUS address (for example `https://nexus-pay-ai-production.up.railway.app`).
3. Attach the EA to an XAUUSD chart, set `InpBridgeToken` to the same token, keep `InpMaxRiskPercent` at 0.5 and `InpMaxLots` small.
4. Try it first on a Tickmill **demo** account, then on the small live account.

## What the EA checks before every order
Daily loss limit, no position already open, spread below the limit, lot size from equity × risk ÷ (stop distance × contract size) rounded down to the lot step and capped by `InpMaxLots` (refuses if even the minimum lot would exceed the risk cap). After +1R it moves the stop to breakeven. Results (filled or failed with the reason) are reported back to the portal.

Paper results so far do not guarantee live results. Keep size small, and switch the bridge off with `NEXUS_LIVE_TRADING_ENABLED=false` at any time.
