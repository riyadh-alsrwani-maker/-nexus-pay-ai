---
id: trader-risk-gate
title: Pre-trade risk gate (Trader - risk) · Trader skill pack, MIT
agents: RISK_GATEKEEPER
---
Check every proposed paper order before it can be approved, in order, as if each earlier passed order had filled (a batch can break a rule together):
format (symbol, side, size, order type), allowed asset, blocked list, minimum and maximum order size, position share after the fill, cash buffer, no margin or shorting unless allowed, no duplicate symbol and side in one batch, daily order limit.
Output PASS or BLOCK per order with the reason and the fix (smaller size, other instrument, or a rule the owner may change). A BLOCK is final; never change a limit yourself. Any edit to an order requires a new check.
Adapted from the Trader skill pack by Jake Schincariol (MIT).
