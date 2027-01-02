"use strict";
/**
 * Market opportunity scoring for Miracle.
 * Scores are planning hypotheses, not profit guarantees. A market is only
 * launchable when legal/compliance gates pass and unit economics keep our
 * dropshipping share inside 10-15% (own digital products/bot exempt from cap).
 */
const MARKETS = Object.freeze([
  { id:"sa-digital-salla", nameAr:"السعودية — منتجات رقمية عبر سلة", channel:"Salla", type:"digital", countries:["SA"], languages:["ar"], demand:9, competition:6, fees:7, taxEase:7, shippingEase:10, complianceEase:8, readiness:7, marginPct:70, notesAr:"لا شحن، دفع محلي، فاتورة إلكترونية عند التسجيل الضريبي." },
  { id:"sa-dropship", nameAr:"السعودية — دروبشيبينغ منظمات ومنزل", channel:"Salla/Zid/Shopify", type:"dropshipping", countries:["SA"], languages:["ar"], demand:9, competition:8, fees:6, taxEase:7, shippingEase:6, complianceEase:7, readiness:6, marginPct:12.5, notesAr:"مورد موثق وعينة وشحن متتبع وإرجاع قبل البيع." },
  { id:"gulf-digital", nameAr:"الخليج — رقمي وخدمات وكلاء", channel:"Shopify/Salla", type:"digital", countries:["AE","KW","QA","BH","OM"], languages:["ar","en"], demand:8, competition:6, fees:7, taxEase:6, shippingEase:10, complianceEase:7, readiness:6, marginPct:65, notesAr:"ضريبة/جمارك تختلف لكل دولة؛ تحقق قبل الإطلاق." },
  { id:"mql5-bot-global", nameAr:"عالمي — بوت NexusGridAI Pro في MQL5 Market", channel:"MQL5 Market", type:"bot", countries:["GLOBAL"], languages:["en","ar","es","zh","fr","de"], demand:8, competition:9, fees:5, taxEase:8, shippingEase:10, complianceEase:6, readiness:6, marginPct:80, notesAr:"عمولة منصة20%، إيجار30$/شهر و500$/3أشهر، إثبات هوية بائع وفحص آلي." },
  { id:"b2b-agent-services", nameAr:"السعودية والخليج — خدمة إعداد وكلاء لمتاجر", channel:"Direct/Shopify", type:"service", countries:["SA","AE","KW","QA"], languages:["ar","en"], demand:8, competition:5, fees:8, taxEase:7, shippingEase:10, complianceEase:8, readiness:7, marginPct:60, notesAr:"999 ريال إعداد؛ عقد ونطاق عمل ودعم محدد." },
  { id:"eu-dropship", nameAr:"أوروبا — دروبشيبينغ بمورد داخل الاتحاد", channel:"Shopify", type:"dropshipping", countries:["DE","FR","NL","ES","IT"], languages:["de","fr","nl","es","it","en"], demand:9, competition:9, fees:5, taxEase:4, shippingEase:7, complianceEase:4, readiness:4, marginPct:12.5, notesAr:"OSS/IOSS وVAT وسلامة منتج وGDPR وإرجاع أوروبي." },
  { id:"us-digital", nameAr:"أمريكا — منتجات رقمية ومحتوى إنجليزي", channel:"Shopify", type:"digital", countries:["US"], languages:["en","es"], demand:10, competition:10, fees:6, taxEase:5, shippingEase:10, complianceEase:6, readiness:5, marginPct:65, notesAr:"ضرائب مبيعات ولايات وإعلانات مكلفة؛ ابدأ عضوياً." },
  { id:"uk-digital", nameAr:"بريطانيا — رقمي وخدمات", channel:"Shopify", type:"digital", countries:["GB"], languages:["en"], demand:8, competition:8, fees:6, taxEase:6, shippingEase:10, complianceEase:7, readiness:5, marginPct:65, notesAr:"VAT للخدمات الرقمية للمستهلك يحتاج تحققاً." },
  { id:"asia-content", nameAr:"الهند وجنوب شرق آسيا — محتوى وقوالب", channel:"Shopify/Social", type:"digital", countries:["IN","ID","MY","SG"], languages:["hi","id","en"], demand:9, competition:8, fees:7, taxEase:5, shippingEase:10, complianceEase:6, readiness:5, marginPct:55, notesAr:"أسعار محلية منخفضة وحجم كبير؛ توطين حقيقي." },
  { id:"latam-digital", nameAr:"أمريكا اللاتينية — رقمي إسباني/برتغالي", channel:"Shopify/Social", type:"digital", countries:["MX","BR","CO","CL"], languages:["es","pt"], demand:8, competition:7, fees:6, taxEase:5, shippingEase:10, complianceEase:6, readiness:5, marginPct:55, notesAr:"دفع محلي وضرائب رقمية تختلف؛ تحقق قبل البيع." },
  { id:"jp-kr-niche", nameAr:"اليابان وكوريا — رقمي متخصص", channel:"Shopify/Social", type:"digital", countries:["JP","KR"], languages:["ja","ko"], demand:7, competition:7, fees:6, taxEase:5, shippingEase:10, complianceEase:6, readiness:4, marginPct:60, notesAr:"جودة ترجمة عالية وتوقعات دعم مرتفعة." },
  { id:"content-subscription", nameAr:"عالمي — اشتراك محتوى وقصص أصلية", channel:"Shopify/Social", type:"subscription", countries:["GLOBAL"], languages:["ar","en","es","zh","fr","de","pt","hi","ja","ko","tr","id"], demand:7, competition:9, fees:6, taxEase:5, shippingEase:10, complianceEase:7, readiness:5, marginPct:60, notesAr:"محتوى أصلي فقط؛ إلغاء واسترداد واضحان." },
]);

function clamp10(v){ return Math.max(0, Math.min(10, Number(v)||0)); }
function marginFit(m){
  if(m.type==="dropshipping") return (m.marginPct>=10 && m.marginPct<=15) ? 10 : 0;
  return m.marginPct>=10 ? 9 : 4;
}
function scoreMarket(m){
  const parts={
    demand:clamp10(m.demand)*2.2,
    lowCompetition:(10-clamp10(m.competition))*1.2,
    fees:clamp10(m.fees)*1.1,
    tax:clamp10(m.taxEase)*1.0,
    shipping:clamp10(m.shippingEase)*1.0,
    compliance:clamp10(m.complianceEase)*1.2,
    readiness:clamp10(m.readiness)*1.3,
    margin:marginFit(m)*1.0,
  };
  const score=Math.round(Object.values(parts).reduce((a,b)=>a+b,0));
  const gates=[];
  if(m.type==="dropshipping" && !(m.marginPct>=10&&m.marginPct<=15)) gates.push("margin_outside_10_15");
  if(m.complianceEase<5) gates.push("compliance_review_required");
  if(m.readiness<5) gates.push("readiness_low");
  return {...m, score, parts, gates, launchable:gates.length===0,
    disclaimerAr:"درجة تخطيط فقط، لا ضمان مبيعات أو أرباح."};
}
function rankedMarkets(){ return MARKETS.map(scoreMarket).sort((a,b)=>b.score-a.score); }
function profitScenarios(){
  return [
    {id:"mql5-rent-3m", labelAr:"بوت MQL5 اشتراك3أشهر", price:500, platformFeePct:20, netBeforeTax:400, currency:"USD", noteAr:"قبل ضريبة وسحب؛ بلا ضمان بيع."},
    {id:"mql5-rent-1m", labelAr:"بوت MQL5 شهر", price:30, platformFeePct:20, netBeforeTax:24, currency:"USD", noteAr:"بديل التجربة داخل السوق."},
    {id:"dropship-example", labelAr:"دروبشيبينغ مثال", price:130.89, ourSharePct:11.5, ourShare:15.05, currency:"SAR", noteAr:"بعد تكاليف مفترضة؛ يعاد حسابه بعرض مورد حقيقي."},
    {id:"digital-template", labelAr:"قوالب رقمية", price:149, currency:"SAR", noteAr:"هامش مرتفع بلا شحن بعد رسوم دفع/منصة وضريبة."},
    {id:"agent-service", labelAr:"إعداد وكلاء لمتجر", price:999, currency:"SAR", noteAr:"خدمة بعقد ونطاق محدد."},
  ];
}
function plan24h(){
  return [
    "إرفاق ملفات Shopify الستة والتحقق ثم نشر المكتمل فقط",
    "إكمال إثبات هوية بائع MQL5 ورفع نسخة السوق للفحص",
    "اختيار 10 منتجات دروبشيبينغ وطلب عروض موردين وعينات",
    "محتوى Instagram ضمن الحد اليومي ومسودات باقي القنوات",
    "قياس زيارات/تحويل/استرداد وهامش بعد التكاليف",
  ];
}
function plan30d(){
  return [
    {days:"1-7", focusAr:"إطلاق رقمي سعودي وبوت MQL5 وعينات دروبشيبينغ"},
    {days:"8-14", focusAr:"خليج وخدمة وكلاء B2B ومحتوى12لغة"},
    {days:"15-21", focusAr:"اختبار أوروبا/أمريكا رقمياً بلا إعلانات كبيرة"},
    {days:"22-30", focusAr:"توسيع الرابح فقط وإيقاف الخاسر وتقارير ربحية"},
  ];
}
module.exports={MARKETS,scoreMarket,rankedMarkets,profitScenarios,plan24h,plan30d};
