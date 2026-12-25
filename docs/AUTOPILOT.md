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
refreshed for 3 days are hidden. The feed is read-only and never orders. CJ's quotes may not include Saudi customs or VAT.

Not automated: forwarding customer orders to the supplier, posting videos to social accounts, paid ads, returns, and Zid listing.
The Salla and Shopify calls are covered by mocked tests; confirm each store with one hidden product first.
Settings and variables: see the end of `backend/.env.example`.
