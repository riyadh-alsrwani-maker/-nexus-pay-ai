---
name: miracle-candlestick
description: Candlestick movement. Find and explain candlestick patterns (hammer, shooting star, engulfing, morning and evening star, inside, doji, strong candles) with MIRACLE's own engine, and test whether a pattern helps. Use when the user asks what a candle means, which patterns a chart shows, or wants to add or test a pattern in the trading academy. Education only.
---

# MIRACLE candlestick movement

The definitions live in one place, `candlePatterns` in `backend/public/academy/engine.js`. The academy page, the analyst in the 24-hour room and
this skill all read them from there. Never judge a pattern by eye.

```bash
node backend/scripts/day-trader.js candles candles.json --last 20    # patterns in the last 20 closed candles
node backend/scripts/candle-study.js prices.csv 10                   # does a pattern change the next 10 candles?
```

## Steps
1. Get closed candles from the user or a file (`{ time, open, high, low, close, volume }`, oldest first, 120 or more). Without data, say so and stop.
2. Run `candles`. Name the pattern, quote its definition, and say where price came from: a hammer after a rise is not a hammer.
3. Put it beside the other skills: `read` for the trend, `scan` for setups, `entry` for a close above the level, `plan` for the time machine and the size.
4. Say what the study found, below, before the user draws a conclusion.

## What the study found
On 468 US stocks, 2013 to 2018, none of the ten patterns moved price its way more often than usual by a proven margin over the next 5 or 10 days.
Marshall, Young and Rose reached the same view on large US stocks. So a pattern describes what happened; it is not a reason to enter.
The room only shows the pattern. The honest auditor scores "no bearish pattern" as a rule and will say so if that ever proves useful.

## Rules
- No buy, sell or hold advice on a real asset, and no forecast.
- To add a pattern: write its definition in `candlePatterns`, its Arabic name in `CANDLES` (`desk.js`), its English in `i18n.js`, and a test; then rerun the study with it included. Report every pattern tried, not only the best.
