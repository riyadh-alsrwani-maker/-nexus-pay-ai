"use strict";
// Dropshipping expansion catalog: 40 candidate products across 8 categories.
// DRAFT ONLY. AI proposes name, original-image prompt and price; our share is
// always 10-15% of the sale price after a landed-cost hypothesis. Nothing is
// bought or published here: verified supplier, sample, quality, shipping,
// customs, returns and compliance gates must pass first, then owner approval.
// No counterfeit, medical, dangerous or regulated-ingredient products.
const { LANGUAGES } = require("../miracleMarketing/languages");

const CATEGORIES = {
  home_kitchen: "منزل ومطبخ", fitness: "لياقة", car: "سيارة",
  electronics_practical: "إلكترونيات عملية", beauty_non_medical: "جمال غير طبي",
  pets: "حيوانات أليفة", travel: "سفر", office: "مكتب",
};
const BLOCKED_TERMS = ["مقلد", "تقليد", "علاج", "يشفي", "ينحف", "دواء", "سلاح",
  "counterfeit", "replica", "medical cure", "weapon"];
const LANGUAGE_CODES = LANGUAGES.map((l) => l.code); // 12 languages
const MARKETS_PHASES = [
  { phase: 1, markets: ["SA", "AE", "KW", "QA"], note: "الخليج أولاً: عربي/إنجليزي، ضريبة وجمارك وشحن محلي" },
  { phase: 2, markets: ["GB", "DE", "FR", "NL", "ES", "IT"], note: "أوروبا: GDPR وVAT وإرجاع 14 يوماً ووسم لغة السوق" },
  { phase: 3, markets: ["US", "CA", "AU", "JP", "KR", "BR", "IN", "TR", "ID"], note: "عالمياً حيث يسمح القانون والشحن والتتبع والإرجاع" },
];

// sku, category, Arabic AI name, English AI name, landed-cost hypothesis SAR
// (product+shipping+customs+fees+returns reserve, to replace with supplier
// quotes), our %, demand/competition/shippingEase/risk (1-5), compliance note.
const RAW = [
  ["DROP-HOME-001","home_kitchen","منظمات خزين قابلة للتكديس بشفافية عالية","Stackable Clear Pantry Organizers",82,12.5,4,3,3,1,"مواد آمنة للطعام إن لامست الأغذية؛ وسم عربي/إنجليزي"],
  ["DROP-HOME-002","home_kitchen","فواصل أدراج قابلة للتعديل للمطبخ","Adjustable Kitchen Drawer Dividers",54,12,4,3,5,1,"منتج عام بلا علامات؛ فحص حواف حادة في العينة"],
  ["DROP-HOME-003","home_kitchen","حامل إسفنج وفرشاة حوض بتصريف سريع","Quick-Drain Sink Caddy",46,11,3,3,5,1,"مقاومة صدأ ورطوبة تثبت بالعينة"],
  ["DROP-HOME-004","home_kitchen","علاقات باب متعددة دون حفر","No-Drill Over-Door Hooks",48,12,4,3,5,1,"تحمل وزن معلن يطابق اختبار العينة"],
  ["DROP-HOME-005","home_kitchen","كوب عازل للتنقل بغطاء محكم","Leak-Resistant Travel Insulated Cup",69,11,5,4,4,1,"سلامة مواد ملامسة للمشروبات؛ بلا أي علامة مقلدة"],
  ["DROP-FIT-001","fitness","طقم أحزمة مقاومة للتمرين المنزلي","Home Resistance Bands Set",52,12,4,3,5,1,"بلا ادعاءات طبية أو نتائج جسم؛ تحذير استخدام آمن"],
  ["DROP-FIT-002","fitness","مكعب يوغا خفيف ثابت","Stable Lightweight Yoga Block",58,11.5,3,3,4,1,"كثافة ومتانة العينة؛ وصف استخدام عام فقط"],
  ["DROP-FIT-003","fitness","حبل قفز قابل لتعديل الطول","Adjustable-Length Jump Rope",44,12,3,3,5,1,"مقابض آمنة؛ بلا عدادات أو ادعاءات حرق سعرات"],
  ["DROP-FIT-004","fitness","منشفة رياضية سريعة الجفاف","Quick-Dry Sports Towel",42,11,4,3,5,1,"وسم نسيج وعناية؛ امتصاص يثبت بالعينة"],
  ["DROP-FIT-005","fitness","وسادات قبضة لرفع الأثقال الخفيفة","Grip Pads for Light Weight Training",40,12.5,3,2,5,1,"بلا ادعاء حماية طبية؛ حدود وزن واضحة"],
  ["DROP-CAR-001","car","منظم مقعد سيارة بجيوب عملية","Practical Car Seat Organizer",61,13,3,2,4,1,"تثبيت لا يعيق أحزمة الأمان أو الوسائد الهوائية"],
  ["DROP-CAR-002","car","منظم صندوق سيارة قابل للطي","Foldable Car Trunk Organizer",78,12,4,3,3,1,"خياطة ومتانة عينة؛ أبعاد دقيقة بالصفحة"],
  ["DROP-CAR-003","car","مظلة زجاج أمامي قابلة للطي","Foldable Windshield Sunshade",55,11.5,4,3,4,1,"مقاسات سيارات موثقة؛ بلا ادعاء خفض حرارة برقم غير مختبر"],
  ["DROP-CAR-004","car","حشوة فراغ بين المقعد والكونسول","Car Seat Gap Filler",45,12,3,2,5,1,"لا تعيق حركة المقعد أو أحزمة الأمان"],
  ["DROP-CAR-005","car","سلة مهملات سيارة صغيرة بغطاء","Small Lidded Car Trash Bin",43,11,3,3,5,1,"خامة قابلة للتنظيف؛ تثبيت آمن"],
  ["DROP-ELEC-001","electronics_practical","حامل جوال مكتبي قابل للتعديل","Adjustable Desk Phone Stand",47,12.5,5,4,5,1,"إكسسوار غير كهربائي؛ توافق مقاسات موثق"],
  ["DROP-ELEC-002","electronics_practical","منظم كيبلات مكتبي بمشابك سيليكون","Silicone Cable Organizer Clips",38,11,4,4,5,1,"بلا كيبلات شحن أو ادعاءات سرعة"],
  ["DROP-ELEC-003","electronics_practical","طقم تنظيف شاشات وعدسات بقماش ناعم","Screen and Lens Cleaning Kit",41,11.5,4,3,5,1,"سائل إن وجد يحتاج سلامة مواد وشحن؛ يفضل قماش فقط"],
  ["DROP-ELEC-004","electronics_practical","قاعدة لابتوب قابلة للطي والتهوية","Foldable Ventilated Laptop Stand",86,13,4,3,4,1,"تحمل وزن ومقاسات تثبت بالعينة"],
  ["DROP-ELEC-005","electronics_practical","حقيبة إكسسوارات تقنية بسحابات داخلية","Tech Accessories Pouch",57,12,4,3,5,1,"صور أصلية؛ بلا شعارات أجهزة"],
  ["DROP-BEAUTY-001","beauty_non_medical","منظم فرش مكياج دوار للمكتب","Rotating Makeup Brush Organizer",59,12.5,4,3,4,1,"منظم فقط؛ لا مستحضرات ولا ادعاءات بشرة"],
  ["DROP-BEAUTY-002","beauty_non_medical","منشفة شعر ملفوفة خفيفة","Lightweight Hair Wrap Towel",44,11,4,3,5,1,"وسم نسيج؛ بلا ادعاء تقليل تساقط أو تلف"],
  ["DROP-BEAUTY-003","beauty_non_medical","حامل إسفنجات مكياج مهوى","Ventilated Makeup Sponge Holder",36,11.5,3,3,5,1,"حامل فقط؛ تعليمات تنظيف واستبدال"],
  ["DROP-BEAUTY-004","beauty_non_medical","مرآة مكتبية قابلة للطي دون إضاءة","Foldable Desk Mirror",52,12,3,3,4,2,"تغليف كسر آمن؛ بلا إضاءة أو بطارية"],
  ["DROP-BEAUTY-005","beauty_non_medical","حقيبة أدوات عناية للسفر مقاومة للرذاذ","Splash-Resistant Toiletry Bag",63,12,4,3,5,1,"حقيبة فارغة؛ لا سوائل أو مستحضرات داخلها"],
  ["DROP-PET-001","pets","مزيل وبر قابل لإعادة الاستخدام","Reusable Lint Remover",42,11.5,4,3,5,1,"تعليمات أسطح مناسبة؛ بلا ادعاء إزالة كاملة"],
  ["DROP-PET-002","pets","وعاء ماء سفر قابل للطي للحيوانات","Foldable Pet Travel Bowl",39,11,3,3,5,1,"مواد آمنة للماء والطعام تثبت من المورد"],
  ["DROP-PET-003","pets","حصيرة طعام حيوانات بحواف مرتفعة","Raised-Edge Pet Feeding Mat",48,12,3,2,5,1,"خامة غير سامة موثقة؛ مقاسات واضحة"],
  ["DROP-PET-004","pets","لعبة حبل قطنية للحيوانات","Cotton Rope Pet Toy",37,11,3,3,5,2,"تحذير إشراف واستبدال عند التلف؛ بلا أجزاء صغيرة"],
  ["DROP-PET-005","pets","فرشاة إزالة شعر أثاث للحيوانات","Pet Hair Furniture Brush",45,12.5,4,3,5,1,"أسطح مناسبة موثقة بالعينة"],
  ["DROP-TRAVEL-001","travel","مكعبات تعبئة ملابس للسفر","Travel Packing Cubes Set",72,12.5,4,3,5,1,"سحابات وخياطة عينة؛ مقاسات دقيقة"],
  ["DROP-TRAVEL-002","travel","وسادة رقبة سفر بإسفنج مريح","Comfort Travel Neck Pillow",66,12,4,4,3,1,"بلا ادعاءات طبية للرقبة؛ غطاء قابل للغسل"],
  ["DROP-TRAVEL-003","travel","محفظة جواز وبطاقات سفر منظمة","Travel Passport and Card Organizer",56,11.5,3,3,5,1,"بلا ادعاء حماية RFID إلا بشهادة اختبار"],
  ["DROP-TRAVEL-004","travel","أكياس ضغط ملابس يدوية للسفر","Manual Travel Compression Bags",49,11,3,3,5,1,"إحكام هواء يثبت بالعينة؛ تعليمات واضحة"],
  ["DROP-TRAVEL-005","travel","حزام تثبيت حقيبة سفر قابل للتعديل","Adjustable Luggage Strap",43,11.5,3,2,5,1,"قفل ومتانة عينة؛ بلا ادعاء منع سرقة"],
  ["DROP-OFFICE-001","office","منظم مكتب بأدراج صغيرة","Desk Organizer with Small Drawers",74,12.5,4,3,4,1,"أبعاد ومواد موثقة؛ صور أصلية"],
  ["DROP-OFFICE-002","office","حامل أوراق وكتب مكتبي قابل للتعديل","Adjustable Book and Document Stand",62,12,3,2,4,1,"تحمل وزن يثبت بالعينة"],
  ["DROP-OFFICE-003","office","صينية كيبلات تحت المكتب","Under-Desk Cable Tray",68,12,3,2,4,1,"تركيب آمن؛ بلا أسلاك كهرباء"],
  ["DROP-OFFICE-004","office","مسند معصم لوحة مفاتيح مريح","Keyboard Wrist Rest",46,11.5,3,3,5,1,"بلا ادعاءات طبية أو علاج ألم"],
  ["DROP-OFFICE-005","office","لوحة ملاحظات مكتبية قابلة للمسح","Reusable Desk Note Board",51,12,3,2,5,1,"أقلام متوافقة ومسح يثبت بالعينة"],
];

function priceFor(landedCostSar, ourPct) {
  const priceSar = Math.round((landedCostSar / (1 - ourPct / 100)) * 100) / 100;
  return { priceSar, ourShareSar: Math.round((priceSar - landedCostSar) * 100) / 100 };
}

const PRODUCTS = RAW.map(([sku, category, nameAr, nameEn, landed, pct, demand, competition, shippingEase, risk, compliance]) => {
  const { priceSar, ourShareSar } = priceFor(landed, pct);
  return {
    sku, category, categoryAr: CATEGORIES[category], nameAr, nameEn,
    status: "draft_supplier_sample_required", type: "physical_dropshipping_candidate",
    aiName: true, aiPrice: true,
    image: { aiGeneratedOriginalOnly: true, status: "to_generate_or_license",
      coverPath: `dashboard/covers-drop/${sku.toLowerCase()}.png`,
      prompt: `Original e-commerce product photo of ${nameEn.toLowerCase()}, clean light background, no brand logos, no people, honest scale, soft daylight` },
    landedCostHypothesisSar: landed, ourPct: pct, priceSar, ourShareSar, currency: "SAR",
    demand, competition, shippingEase, risk, compliance,
    supplier: { status: "unverified", required: ["identity", "quote_landed_cost", "sample", "quality_check", "rights_no_counterfeit", "export_compliance"] },
    shipping: { required: ["tracked_delivery", "delivery_time_by_market", "returns_address_or_process"] },
    customs: { required: ["hs_code_broker_review", "duty_and_vat_estimate", "restricted_goods_check"] },
    returns: { required: ["clear_policy_before_publish", "defect_and_damage_process"] },
    gates: ["verified_supplier", "sample_passed", "landed_cost_confirmed", "compliance_passed",
      "original_images", "owner_approval_before_publish_or_purchase"],
    languages: LANGUAGE_CODES, marketsPhases: MARKETS_PHASES.map((m) => m.phase),
    channels: ["tiktok", "instagram", "youtube", "x"], profitPromise: false,
  };
});

function validateCatalog(products = PRODUCTS) {
  const problems = [];
  const skus = new Set();
  for (const p of products) {
    if (skus.has(p.sku)) problems.push(`duplicate:${p.sku}`); skus.add(p.sku);
    if (!(p.ourPct >= 10 && p.ourPct <= 15)) problems.push(`pct_out_of_range:${p.sku}`);
    if (!p.status.startsWith("draft")) problems.push(`not_draft:${p.sku}`);
    if (!p.gates.includes("sample_passed")) problems.push(`sample_gate_missing:${p.sku}`);
    const text = `${p.nameAr} ${p.nameEn}`.toLowerCase();
    if (BLOCKED_TERMS.some((t) => text.includes(t))) problems.push(`blocked_term:${p.sku}`);
    const sharePct = Math.round(((p.priceSar - p.landedCostHypothesisSar) / p.priceSar) * 1000) / 10;
    if (Math.abs(sharePct - p.ourPct) > 0.2) problems.push(`price_math:${p.sku}`);
  }
  for (const c of Object.keys(CATEGORIES))
    if (!products.some((p) => p.category === c)) problems.push(`empty_category:${c}`);
  return { ok: problems.length === 0, problems, count: products.length };
}

// Minute-radar style scoring for this catalog. A strong score only queues an
// owner review of supplier/sample evidence; it never buys or publishes.
function evaluate(p) {
  const score = Math.max(0, Math.min(100, Math.round(
    p.demand * 11 + p.shippingEase * 6 + p.ourPct - p.competition * 5 - p.risk * 7 + 18)));
  return { sku: p.sku, score, ourPct: p.ourPct,
    verdict: score >= 75 ? "strong_draft_owner_review_sample_first"
      : score >= 55 ? "watch_draft" : "skip_for_now",
    reasons: [`طلب ${p.demand}/5`, `نسبتنا ${p.ourPct}%`, `شحن ${p.shippingEase}/5`,
      `منافسة ${p.competition}/5`, `مخاطر ${p.risk}/5`],
    nextGate: "verified_supplier_and_sample" };
}

function draftPage(p) {
  return { ok: true, status: p.status, sku: p.sku, titleAr: p.nameAr, titleEn: p.nameEn,
    priceSar: p.priceSar, currency: "SAR", ourPct: p.ourPct, image: p.image,
    descriptionAr: `${p.nameAr}. مسودة منتج مرشح بانتظار مورد موثق وعينة وفحص جودة وشحن وجمارك وإرجاع وامتثال قبل أي بيع. السعر محسوب بنسبة ${p.ourPct}% ضمن 10-15% من تكلفة وصول افتراضية وسيحدث بعد عروض الموردين.`,
    bullets: ["وصف صادق دون وعود نتائج", "صور أصلية مولدة أو مرخصة فقط", "سياسة إرجاع واضحة قبل النشر"],
    seoKeywordsAr: [p.categoryAr, p.nameAr.split(" ")[0], "السعودية", "الخليج"],
    languages: LANGUAGE_CODES, localizationStatus: "draft_requires_native_review" };
}

function contentPlan(p) {
  return { sku: p.sku, status: "draft_requires_owner_approval", channels: p.channels,
    languages: LANGUAGE_CODES,
    angles: [`مشكلة يومية يحلها ${p.nameAr}`, "تجربة عينة حقيقية بعد وصولها", "مقارنة صادقة بالمقاسات والخامة"],
    forbidden: ["صور أو علامات مقلدة", "ادعاءات طبية", "وعود نتائج أو ربح", "نشر قبل العينة والامتثال"] };
}

function createDropshippingExpansion() {
  return {
    mode: "dry_run_drafts_only", publishingEnabled: false, purchasingEnabled: false,
    categories: CATEGORIES, languages: LANGUAGE_CODES, marketsPhases: MARKETS_PHASES,
    products: () => PRODUCTS.map((p) => ({ ...p })),
    byCategory: (c) => PRODUCTS.filter((p) => p.category === c),
    get: (sku) => PRODUCTS.find((p) => p.sku === sku) || null,
    validate: () => validateCatalog(),
    ranked: () => PRODUCTS.map((p) => ({ ...evaluate(p), product: p })).sort((a, b) => b.score - a.score),
    minuteRadarCycle: () => ({ intervalMs: 60000, sourcePolicy: "official_api_or_licensed_only",
      evaluated: PRODUCTS.length, strong: PRODUCTS.map(evaluate).filter((e) => e.score >= 75).length,
      action: "queue_drafts_for_owner_supplier_sample_review_only" }),
    draftPage: (sku) => { const p = PRODUCTS.find((x) => x.sku === sku);
      return p ? draftPage(p) : { ok: false, reason: "unknown_sku" }; },
    contentPlan: (sku) => { const p = PRODUCTS.find((x) => x.sku === sku);
      return p ? contentPlan(p) : { ok: false, reason: "unknown_sku" }; },
    summary: () => ({ total: PRODUCTS.length,
      byCategory: Object.fromEntries(Object.keys(CATEGORIES).map((c) =>
        [c, PRODUCTS.filter((p) => p.category === c).length])),
      pctRange: [Math.min(...PRODUCTS.map((p) => p.ourPct)), Math.max(...PRODUCTS.map((p) => p.ourPct))],
      languages: LANGUAGE_CODES.length, status: "all_drafts_sample_required" }),
  };
}
module.exports = { createDropshippingExpansion, PRODUCTS, CATEGORIES, validateCatalog, evaluate };
