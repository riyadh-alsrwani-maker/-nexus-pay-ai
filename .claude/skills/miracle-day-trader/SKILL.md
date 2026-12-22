---
name: miracle-day-trader
description: Read a chart, scan setups, time an entry, and test and size a paper trade plan with MIRACLE's own engine. Use when the user asks to analyse candles, check a setup, replay a plan (time machine), size a position, run the risk gate, or change the trading academy's rules. Paper research and education only.
---

# MIRACLE day trader

One engine serves this skill, the academy page and the 24-hour paper room: `backend/public/academy/engine.js` (indicators, time machine,
sizing) and `desk.js` (the eight-agent line). Compute with the script; never estimate a number yourself.

```bash
node backend/scripts/day-trader.js read  candles.json                    # six readings, levels, base rates
node backend/scripts/day-trader.js scan  candles.json                    # five chart setups, hit or not
node backend/scripts/day-trader.js candles candles.json --last 20       # candlestick patterns, by written definitions
node backend/scripts/day-trader.js entry candles.json --span 20          # has a completed candle closed above the level?
node backend/scripts/day-trader.js plan  candles.json --balance 10000 --stop 96 --target 108 --risk 1
```

Candles: a JSON array, oldest first, 120 to 5,000 rows of `{ time, open, high, low, close, volume }`, completed candles only. Drop the one
still forming. `plan` also takes `--entry`, `--side long|short`, `--fee`, `--seed`; without a stop it uses 2 ATR, without a target 2R.

## Steps
1. Get the candles from the user or a file. Without data, say so and stop; never invent prices.
2. `read`, then `scan`, then `candles` (see the `miracle-candlestick` skill). Say what agrees, what disagrees, and how the base rate compares with the baseline.
3. `entry`. A wick above the level is not an entry.
4. `plan`. Report target first, stop first, neither, the break-even share, average R, then PASS or BLOCK with the failed rule.
5. Say once that the replay shuffles past candles: it sees neither trends that persist nor news.

## Rules
- Describe evidence. Do not tell the user to buy, sell or hold a real asset, and do not forecast.
- A BLOCK is final. Offer what would change it (smaller risk, a farther target); never loosen a rule to make a plan pass.
- Most people who day trade lose money. Say it when the user talks about real money.
- No order is placed from here. MIRACLE is not connected to a broker.

## Changing the engine
Keep the functions pure and free of look-ahead. Add a test in `backend/test/academy.test.js` for every rule, then run `cd backend && npm test`.
Method after the Day Trader skill pack by Jake Schincariol (MIT).
