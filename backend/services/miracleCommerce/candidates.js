"use strict";
// Candidate products for testing in Saudi/Gulf stores (Salla, Zid, Shopify).
// Evidence distinguishes documented demand signals from test ideas.
// All items are Draft: no inventory purchase, no real publishing, no profit
// promises. Prices are test hypotheses in SAR to validate, not guarantees.
const CANDIDATES = [
  { sku: "SCOUT-HOME-001", name: "إضاءة ليلية بحساس حركة للمنزل", category: "home_smart",
    priceSar: 79, costHypothesisSar: 28, type: "physical", status: "draft",
    evidence: "documented_signal", evidenceNote: "أضواء حساس الحركة فئة صاعدة 2026 في السعودية والإمارات وفق تقارير سوق؛ يحتاج تحقق مطابقة كهربائية SABER قبل أي بيع.",
    demand: 5, competition: 3, margin: 4, shippingEase: 4, risk: 3, approvals: ["SABER_electrical_check"] },
  { sku: "SCOUT-HOME-002", name: "منظمات مطبخ وخزين قابلة للتكديس", category: "home_kitchen",
    priceSar: 119, costHypothesisSar: 42, type: "physical", status: "draft",
    evidence: "documented_signal", evidenceNote: "المنزل والمطبخ من أعلى الفئات تقييماً للبائع الجديد و14% من مبيعات سلة؛ منتج تنظيم عام دون علامات مقلدة.",
    demand: 4, competition: 3, margin: 4, shippingEase: 3, risk: 1, approvals: [] },
  { sku: "SCOUT-DRINK-001", name: "كوب عازل للحرارة 1.2 لتر بغطاء ومصاص", category: "drinkware_heat",
    priceSar: 99, costHypothesisSar: 35, type: "physical", status: "draft",
    evidence: "documented_signal", evidenceNote: "أدوات الشرب المناسبة للحر طلبها قوي في الخليج؛ نسخة عامة دون أي علامة تجارية مقلدة.",
    demand: 5, competition: 4, margin: 4, shippingEase: 4, risk: 1, approvals: ["food_contact_material_check"] },
  { sku: "SCOUT-CAR-001", name: "منظم مقعد وشنطة سيارة عملي", category: "car_accessories",
    priceSar: 89, costHypothesisSar: 30, type: "physical", status: "draft",
    evidence: "documented_signal", evidenceNote: "إكسسوارات السيارات فئة جيدة للبائع الجديد ومنافستها أقل؛ منتج غير كهربائي.",
    demand: 3, competition: 2, margin: 4, shippingEase: 4, risk: 1, approvals: [] },
  { sku: "SCOUT-DESK-001", name: "حامل جوال ومنظم كيبلات للمكتب", category: "electronics_accessories",
    priceSar: 69, costHypothesisSar: 22, type: "physical", status: "draft",
    evidence: "documented_signal", evidenceNote: "الإلكترونيات أكبر فئة إيراداً؛ الإكسسوارات غير اللاسلكية مدخل أخف من الأجهزة نفسها.",
    demand: 5, competition: 4, margin: 3, shippingEase: 5, risk: 1, approvals: [] },
  { sku: "SCOUT-FIT-001", name: "طقم أحزمة مقاومة للتمرين المنزلي", category: "health_fitness",
    priceSar: 79, costHypothesisSar: 25, type: "physical", status: "draft",
    evidence: "documented_signal", evidenceNote: "الصحة واللياقة نحو 15-16% من مبيعات سلة؛ منتج رياضي عام دون ادعاءات طبية أو علاجية.",
    demand: 4, competition: 3, margin: 4, shippingEase: 5, risk: 1, approvals: [] },
  { sku: "SCOUT-DIGI-001", name: "حزمة قوالب محتوى عربية للمتاجر", category: "digital_products",
    priceSar: 149, costHypothesisSar: 10, type: "digital_download", status: "draft",
    evidence: "documented_signal", evidenceNote: "المنتجات الرقمية نحو 19.7% من مبيعات سلة؛ لا شحن ولا مخزون، محتوى أصلي فقط.",
    demand: 4, competition: 3, margin: 5, shippingEase: 5, risk: 1, approvals: [] },
  { sku: "SCOUT-GIFT-001", name: "طقم هدية عطر وبخور للمناسبات", category: "fragrance_gifts",
    priceSar: 249, costHypothesisSar: 95, type: "physical", status: "draft",
    evidence: "documented_signal_high_approval", evidenceNote: "العطور هدية عيد أولى لكنها تتطلب موافقات غذاء ودواء ومنافسة علامات محلية عالية؛ لا اختبار قبل استكمال الموافقات ومصدر مرخص.",
    demand: 5, competition: 5, margin: 5, shippingEase: 2, risk: 4, approvals: ["SFDA", "licensed_supplier", "dangerous_goods_shipping_check"] },
];
function listCandidates() {
  return CANDIDATES.map((p) => ({ ...p, currency: "SAR", profitPromise: false,
    grossMarginHypothesisSar: p.priceSar - p.costHypothesisSar }));
}
module.exports = { CANDIDATES, listCandidates };
