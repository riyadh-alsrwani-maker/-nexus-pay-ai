"use strict";
// Miracle Commerce: digital catalog, platform adapters (Salla/Zid/Shopify),
// digital inventory, orders, and accounting-linked reports. Dry-run only:
// no real publishing or payments from this package.
const { listProducts, getProduct } = require("./catalog");
const { PlatformAdapter } = require("./platforms");

function createMiracleCommerce({ accounting = null } = {}) {
  const adapters = { salla: new PlatformAdapter("salla"), zid: new PlatformAdapter("zid"), shopify: new PlatformAdapter("shopify") };
  const orders = []; let orderSeq = 0;
  return {
    mode: "dry_run", publishingEnabled: false, paymentsEnabled: false, adapters,
    catalog: listProducts,
    prepareListing(platform, sku, opts = {}) {
      const product = getProduct(sku);
      if (!product) return { ok: false, reason: "unknown_sku" };
      const adapter = adapters[platform];
      if (!adapter) return { ok: false, reason: "unknown_platform" };
      return adapter.publish(product, opts);
    },
    recordOrder({ sku, platform, quantity = 1, customerRef = "anonymous" } = {}) {
      const product = getProduct(sku);
      if (!product || !adapters[platform] || !(quantity > 0)) return { ok: false, reason: "invalid_order" };
      const totalSar = product.priceSar * quantity;
      const order = { id: `ORD-${++orderSeq}`, sku, platform, quantity, totalSar, currency: "SAR",
        customerRef, status: "recorded_dry_run", at: new Date().toISOString() };
      orders.push(order);
      if (accounting) accounting.record("income", totalSar, `commerce:${platform}`, `order ${order.id} ${sku}`);
      return { ok: true, order };
    },
    report() {
      const revenueSar = orders.reduce((s, o) => s + o.totalSar, 0);
      const byPlatform = {};
      for (const o of orders) byPlatform[o.platform] = (byPlatform[o.platform] || 0) + o.totalSar;
      return { orders: orders.length, revenueSar, byPlatform, currency: "SAR",
        platforms: Object.values(adapters).map((a) => a.status()),
        accounting: accounting ? accounting.report() : null };
    },
    status() { return { mode: this.mode, products: listProducts().length, orders: orders.length,
      platforms: Object.values(adapters).map((a) => a.status()) }; },
  };
}
const { createAutoCommerce } = require("./autoCommerce");
const { createSalesAgent } = require("./salesCycle");
module.exports = { createMiracleCommerce, createAutoCommerce, createSalesAgent, listProducts, getProduct, PlatformAdapter };
