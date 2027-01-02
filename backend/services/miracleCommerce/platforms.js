"use strict";
// Platform adapters: Salla, Zid, Shopify. Dry-run only in this package:
// real publishing requires a connected store, owner approval, and the
// platform's official API/app credentials supplied by the owner at runtime
// (never stored in this repository).
const PLATFORMS = {
  salla: { id: "salla", name: "سلة Salla", connector: "custom_api", connected: false, dailyPublishLimit: 20 },
  zid: { id: "zid", name: "زد Zid", connector: "custom_api", connected: false, dailyPublishLimit: 20 },
  shopify: { id: "shopify", name: "Shopify", connector: "muse_connector", connected: false, dailyPublishLimit: 50 },
};
class PlatformAdapter {
  constructor(platform) {
    const p = PLATFORMS[platform];
    if (!p) throw new Error("unknown_platform");
    Object.assign(this, p);
    this.mode = "dry_run"; this.publishedToday = 0; this.audit = [];
  }
  toPlatformPayload(product) {
    // Neutral payload; each platform's official API mapping happens at
    // connection time against its current documented schema.
    return { sku: product.sku, title: product.name, description: product.description,
      price: product.priceSar, currency: "SAR", type: product.type, status: "draft" };
  }
  publish(product, { ownerApproved = false } = {}) {
    const entry = { platform: this.id, sku: product.sku, at: new Date().toISOString() };
    if (!ownerApproved) { entry.result = "blocked_owner_approval_required"; this.audit.push(entry); return { ok: false, ...entry }; }
    if (this.publishedToday >= this.dailyPublishLimit) { entry.result = "blocked_rate_limit"; this.audit.push(entry); return { ok: false, ...entry }; }
    // Even with approval, this package never calls a real store API.
    this.publishedToday += 1;
    entry.result = "dry_run_draft_prepared"; entry.payload = this.toPlatformPayload(product);
    this.audit.push(entry);
    return { ok: true, dryRun: true, ...entry };
  }
  status() { return { id: this.id, name: this.name, connector: this.connector, connected: this.connected,
    mode: this.mode, publishedToday: this.publishedToday, dailyPublishLimit: this.dailyPublishLimit }; }
}
module.exports = { PLATFORMS, PlatformAdapter };
