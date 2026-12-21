---
name: nexus-ai-design
description: Design or restyle any NEXUS PAY AI screen (owner portal, Live View, store studio, customer portal, landing site) so it looks and works like a professional AI commerce product for the Gulf and Africa. Use for new pages, sections, components, dashboards, redesigns, or design reviews of NEXUS UI.
---

# NEXUS AI design system

NEXUS PAY AI is an Arabic-first AI commerce platform for the Gulf and Africa: it analyses winning stores, builds original stores, and shows live sales. Every screen should feel like a professional AI command product: calm, dark, precise, data-dense, and honest. Real sales only; demo data is always labelled.

## 1. Before designing

1. Read the screen's HTML, CSS and JS first (`backend/public/<area>/`). Keep ids and data hooks that scripts use.
2. Name the user's job on this screen in one sentence (e.g. "see whether the agents agree on gold right now"). The most important answer to that job goes top-start, largest.
3. List every state the screen has: empty, loading, success, error, signed out, demo data, live data, vetoed, insufficient sample.

## 2. Visual language

**Theme:** dark "command center" for owner and trading screens; the same tokens in light mode for customer and document-like pages. Never mix both on one screen.

**Tokens** (define once in `:root`, reuse everywhere; light values in brackets):

| token | dark | light | use |
|---|---|---|---|
| `--bg` | `#14100c` (espresso) | `#f7f3ee` (ivory) | page |
| `--surface` | `#211a13` | `#ffffff` | panels, cards |
| `--surface-2` | `#2b231a` | `#f2ece4` | raised or nested |
| `--line` | `#4f4232` | `#ddd2c4` | borders, grid |
| `--ink` | `#f9f3ec` | `#211a14` | body text |
| `--muted` | `#c0b19f` | `#6b5d4f` | labels, captions |
| `--accent` | `#d2aa79` (champagne) | `#7a5530` (bronze) | primary action, AI/agents |
| `--gold` | `#e8c48a` | `#9a6a20` | money amounts, highlights (sparingly) |
| `--up` | `#d9b27a` | `#7a5a2a` | increase (always with a + sign and text) |
| `--down` | `#e0937e` (clay) | `#a2482f` | decrease, errors |
| `--warn` | `#e5b45f` | `#8d5f12` | caution, demo data |
| `--plum` | `#b48aa0` | `#6e4660` | secondary data series |

2027 palette: warm "quiet luxury" (espresso, ivory, champagne, clay, plum). No blue and no green anywhere: recolour any
blue/cyan/green value into this family. Rules: one accent per screen; up/down use sign and text, not colour alone; gold only for money amounts; status always has a text label, never colour alone.

**Type:** Arabic-first sans: `"IBM Plex Sans Arabic", "Noto Sans Arabic", system-ui, sans-serif` (self-host fonts under `public/owner/vendor/fonts` or rely on the stack; no external CDNs). Titles 1.6-2.6rem, weight 700, line-height 1.15. Body 1rem/1.6. Labels .75-.85rem in `--muted`. Never below .72rem. All numbers: `font-variant-numeric: tabular-nums`; prices, P&L and percentages in `direction: ltr` inside RTL text.

**Shape and depth:** radius .6rem (controls), .9rem (panels), 1.1rem (hero stages). Panels: `--surface` with a 1px `--line` border. Glass HUD only over 3D scenes: `background: linear-gradient(160deg, #0f1d40d9, #070e24e6); backdrop-filter: blur(10px)`. One soft shadow level; no stacked shadows.

**Layout:** RTL with logical properties only (`inset-inline-start`, `margin-inline-end`, `padding-inline`), never left/right. Content max 1400px. Grids with `minmax(0, 1fr)` so nothing widens a 360px screen. Tables in an `overflow-x: auto` wrapper; key figures above tables, not inside them.

## 3. Components (reuse before inventing)

- **Command header:** title, one-line purpose, live status chip (demo / live / paper).
- **Stat tile:** label (muted, small) over value (large, tabular); optional delta coloured `--up`/`--down` with a sign.
- **Decision panel:** the agents' verdict in words first ("قراءة إيجابية من أغلب الوكلاء"), then a -100..+100 gauge, agreement %, confidence, and the invalidation level.
- **Agent card / node:** Arabic name, role in Latin indicator terms (e.g. "MACD · RSI"), state colour + text, reasons on hover and tap. Pending agents dashed and dimmed, labelled "قيد البناء".
- **Verdict badge:** promising (good), marginal (warn), losing (bad), insufficient sample / baseline (muted). Pill shape, text always present.
- **Probability bars:** HMM regime probabilities; top regime highlighted in `--gold`, filled from the inline start.
- **Equity chart:** SVG polylines sized from `clientWidth`; the team account thick, buy-and-hold dashed as the reference, starting balance as a faint line, other agents thin at 55% opacity; legend in clear space, no overlaps.
- **Data table:** right-aligned headers in `--muted`, 1px row lines, tabular numbers, profit/loss coloured with a sign, baseline row italic.
- **Forms:** labels above fields, 44px targets, 16px input text, visible focus ring `2px solid var(--accent)`, primary button gradient `--accent → --up`, secondary buttons outlined.

## 4. AI and trading honesty (non-negotiable)

- Label demo, synthetic and paper data on the screen where the number appears ("بيانات تجريبية مولّدة — ليست سوقاً حقيقياً").
- Show results after fees and slippage, next to buy-and-hold, with sample size and maximum drawdown. Never show a profit figure alone.
- Show confidence and what would prove the agents wrong; "no trade" is a first-class state, not an error.
- A risk-manager veto is shown prominently in `--warn` with its reason.
- No "guaranteed", "AI knows", or hype numbers. Disclaimer line in small muted text near results.

## 5. 3D and motion

- Also use the repo skills `impeccable`, `emil-design-eng` (motion), `design-taste-frontend` and `/taste <url>` (needs Playwright MCP from `.mcp.json`); Figma MCP is in `.mcp.json` too.
- three.js is vendored in `public/owner/vendor` (no CDN; the CSP allows only same-origin scripts). ES modules, no inline scripts.
- 3D supports the data, never replaces it: every 3D state is also in the HUD as text.
- Pause rendering when off-screen or the tab is hidden; cap pixel ratio at 2; dispose geometries when redrawing.
- WebGL failure: hide the canvas, keep panels working, say so in one line.
- `prefers-reduced-motion`: no auto-rotate, pulses or transitions.
- Mobile (<760px): canvas on top (~400px), panels stacked below, labels hidden in favour of tap tooltips.

## 5b. Charts with D3

- For charts beyond a simple line (candlesticks, equity curves with drawdown shading, regime timelines, agent-agreement heatmaps, correlation matrices), use D3 v7. Vendor the ES module build into `public/owner/vendor/d3.v7.min.js` with its ISC license; never load it from a CDN.
- Pattern: one module per chart (`charts/<name>.js`) exporting `draw(svg, data)`; size from `svg.clientWidth` and redraw from a `ResizeObserver`.
- Scales: `scaleTime` for candles, `scaleLinear` with `.nice()` for prices; RTL page but time still flows left-to-right inside the chart (`direction: ltr` on the svg).
- Colour from the tokens above (`--up`, `--down`, `--gold`, `--regime`); axes and grid in `--line` and `--muted`; tooltips as HTML with `textContent`.
- Regime timeline: a thin band under the price chart, one colour per HMM regime, opacity = confidence; candles where confidence is under 80% drawn hatched or faded.
- Keep a text equivalent for every chart (caption with the main finding, and the table or numbers it shows).

## 6. Engineering rules

- Data from APIs is text: `textContent` / `replaceChildren`, never `innerHTML` with server or user data.
- Keep scripts in their own files under the area folder; styles in the area CSS; no new frameworks.
- Session-bound UI clears itself on sign-out (`window.<feature>UI.clear()` called from `portal.js` `clearSession`).
- Run `npm test` in `backend/` after any change.

## 7. Check before you finish

1. Screenshot at 1400×900 and 390×844 (headless Chrome with SwiftShader for WebGL) and look at both.
2. No horizontal scroll at 390px; tables scroll inside their wrapper.
3. Every state from step 1.3 renders with real words.
4. Contrast: body text ≥ 4.5:1, large numbers ≥ 3:1 against their surface.
5. Keyboard: tab order follows reading order (RTL), focus visible, every control has a label.
6. Console free of errors on load and after the main action.
