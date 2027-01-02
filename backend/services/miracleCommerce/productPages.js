"use strict";
// Honest product-page drafts. No fake urgency/reviews/profit promises.
const PRODUCT_PAGES=[
  {
    "sku": "MIR-CONTENT-001",
    "title": "حزمة قوالب محتوى وقصص Miracle",
    "price": 149,
    "currency": "SAR",
    "status": "draft",
    "shopifyId": "9866337583276"
  },
  {
    "sku": "MIR-DASH-001",
    "title": "لوحة متابعة Miracle للوكلاء والأقسام",
    "price": 299,
    "currency": "SAR",
    "status": "draft",
    "shopifyId": "9866337943724"
  },
  {
    "sku": "MIR-GUIDE-001",
    "title": "دليل بناء نظام وكلاء ذكاء اصطناعي للأعمال",
    "price": 199,
    "currency": "SAR",
    "status": "draft",
    "shopifyId": "9866338173100"
  },
  {
    "sku": "MIR-STORY-001",
    "title": "حزمة مسلسلات قصيرة أصلية Miracle",
    "price": 249,
    "currency": "SAR",
    "status": "draft",
    "shopifyId": "9866338500780"
  },
  {
    "sku": "MIR-TRADE-EDU-001",
    "title": "دليل تعليمي لإدارة مخاطر التداول الآلي",
    "price": 179,
    "currency": "SAR",
    "status": "draft",
    "shopifyId": "9866338828460"
  },
  {
    "sku": "NEXUS-PRO-500",
    "title": "NexusGridAI Pro — بوت تداول AI لـ MetaTrader 5",
    "price": 500,
    "currency": "USD",
    "status": "draft",
    "shopifyId": "9866343743660"
  },
  {
    "sku": "SCOUT-HOME-002",
    "title": "منظمات مطبخ وخزين قابلة للتكديس",
    "price": 119,
    "currency": "SAR",
    "status": "draft_candidate",
    "gate": "SABER/سلامة مواد عند الحاجة"
  },
  {
    "sku": "SCOUT-DRINK-001",
    "title": "كوب عازل للحرارة 1.2 لتر بغطاء ومصاص",
    "price": 99,
    "currency": "SAR",
    "status": "draft_candidate",
    "gate": "فحص مواد ملامسة غذاء"
  },
  {
    "sku": "SCOUT-CAR-001",
    "title": "منظم مقعد وشنطة سيارة عملي",
    "price": 89,
    "currency": "SAR",
    "status": "draft_candidate",
    "gate": "مورد وشحن وإرجاع"
  },
  {
    "sku": "SCOUT-DESK-001",
    "title": "حامل جوال ومنظم كيبلات للمكتب",
    "price": 69,
    "currency": "SAR",
    "status": "draft_candidate",
    "gate": "مورد وشحن وإرجاع"
  },
  {
    "sku": "SCOUT-FIT-001",
    "title": "طقم أحزمة مقاومة للتمرين المنزلي",
    "price": 79,
    "currency": "SAR",
    "status": "draft_candidate",
    "gate": "فحص جودة وسلامة مطاط"
  },
  {
    "sku": "SCOUT-HOME-001",
    "title": "إضاءة ليلية بحساس حركة للمنزل",
    "price": 79,
    "currency": "SAR",
    "status": "draft_candidate",
    "gate": "SABER كهربائي إلزامي قبل البيع"
  },
  {
    "sku": "SCOUT-DIGI-001",
    "title": "حزمة قوالب محتوى عربية للمتاجر",
    "price": 149,
    "currency": "SAR",
    "status": "draft_candidate",
    "gate": "محتوى أصلي وترخيص واضح"
  },
  {
    "sku": "SCOUT-GIFT-001",
    "title": "طقم هدية عطر وبخور للمناسبات",
    "price": 249,
    "currency": "SAR",
    "status": "draft_candidate",
    "gate": "SFDA + مورد مرخص + شحن مواد خطرة"
  }
];
function listProductPages(){return PRODUCT_PAGES.map(p=>({...p,profitPromise:false,fakeReviews:false,fakeCountdown:false}));}
module.exports={PRODUCT_PAGES,listProductPages};
