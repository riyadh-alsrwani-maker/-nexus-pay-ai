# Reseller autopilot (البيع الآلي)

Daily cycle, off until the owner enables it in the portal:
1. `OPPORTUNITY_SCOUT` researches demand with Claude's web search (at most 5 searches) and ranks SKUs from the owner's supplier catalogue.
2. `services/profitRules.js` sets the price: 20-30% margin (target 25%) after product cost, shipping and payment fees, before ads and returns.
3. `ARABIC_COPYWRITER` writes the page, video script and caption.
4. By mode: `review` (default) waits for the owner, `draft` adds the product hidden, `publish` makes it live, `auto` also removes every wait
   for the owner: regulated, held or over-claiming products are rejected, the CEO's store actions run at once, and only a store that passes its
   check is used (the chosen ones first, then any other).

Code, not the model, decides prices and gates. Banned goods are excluded. Perfume, cosmetics, children's goods, food, electricals and
risky claims always wait for the owner. Listing re-checks stock and margin. Re-importing the catalogue hides live products whose stock ran
out or whose margin fell below the minimum. Stock is only as fresh as the last import.

Automatic supplier (off until the owner enables it; needs `NEXUS_CJ_API_KEY`): each cycle refreshes listed CJ products, then searches CJ with
the scout's own demand phrases. It keeps single-variant products with at least 3 photos, with stock in China and a shipping method that reaches Saudi Arabia within
`maxShipDays` (12). Costs are converted at 3.75 SAR per USD. `maxProducts` (10) caps the market test. Products whose supplier data could not be
refreshed for 3 days are hidden. The feed itself never orders. CJ's quotes may not include Saudi customs or VAT.

Rounds: every 3 minutes, without an AI request or a supplier search, a round hides products that ran out or lost their margin, lists approved
products that wait, and, if the last cycle stopped because no store was ready, checks the store and starts the cycle as soon as it opens.
AI research keeps its own interval (`everyHours`: 0.05, which is 3 minutes, or 1 to 24). CJ is asked at most every two hours, because its daily points are limited. Each cycle spends from `NEXUS_AI_REMOTE_DAILY_REQUEST_LIMIT`, shared by all agents.

Automatic purchase (`services/autoBuyer.js`, off until the owner enables it): every 3 minutes it reads paid Shopify orders placed after it was
enabled, buys the CJ lines with the CJ wallet, and later writes the tracking number to Shopify. CJ steps are create, cart, confirm, bill, pay; only
the last one spends. Before paying it re-reads the order and checks the final bill against the per-order limit (150 SAR), the daily limit (500 SAR,
Riyadh day), the customer's total and the wallet. CJ's own order record is read before every step, so a restart or a lost answer never pays twice.
Suspected fraud, a missing address or phone, other currencies and unopened countries wait with a reason. No customer details are stored.
"جرّب دون دفع" walks the same steps with CJ's sandbox flag. CJ and Shopify are covered by mocked tests; run the rehearsal, then watch one real order.

Not automated: refunds, topping up the CJ wallet, posting videos to social accounts, paid ads, returns, and Zid listing.
The Salla and Shopify calls are covered by mocked tests; confirm each store with one hidden product first.
Settings and variables: see the end of `backend/.env.example`.
