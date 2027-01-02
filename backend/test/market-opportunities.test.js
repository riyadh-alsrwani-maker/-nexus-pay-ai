"use strict";
const test=require("node:test"); const assert=require("node:assert/strict");
const {rankedMarkets,profitScenarios,plan24h,plan30d,scoreMarket}=require("../services/miracleCommerce/marketOpportunities");
test("markets ranked with gates and disclaimer",()=>{
  const m=rankedMarkets(); assert.ok(m.length>=10);
  assert.ok(m[0].score>=m[1].score);
  assert.ok(m.every(x=>x.disclaimerAr.includes("لا ضمان")));
  assert.ok(m.filter(x=>x.type==="dropshipping").every(x=>x.marginPct>=10&&x.marginPct<=15));
});
test("profit scenarios and plans",()=>{
  const s=profitScenarios(); assert.equal(s.find(x=>x.id==="mql5-rent-3m").netBeforeTax,400);
  assert.equal(plan24h().length,5); assert.equal(plan30d().length,4);
  assert.equal(scoreMarket({type:"dropshipping",marginPct:20,demand:5,competition:5,fees:5,taxEase:5,shippingEase:5,complianceEase:5,readiness:5}).launchable,false);
});
