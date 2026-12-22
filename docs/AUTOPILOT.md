# Reseller autopilot (البيع الآلي)

Daily cycle, off until the owner enables it in the portal:
1. `OPPORTUNITY_SCOUT` researches demand with Claude's web search (at most 5 searches) and ranks SKUs from the owner's supplier catalogue.
2. `services/profitRules.js` sets the price: 20-30% margin (target 25%) after product cost, shipping and payment fees, before ads and returns.
3. `ARABIC_COPYWRITER` writes the page, video script and caption.
4. By mode: `review` (default) waits for the owner, `draft` adds the product hidden, `publish` makes it live.

Code, not the model, decides prices and gates. Banned goods are excluded. Perfume, cosmetics, children's goods, food, electricals and
risky claims always wait for the owner. Listing re-checks stock and margin. Re-importing the catalogue hides live products whose stock ran
out or whose margin fell below the minimum. Stock is only as fresh as the last import.

Not automated: forwarding customer orders to the supplier, posting videos to social accounts, paid ads, returns, and Zid listing.
The Salla and Shopify calls are covered by mocked tests; confirm each store with one hidden product first.
Settings and variables: see the end of `backend/.env.example`.
