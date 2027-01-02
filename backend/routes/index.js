"use strict";
/**
 * Single wiring point for all owner-only Miracle routes.
 * Cleanup 2027-01-02: previously each route file documented its own
 * app.use line and none were aggregated, so server.js wiring was easy
 * to miss or duplicate. Now:
 *   const { mountOwnerRoutes } = require("./routes");
 *   mountOwnerRoutes(app, ownerAuth);
 * Routers are required lazily so importing this manifest never pulls
 * express or service code until mounting actually happens.
 */
const OWNER_ROUTES = Object.freeze([
  { path: "/api/owner/trading-brain", module: "./ownerTradingBrain", args: "options" },
  { path: "/api/owner/miracle-marketing", module: "./ownerMiracleMarketing", args: "auth" },
  { path: "/api/owner/miracle-system", module: "./ownerMiracleSystem", args: "auth" },
  { path: "/api/owner/miracle-commerce", module: "./ownerMiracleCommerce", args: "auth" },
  { path: "/api/owner/live-sales", module: "./ownerLiveSales", args: "auth" },
  { path: "/api/owner/product-scout", module: "./ownerProductScout", args: "auth" },
  { path: "/api/owner/international", module: "./ownerInternational", args: "auth" },
  { path: "/api/owner/miracle-operations", module: "./ownerMiracleOperations", args: "auth" },
  { path: "/api/owner/miracle-global-marketing", module: "./ownerMiracleGlobalMarketing", args: "auth" },
  { path: "/api/owner/auto-commerce", module: "./ownerAutoCommerce", args: "auth" },
  { path: "/api/owner/minute-radar", module: "./ownerMinuteRadar", args: "auth" },
  { path: "/api/owner/languages", module: "./ownerLanguages", args: "auth" },
  { path: "/api/owner/dropshipping", module: "./ownerDropshipping", args: "auth" },
  { path: "/api/owner/global-marketing", module: "./ownerGlobalMarketing", args: "auth" },
  { path: "/api/owner/market-opportunities", module: "./ownerMarketOpportunities", args: "auth" },
]);

function mountOwnerRoutes(app, ownerAuth, { only, load = require } = {}) {
  if (!app || typeof app.use !== "function") throw new TypeError("express app with use() required");
  if (typeof ownerAuth !== "function") throw new TypeError("ownerAuth middleware required");
  const mounted = [];
  for (const route of OWNER_ROUTES) {
    if (only && !only.includes(route.path)) continue;
    const factory = load(route.module);
    const router = route.args === "options" ? factory({ auth: ownerAuth }) : factory(ownerAuth);
    app.use(route.path, router);
    mounted.push(route.path);
  }
  return mounted;
}

module.exports = { OWNER_ROUTES, mountOwnerRoutes };
