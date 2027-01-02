"use strict";
// Original digital product catalog for Miracle. Prices in SAR, no profit promises.
const PRODUCTS = [
  { sku: "MIR-CONTENT-001", name: "حزمة قوالب محتوى وقصص Miracle", priceSar: 149, type: "digital_download",
    description: "قوالب أصلية لكتابة القصص والحلقات القصيرة وخطط نشر أسبوعية، مع أمثلة تطبيقية.", delivery: "download", stock: null },
  { sku: "MIR-DASH-001", name: "لوحة متابعة Miracle للوكلاء والأقسام", priceSar: 299, type: "digital_tool",
    description: "لوحة لعرض حالة الوكلاء والأقسام والتقارير اليومية وتنبيهات المراقبة.", delivery: "license", stock: null },
  { sku: "MIR-GUIDE-001", name: "دليل بناء نظام وكلاء ذكاء اصطناعي للأعمال", priceSar: 199, type: "course_guide",
    description: "دليل عملي عربي لبناء هيكل هرمي من الرأس إلى الأقسام والأذرع مع حوكمة وموافقات.", delivery: "download", stock: null },
  { sku: "MIR-SUB-001", name: "اشتراك أدوات Miracle الشهري", priceSar: 99, type: "subscription", billing: "monthly",
    description: "وصول شهري إلى أدوات الجدولة والتحليلات والتقارير ضمن حدود الاستخدام العادل.", delivery: "account_access", stock: null },
  { sku: "MIR-STORY-001", name: "حزمة مسلسلات قصيرة أصلية للمبدعين", priceSar: 249, type: "digital_download",
    description: "هياكل حلقات وشخصيات ومشاهد أصلية قابلة للتخصيص لصناع المحتوى.", delivery: "download", stock: null },
  { sku: "MIR-TRADE-EDU-001", name: "دليل تعليمي لإدارة مخاطر التداول الآلي", priceSar: 179, type: "course_guide",
    description: "تعليم إدارة المخاطر والاختبار الورقي وبوابات الأمان. تعليمي فقط ولا يعد بأي ربح.", delivery: "download", stock: null },
];
function listProducts() { return PRODUCTS.map((p) => ({ ...p, currency: "SAR", profitPromise: false })); }
function getProduct(sku) { const p = PRODUCTS.find((x) => x.sku === sku); return p ? { ...p, currency: "SAR" } : null; }
module.exports = { PRODUCTS, listProducts, getProduct };
