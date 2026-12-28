---
name: miracle-lessons
description: Mistakes already made in the MIRACLE project and the check that prevents each one. Use before changing store, supplier or autopilot code, before telling the owner something works, and after any mistake or correction, to add it here.
---

# MIRACLE lessons: no mistake twice

**Before work:** read the table and run the checks that fit the task.
**After a mistake or a correction from the owner:** fix it, add a test that fails without the fix, then add one row here in the same commit.
If the same mistake returns, the row was not enough: turn it into a test or a code guard.

| What went wrong | Rule | Check |
|---|---|---|
| 2026-12-25: the shop stayed empty because code looked for the channel name "Online Store", while Shopify returns it in Arabic | Never match a name a store or supplier displays. Use its id, handle or code | Search the change for comparisons with display text |
| The tests passed, because the fake Shopify answered in English | Build fakes from a real answer of the live store, Arabic included | Run the same read on the live store once and compare |
| The reason was swallowed, so the portal only said "0 products" | Every step that stops must leave its reason in the status line | Break the dependency in a test and read what the owner sees |
| Approved products that failed to list were never tried again, but used up the daily number | Failed work is retried, with a time limit | Test: fail, fix, next cycle succeeds |
| "Live" was reported after the deployment passed, though no product reached the shop | Done means the result is seen where the customer sees it | Read the store itself. If it is not there yet, say so |
| The owner was sent to register as an Affiliate, then had to change to Dropshipping | Match the choice to the goal and look for a ready connector before asking for a form | Name the goal and the connector first |
| Illustrated products and cartoon videos were published | Real photos of the exact item only, at least 3 | Look at the pictures before publishing |
| One message covered three different Shopify link errors, and "not installed" was shown for an app that was installed | One cause, one message, with the public value to compare | Test each error code on its own |
| The store policies were called complete because each one existed, while three were empty | Existing is not complete: read the content before saying so | Open the public page and read it as a customer |
| 2026-12-26: the MT5 panel read EMA 20/50 crosses from only 100 candles, and about 60% of them were false in simulation | An average that starts from its first bar needs a warm-up. Below it, answer "unknown", not yes or no | Compare the short window with the full history on the same candle (`mt5-analysis.test.js`) |
| English options and errors confused the owner | Everything the owner reads is in Arabic, with the English name in brackets only when it must be typed or found | Read the screen as the owner |
| 2026-12-28: the MT5 bot was connected for hours and reported "working", but it had never placed one order, because every setup also needed the AI's yes | "Connected" is not "trading". Count the orders the terminal received before saying a bot works | Look for `/api/execution/ea/report` in the Railway HTTP log |
| Scalping rules looked good on a gold token and in other bots' own reports, and lost on real XAUUSD prices with the real spread | Test a copied strategy on the market it will trade, with that market's spread, and judge it on a period it was not tuned on | Never quote another project's backtest as a result |

## Always
- Ask before merging, publishing or spending, unless the owner has just approved that exact step.
- Money code: re-read the supplier's own record before paying, and never assume a lost answer means a failed payment.
- Say what was tested with fakes and what was tested live.
