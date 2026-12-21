# MIRACLE Store Studio (Gulf and Africa)

The trading desk was removed. NEXUS PAY AI now focuses on AI-built e-commerce for the Gulf and Africa.

## Live View (home tab)
- Animated 3D globe (three.js, vendored under public/owner/vendor, MIT) centred on Africa and the Gulf: glowing atmosphere, starfield, orbit ring, drag to rotate; each real order flies as an arc from Riyadh to its city and lands with a pulse. Without WebGL it falls back to a 2D dotted globe; reduced-motion users get a still globe.
- Today's sales (Riyadh day), orders, average order, connected stores, sales in the last minute, latest orders.
- Data source: Shopify `orders/create` webhook at `POST /api/webhooks/shopify/orders`, verified with `X-Shopify-Hmac-Sha256`
  against `NEXUS_SHOPIFY_WEBHOOK_SECRET`. Only shop, amount, currency, time, city, country and coordinates are stored;
  no names, emails or street addresses. Test orders are ignored.
- "عرض توضيحي" shows synthetic orders with an on-screen label; demo numbers are never stored.

### Salla and Zid
- Salla `order.created` → `POST /api/webhooks/salla/orders`. Signature strategy: hex HMAC-SHA256 of the raw body with
  `NEXUS_SALLA_WEBHOOK_SECRET` in `X-Salla-Signature`; token strategy: `Authorization` must match the same secret.
- Zid `order.create` → `POST /api/webhooks/zid/orders`; the `Authorization` header (raw, Bearer or Basic) must match
  `NEXUS_ZID_WEBHOOK_TOKEN`.
- Both platforms attach webhooks to a partner app (Salla Partners, Zid Partner Dashboard). Payload fields are read
  tolerantly (several known paths); confirm with the first real test order.

## Store analyzer (Store Studio tab)
- `POST /api/owner/store-studio/analyze { url, market, rate? }` fetches the public page (SSRF-guarded: public IPs only,
  pinned DNS, 3 redirects, 10 s, 3 MB) and, for Shopify product pages, `/products/<handle>.js`.
- Extracts structure only: platform, product price/discount, declared rating, section headings, conversion signals,
  payment methods and ad pixels. It does not copy text or images into the blueprint.
- Blueprint per market (SA, AE, KW, QA, BH, OM, EG, MA, NG, KE, ZA): local price (pegged currencies or owner rate),
  VAT, payment methods to add, RTL need, section order, and honesty checks (real countdowns, real stock, real reference
  prices, verified reviews only).
- "أرسل التحليل إلى الوكلاء" queues a task for `STORE_STRATEGIST`.

## Agents
Store studio engine: STORE_STRATEGIST, STORE_STRUCTURE_ANALYST, OFFER_PRICING_ANALYST, ARABIC_COPYWRITER,
MENA_LOCALIZATION, ADS_CREATIVE_STRATEGIST, CONVERSION_AUDITOR, COMMERCE_COMPLIANCE_REVIEWER (private).
University track `commerce`: store_teardown, offer_design, arabic_product_copy, mena_payments_logistics,
honest_conversion, commerce_capstone.

## Next
Salla and Zid order webhooks, store builder (generate the original page), merchant accounts (subscription).

## Marketing team
Engine `marketing_team`: MARKETING (head), CAMPAIGN_PLANNER, CONTENT_CREATOR, BRAND_GUARDIAN, COMPETITIVE_ANALYST,
EMAIL_MARKETER, SEO_SPECIALIST, PERFORMANCE_ANALYST. Their prompts include playbooks from `backend/agents/playbooks/`,
condensed and adapted for the Gulf from Anthropic's marketing plugin (knowledge-work-plugins, Apache-2.0); the original
skills are in `.claude/skills/`. The Store Studio tab has a "فريق التسويق" form that queues a task for one agent.
Agents draft only; nothing is published, sent or spent without the owner.

## Production (persistent) launch
`railway.json` builds `Dockerfile.production`, which starts `production/boot.js`: owner, customer and queue SQLite stores
live on the Railway volume at `/railway-data` and survive restarts and redeploys; online SQLite backups (integrity-checked,
28 kept) run at start and every 6 hours into `/railway-data/backups`; the service exits for a restart if the database stops
answering. First start creates empty stores (no synthetic data). The owner registers once with `OWNER_SETUP_TOKEN`
(Railway variable, 32+ characters, removed afterwards), then links an authenticator app.

## Agents on the cloud model and the daily income-opportunity search
- Set in Railway: `NEXUS_AI_REMOTE_ENABLED=true`, `NEXUS_AI_REMOTE_DAILY_REQUEST_LIMIT` (cap per day; 0 blocks all),
  `NEXUS_AI_ANTHROPIC_URL=https://api.anthropic.com/v1/messages`, `NEXUS_AI_ANTHROPIC_MODEL`, `NEXUS_AI_ANTHROPIC_API_KEY`
  and `NEXUS_AI_AUTOMATION_PROVIDER=anthropic` so automatic work (daily brief, opportunity hunter, university) uses it.
- Agents marked private stay on the local model; the cloud model is used only by agents that allow it.
- `OPPORTUNITY_SCOUT` writes the daily income-opportunity brief (Arabic) once a day when automatic growth is on in the portal.
  Its evidence is compact and non-personal: counts of own store analyses by market and platform (30 days), own order totals by
  currency and country (7 days), configured market facts (currency, VAT, payment methods) and World Bank indicators.
- Everything is advisory: no spending, publishing, outreach or transfers; ideas are hypotheses with a zero-cost test.

## Agents on the Live View (December 2026)
The separate "agents world" tab and the agent university (owner tab, routes, lessons and the customer university network
UI) were removed. The 25 MIRACLE agents now live on the Live View in five teams: command (Riyadh), store studio (Dubai),
marketing (Cairo), sales (Jeddah) and markets/opportunities (Nairobi). They orbit their city on the 3D globe and on a
Middle East dot map (`mena-land.js`, Natural Earth via world-atlas). Colours show real queue status (ready, waiting,
working, done, stalled, paused); working agents send a courier to command. Clicking an agent opens its card: role, status,
latest result and a box to give it a task (sent to the connected model; drafts only). The toolbar runs all agents, tests
the model connection and starts the opportunity scout. `routes/universityNetwork.js` stays only for customer DB migrations.
