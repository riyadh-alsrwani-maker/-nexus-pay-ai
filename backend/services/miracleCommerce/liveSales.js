"use strict";
// Live Sales Command Center: aggregates orders across Salla/Zid/Shopify.
// Dry-run adapters until owner connects real stores; demo data is always
// labelled DEMO and never presented as real sales.
const PLATFORMS = ["salla", "zid", "shopify"];
class LiveSalesCenter {
  constructor({ accounting = null, connected = {} } = {}) {
    this.accounting = accounting;
    this.connected = { salla: !!connected.salla, zid: !!connected.zid, shopify: !!connected.shopify };
    this.orders = []; this.alerts = []; this.seq = 0;
  }
  ingest(order = {}) {
    const { platform, totalSar, sku = "unknown", city = null, country = null, currency = "SAR", market = country, lat = null, lng = null, at = Date.now(), demo = false } = order;
    if (!PLATFORMS.includes(platform) || !(totalSar > 0)) return { ok: false, reason: "invalid_order" };
    if (!demo && !this.connected[platform]) return { ok: false, reason: "platform_not_connected" };
    const rec = { id: `LS-${++this.seq}`, platform, totalSar, sku, city, country, currency, market, lat, lng, at, demo: !!demo,
      label: demo ? "DEMO" : "LIVE" };
    this.orders.push(rec);
    if (this.accounting && !demo) this.accounting.record("income", totalSar, `live-sales:${platform}`, `order ${rec.id}`);
    if (totalSar >= 1000) this.alerts.push({ type: "large_order", orderId: rec.id, totalSar, demo: rec.demo, at });
    return { ok: true, order: rec };
  }
  seedDemo(now = Date.now()) {
    const cities = [["الرياض","SA",24.71,46.67],["جدة","SA",21.49,39.19],["دبي","AE",25.20,55.27],["الكويت","KW",29.38,47.99],["الدوحة","QA",25.29,51.53],["لندن","GB",51.51,-0.13],["برلين","DE",52.52,13.40],["باريس","FR",48.85,2.35]];
    const skus = ["MIR-CONTENT-149","MIR-DASH-299","MIR-GUIDE-199","MIR-SUB-99","MIR-SERIES-249"];
    const amounts = [149,299,199,99,249,149,299,99,199,249,149,99];
    amounts.forEach((a,i)=>{ const c=cities[i%cities.length];
      this.ingest({platform:PLATFORMS[i%3],totalSar:a,sku:skus[i%skus.length],city:c[0],country:c[1],lat:c[2],lng:c[3],at:now-(amounts.length-i)*45000,demo:true}); });
    return this.snapshot(now);
  }
  snapshot(now = Date.now()) {
    const dayStart = new Date(now); dayStart.setHours(0,0,0,0);
    const today = this.orders.filter(o=>o.at>=dayStart.getTime());
    const lastMinute = this.orders.filter(o=>o.at>now-60000);
    const sum = (arr)=>arr.reduce((s,o)=>s+o.totalSar,0);
    const byPlatform = {}; const byCountry = {};
    for (const p of PLATFORMS) { const arr=today.filter(o=>o.platform===p);
      byPlatform[p]={connected:this.connected[p],orders:arr.length,salesSar:sum(arr)}; }
    for (const o of today) if (o.country) byCountry[o.country]=(byCountry[o.country]||0)+o.totalSar;
    const byCurrency = {}; const byMarket = {};
    for (const o of today) { byCurrency[o.currency||"SAR"]=(byCurrency[o.currency||"SAR"]||0)+o.totalSar;
      if (o.market) byMarket[o.market]=(byMarket[o.market]||0)+o.totalSar; }
    const demoMode = today.length>0 && today.every(o=>o.demo);
    return { mode: demoMode ? "DEMO" : (today.some(o=>!o.demo) ? "LIVE" : "EMPTY"),
      disclaimer: demoMode ? "بيانات تجريبية DEMO ليست مبيعات حقيقية" : null,
      currency:"SAR", storesConnected:Object.values(this.connected).filter(Boolean).length, storesTotal:3,
      todaySalesSar:sum(today), todayOrders:today.length,
      avgOrderSar: today.length ? Math.round(sum(today)/today.length*100)/100 : 0,
      lastMinuteOrders:lastMinute.length, lastMinuteSalesSar:sum(lastMinute),
      byPlatform, byCountry, byCurrency, byMarket,
      locations: today.filter(o=>o.lat!=null).map(o=>({city:o.city,country:o.country,lat:o.lat,lng:o.lng,totalSar:o.totalSar,demo:o.demo})),
      recentOrders:[...this.orders].sort((a,b)=>b.at-a.at).slice(0,20),
      alerts:this.alerts.slice(-20),
      accounting: this.accounting ? this.accounting.report() : null };
  }
}
module.exports = { LiveSalesCenter, PLATFORMS };
