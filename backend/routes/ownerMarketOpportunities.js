"use strict";
const express=require("express");
const {rankedMarkets,profitScenarios,plan24h,plan30d}=require("../services/miracleCommerce/marketOpportunities");
module.exports=function ownerMarketOpportunities(auth){
  const r=express.Router(); r.use(auth);
  r.get("/",(req,res)=>res.json({markets:rankedMarkets(),scenarios:profitScenarios(),plan24h:plan24h(),plan30d:plan30d(),disclaimerAr:"لا ضمان أرباح."}));
  return r;
};
