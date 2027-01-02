"use strict";
/**
 * Miracle Marketing + Dropshipping + Products Plan (agents)
 * Dry-run planning only: no real publishing, ads, purchasing, or payments.
 * Owner gates: money, contracts, first publish, sensitive compliance.
 */
const LANGUAGES = ["ar", "en", "es", "zh"];
const CHANNELS = ["tiktok", "instagram", "youtube", "x"];

const AGENTS = [
  { id: "product", ar: "وكيل المنتج", role: "اختيار المنتج والجمهور والقيمة" },
  { id: "supplier", ar: "وكيل المورد", role: "اكتشاف مورد موثوق وعينة وجودة وحقوق" },
  { id: "pricing", ar: "وكيل التسعير", role: "يختار نسبتنا ويوافق آلياً ضمن 10-15% بعد كل التكاليف إن كان السعر تنافسياً والمورد موثقاً" },
  { id: "page", ar: "وكيل الصفحة", role: "صفحة منتج صادقة وSEO وأسئلة شائعة" },
  { id: "content", ar: "وكيل المحتوى", role: "نصوص بأربع لغات وإفصاح إعلاني" },
  { id: "video", ar: "وكيل الفيديو", role: "سكربت ومونتاج وترجمة وموسيقى مرخصة" },
  { id: "publishing", ar: "وكيل النشر", role: "جدولة بحدود منصة، لا نشر دون بوابة" },
  { id: "ads", ar: "وكيل الإعلانات", role: "مسودات بميزانية وضوابط إيقاف" },
  { id: "sales", ar: "وكيل المبيعات", role: "طلب ودفع وتسليم رقمي أو توجيه مورد" },
  { id: "delivery", ar: "وكيل التسليم", role: "ترخيص فريد بعد الدفع ودليل ومتابعة" },
  { id: "support", ar: "وكيل الدعم", role: "ردود مسودة وتصعيد استرداد" },
  { id: "accounting", ar: "وكيل المحاسبة", role: "تقسيم نسبة ورسوم وضريبة وتقارير" },
  { id: "customs_shipping", ar: "وكيل الجمارك والشحن", role: "رسوم ومستندات وتتبع وإرجاع" },
  { id: "compliance", ar: "وكيل الامتثال", role: "حظر مقلد ومحظور وادعاءات كاذبة" },
  { id: "analytics", ar: "وكيل التحليل", role: "قياس تحويل وتوصيات بموافقة" },
  { id: "development", ar: "وكيل التطوير", role: "تحسين منتج وبوت باختبار موثق" },
];

function contentPack(product) {
  const hooks = {
    ar: `${product.nameAr} — قيمة واضحة بلا وعود مبالغ فيها`,
    en: `${product.nameEn} — clear value, no exaggerated promises`,
    es: `${product.nameEn} — valor claro, sin promesas exageradas`,
    zh: `${product.nameEn} — 价值清晰，不夸大承诺`,
  };
  return CHANNELS.map((channel) => ({
    channel, status: "draft", languages: LANGUAGES,
    hooks, disclosure: "إعلان/محتوى تسويقي — Ad disclosure required",
    riskWarning: product.riskWarning || null,
    publishGate: "owner_approval_and_platform_connection",
  }));
}
function adDraft(product) {
  return {
    status: "draft", dailyBudgetSar: product.adTestBudgetSar || 50,
    stopRules: ["إيقاف إنفاق بلا طلبات بعد حد الاختبار", "لا توسع قبل 30 طلباً", "إيقاف عند شكاوى/استرداد مرتفع", "ميزانية قصوى بموافقة مالك"],
    profitPromise: false, ownerApprovalRequired: true,
  };
}
const PRODUCTS = [
  { sku: "MIR-CONTENT-001", type: "digital_templates", nameAr: "حزمة قوالب محتوى وقصص", nameEn: "Content & Story Templates", audience: "صناع محتوى ومتاجر عربية", markets: ["SA", "GCC", "EU"], priceSar: 149, marginTargetPct: 80, page: "Shopify/Salla/Zid draft", adTestBudgetSar: 50 },
  { sku: "MIR-DASH-001", type: "digital_dashboard", nameAr: "لوحة متابعة الوكلاء والأقسام", nameEn: "Agents & Departments Dashboard", audience: "أصحاب أعمال صغيرة", markets: ["SA", "GCC", "EU", "US"], priceSar: 299, marginTargetPct: 80, page: "Shopify draft", adTestBudgetSar: 60 },
  { sku: "MIR-GUIDE-001", type: "digital_guide", nameAr: "دليل بناء نظام وكلاء للأعمال", nameEn: "Build an AI Agents System Guide", audience: "رواد أعمال ومطورون", markets: ["SA", "EU", "US"], priceSar: 199, marginTargetPct: 85, page: "Shopify draft", adTestBudgetSar: 50 },
  { sku: "MIR-SERIES-001", type: "content_series", nameAr: "حزمة مسلسلات قصيرة أصلية", nameEn: "Original Short Series Pack", audience: "منصات وصناع محتوى", markets: ["SA", "GCC", "EU"], priceSar: 249, marginTargetPct: 75, page: "Shopify draft", adTestBudgetSar: 50 },
  { sku: "MIR-RISK-001", type: "digital_guide", nameAr: "دليل إدارة مخاطر التداول الآلي", nameEn: "Automated Trading Risk Guide", audience: "متداولون مبتدئون", markets: ["SA", "EU", "US"], priceSar: 179, marginTargetPct: 85, page: "Shopify draft", adTestBudgetSar: 40, riskWarning: "التداول ينطوي على مخاطر وقد تخسر رأس مالك" },
  { sku: "NGAI-PRO-500", type: "trading_bot", nameAr: "NexusGridAI Pro بوت تداول AI", nameEn: "NexusGridAI Pro AI Trading Bot", audience: "مستخدمو MT5 ذوو خبرة وهامش آمن", markets: ["EU", "US", "GCC"], priceUsd: 500, priceSar: 1875, marginTargetPct: 85, page: "Shopify draft", adTestBudgetSar: 100, riskWarning: "التداول ينطوي على مخاطر، لا وعود ربح، الأداء السابق لا يضمن المستقبل" },
  { sku: "MIR-SUB-001", type: "subscription", nameAr: "اشتراك أدوات Miracle الشهري", nameEn: "Miracle Tools Monthly", audience: "متاجر وصناع محتوى", markets: ["SA", "GCC", "EU"], priceSar: 99, recurring: "monthly", marginTargetPct: 70, page: "Shopify draft after service ready", adTestBudgetSar: 50 },
  { sku: "DS-KITCHEN-001", type: "dropshipping", nameAr: "منظمات مطبخ وخزين", nameEn: "Kitchen Organizers", audience: "أسر ومنازل", markets: ["SA", "GCC"], priceSar: 119, marginTargetPct: 12.5, page: "draft until verified supplier", adTestBudgetSar: 40 },
  { sku: "DS-CUP-001", type: "dropshipping", nameAr: "كوب عازل عام", nameEn: "Insulated Cup", audience: "موظفون ومسافرون", markets: ["SA", "GCC", "EU"], priceSar: 99, marginTargetPct: 12.5, page: "draft until verified supplier", adTestBudgetSar: 40 },
  { sku: "DS-CAR-001", type: "dropshipping", nameAr: "منظم سيارة", nameEn: "Car Organizer", audience: "أصحاب سيارات", markets: ["SA", "GCC"], priceSar: 89, marginTargetPct: 12.5, page: "draft until verified supplier", adTestBudgetSar: 35 },
  { sku: "DS-FIT-001", type: "dropshipping", nameAr: "أحزمة مقاومة", nameEn: "Resistance Bands", audience: "لياقة منزلية", markets: ["SA", "EU"], priceSar: 79, marginTargetPct: 12.5, page: "draft until verified supplier", adTestBudgetSar: 35 },
  { sku: "MIR-SERVICE-001", type: "agent_service", nameAr: "خدمة إعداد وكلاء لمتجر", nameEn: "Store Agents Setup Service", audience: "متاجر سلة وزد وShopify", markets: ["SA", "GCC", "EU"], priceSar: 999, marginTargetPct: 70, page: "service draft, contract gate", adTestBudgetSar: 75 },
  { sku: "MIR-AFF-001", type: "affiliate", nameAr: "عمولات شراكات بإفصاح", nameEn: "Disclosed Affiliate Partnerships", audience: "جمهور المحتوى", markets: ["SA", "EU", "US"], priceSar: 0, marginTargetPct: 100, page: "content with disclosure only", adTestBudgetSar: 0 },
];

const TIMELINE = [
  { days: "0-30", ar: "إطلاق مسودات واختبار", tasks: ["رفع ملفات تسليم وصور ونشر رقمي بعد بوابة", "محتوى يومي مسودة/نشر معتمد", "عينات دروبشيبينغ وموردون", "قياس نقر وتحويل"] },
  { days: "31-60", ar: "توسع محسوب", tasks: ["منتجات رابحة فقط", "لغات وأسواق أوروبا", "إعلانات اختبار بضوابط إيقاف", "تحسين صفحات ودعم"] },
  { days: "61-90", ar: "نظام قابل للتكرار", tasks: ["اشتراكات وخدمات وكلاء", "شراكات بإفصاح", "تطوير بوت موثق", "تقارير ربحية لكل منتج"] },
];
const DAILY = [
  { time: "08:00 Riyadh", agent: "analytics", task: "تقرير مبيعات ومحتوى وأخطاء" },
  { time: "10:00 Riyadh", agent: "content", task: "مسودات TikTok/Instagram/YouTube/X بأربع لغات" },
  { time: "13:00 Riyadh", agent: "supplier", task: "متابعة موردين وعينات وشحن" },
  { time: "16:00 Riyadh", agent: "sales", task: "طلبات ودفع وتسليم ودعم" },
  { time: "20:00 Riyadh", agent: "accounting", task: "تقسيم نسبة ورسوم وتقرير يومي" },
];
function plan() {
  return {
    dryRun: true, publishingEnabled: false, adsEnabled: false, purchasingEnabled: false,
    languages: LANGUAGES, channels: CHANNELS, agents: AGENTS,
    products: PRODUCTS.map((p) => ({ ...p, profitPromise: false, content: contentPack(p), ads: adDraft(p), measurement: ["views", "clicks", "conversion", "orders", "refund_rate", "margin_after_costs"] })),
    timeline: TIMELINE, daily: DAILY,
    ownerEscalations: ["مال حقيقي", "عقود موردين", "أول نشر", "إعلانات بميزانية", "منتجات حساسة", "حذف"],
  };
}
module.exports = { plan, AGENTS, PRODUCTS, LANGUAGES, CHANNELS };
