"use strict";
// Dropshipping expansion 40 -> 200 draft candidates + demand-scout agent
// strategies + hourly marketing schedule. DRAFTS ONLY: nothing is bought or
// published for sale here. Every product needs a verified supplier, a passed
// sample, confirmed landed cost, tracked shipping, customs review, a returns
// process, compliance and owner approval before any purchase or listing.
// Our share is always 10-15%. No counterfeit/medical/dangerous products.
// NexusGridAI Pro is always the first featured product; the 200 follow it.
const { PRODUCTS: BASE40, evaluate } = require("./dropshippingExpansion");
const { LANGUAGES } = require("../miracleMarketing/languages");
const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);
const BLOCKED = ["مقلد","تقليد","علاج","يشفي","ينحف","دواء","سلاح","counterfeit","replica","medical cure","weapon","ربح مضمون"];

const FEATURED_FIRST = {
  sku: "NEXUSGRIDAI-PRO", rank: 1, featured: true, type: "digital_bot_license",
  nameAr: "NexusGridAI Pro — بوت تداول AI لـ MetaTrader 5",
  nameEn: "NexusGridAI Pro — AI Trading Bot for MetaTrader 5",
  priceUsd: 500, priceSar: 1875, trialUsd: 20, trialHours: 24, subscriptionMonths: 3,
  placement: ["storefront_first", "homepage_hero", "content_first", "catalog_first"],
  riskWarning: "التداول ينطوي على مخاطر خسارة رأس المال، ولا ضمان للربح. التجربة 20 دولاراً ليوم واحد والاشتراك 500 دولار لثلاثة أشهر.",
  status: "draft_until_license_server_and_delivery_gates_pass",
};

// Extra groups: [category, categoryAr, skuPrefix, "nameAr|nameEn|landedSar;..."]
// 8 existing categories x5 (=40) + 12 new categories x10 (=120) = 160 new.
const GROUPS = [
["home_kitchen","منزل ومطبخ","HOME","رف توابل دوار للمطبخ|Rotating Kitchen Spice Rack|58;منظم أكياس بلاستيكية للحائط|Wall Plastic Bag Organizer|36;قالب ثلج سيليكون بغطاء|Silicone Ice Cube Tray with Lid|34;حامل أغطية قدور للباب|Cabinet Door Pot Lid Holder|44;مفرش أدراج قابل للقص|Cut-to-Fit Drawer Liner|39"],
["fitness","لياقة","FIT","حقيبة حذاء رياضي مهواة|Ventilated Sports Shoe Bag|42;أربطة حذاء مرنة دون ربط|No-Tie Elastic Shoelaces|30;قفازات تمرين خفيفة|Light Training Gloves|45;حزام حمل جوال للجري|Running Phone Belt|48;كرة ضغط صغيرة للتمرين|Small Exercise Pressure Ball|35"],
["car","سيارة","CAR","منظم مسند رأس السيارة|Car Headrest Organizer|52;حامل أكواب سيارة موسع|Expandable Car Cup Holder|46;فرشاة تنظيف فتحات التكييف|Car Vent Cleaning Brush|28;غطاء مقود قماشي مريح|Comfort Fabric Steering Wheel Cover|50;حقيبة ظهر مقعد سيارة|Car Seat Back Bag|64"],
["electronics_practical","إلكترونيات عملية","ELEC","حامل سماعات مكتبي|Desk Headphone Stand|49;غطاء حماية كيبل حلزوني|Spiral Cable Protector|26;محفظة بطاقات ذاكرة وكاميرا|Memory Card Wallet|38;حامل تابلت قابل للتعديل|Adjustable Tablet Stand|66;فرشاة تنظيف لوحة مفاتيح|Keyboard Cleaning Brush|32"],
["beauty_non_medical","جمال غير طبي","BEAUTY","علبة تخزين قطن تجميلي|Cotton Pad Storage Box|34;منظم أدراج تجميل شفاف|Clear Beauty Drawer Organizer|56;ربطات شعر قماشية ناعمة|Soft Fabric Hair Ties|27;حقيبة فرش مكياج للسفر|Travel Makeup Brush Case|47;مرآة جيب قابلة للطي|Foldable Pocket Mirror|33"],
["pets","حيوانات أليفة","PET","حقيبة أكياس فضلات للكلاب|Dog Waste Bag Holder|29;كرة لعب مطاطية للحيوانات|Rubber Pet Play Ball|31;طوق حيوانات قابل للتعديل|Adjustable Pet Collar|43;مشط إزالة شعر الحيوانات|Pet Hair Comb|37;حقيبة نقل ألعاب الحيوانات|Pet Toy Storage Bag|41"],
["travel","سفر","TRAVEL","حقيبة أحذية سفر منفصلة|Separate Travel Shoe Bag|40;منظم شاحن وكيبلات سفر|Travel Charger Organizer|45;غطاء عين نوم للسفر|Travel Sleep Eye Mask|30;زجاجة ماء قابلة للطي|Foldable Water Bottle|38;محفظة رقبة للسفر|Travel Neck Wallet|44"],
["office","مكتب","OFFICE","حامل أقلام مكتبي مقسم|Divided Desk Pen Holder|36;بساط مكتب جلدي الملمس|Desk Mat|72;مشابك ورق ملونة كبيرة|Large Colorful Paper Clips|25;منظم ملفات عمودي|Vertical File Organizer|54;حامل بطاقات عمل مكتبي|Desk Business Card Holder|39"],
["garden","حديقة","GARDEN","أصص زرع قماشية قابلة للطي|Foldable Fabric Grow Bags|46;أدوات زراعة يدوية صغيرة|Small Hand Garden Tools Set|58;سقي نباتات بزجاجة تنقيط|Drip Watering Bottle Spikes|34;قفازات حديقة قماشية|Fabric Garden Gloves|36;منظم بذور وأدوات حديقة|Seed and Garden Tool Organizer|48;حامل خرطوم حديقة جداري|Wall Garden Hose Holder|55;أغطية حماية نباتات شبكية|Mesh Plant Protection Covers|42;مقص تقليم نباتات صغير|Small Plant Pruning Shears|44;سجادة عمل حديقة قابلة للطي|Foldable Garden Kneeling Mat|52;علامات نباتات قابلة للكتابة|Writable Plant Labels|26"],
["cleaning","تنظيف","CLEAN","فرشاة تنظيف زوايا ضيقة|Narrow Corner Cleaning Brush|29;ممسحة غبار قابلة للغسل|Washable Dust Mop Pad|43;منظم أدوات تنظيف تحت الحوض|Under-Sink Cleaning Organizer|57;قفازات تنظيف سيليكون|Silicone Cleaning Gloves|38;فرشاة تنظيف أطباق بمقبض|Handled Dish Brush|27;أكياس غسيل شبكية بسحاب|Zipper Mesh Laundry Bags|35;منفضة غبار بألياف دقيقة|Microfiber Duster|33;صندوق تخزين مناديل تنظيف|Cleaning Wipe Storage Box|40;مكشطة زجاج يدوية صغيرة|Small Hand Glass Scraper|31;فرشاة تنظيف أحذية ناعمة|Soft Shoe Cleaning Brush|30"],
["bathroom","حمام","BATH","منظم دش معلق دون حفر|No-Drill Hanging Shower Organizer|59;حامل فرش أسنان جداري|Wall Toothbrush Holder|36;سجادة حمام سريعة الجفاف|Quick-Dry Bath Mat|54;موزع صابون يدوي أنيق|Manual Soap Dispenser|47;رف زاوية حمام لاصق|Adhesive Bathroom Corner Shelf|49;حقيبة أدوات حمام شبكية|Mesh Bathroom Toiletry Bag|39;علاقة مناشف باب الحمام|Bathroom Door Towel Hooks|42;علبة تخزين قطن الحمام|Bathroom Cotton Storage Jar|37;فرشاة تنظيف بلاط الحمام|Bathroom Tile Cleaning Brush|34;ستارة دش قماشية بسيطة|Simple Fabric Shower Curtain|63"],
["bedroom","غرفة نوم","BED","منظم جيوب جانب السرير|Bedside Pocket Organizer|45;أكياس تخزين ملابس تحت السرير|Under-Bed Clothing Storage Bags|61;غطاء وسادة قطني ناعم|Soft Cotton Pillowcase|48;حامل كتاب قراءة للسرير|Bed Reading Book Holder|52;صندوق تخزين إكسسوارات غرفة|Bedroom Accessories Storage Box|56;مصباح قراءة مشبك دون بطارية|Clip Reading Light Holder|41;منظم أحذية باب الغرفة|Over-Door Shoe Organizer|58;غطاء مرتبة واقي خفيف|Light Mattress Protector Cover|79;حقيبة تخزين بطانيات مضغوطة|Blanket Storage Bag|53;علاقة ملابس باب الغرفة|Over-Door Clothes Hooks|44"],
["laundry","غسيل وملابس","LAUNDRY","سلة غسيل قابلة للطي|Foldable Laundry Basket|57;منظم جوارب وملابس داخلية|Sock and Underwear Organizer|43;شماعات ملابس موفرة للمساحة|Space-Saving Clothes Hangers|46;كرات تجفيف صوف طبيعية|Wool Dryer Balls|39;حقيبة غسيل سفر منفصلة|Separate Travel Laundry Bag|37;مشابك غسيل قوية ملونة|Strong Colorful Clothespins|26;منشر ملابس صغير قابل للطي|Small Foldable Drying Rack|74;مزيل وبر ملابس يدوي|Manual Clothing Lint Remover|32;أكياس تخزين ملابس موسمية|Seasonal Clothing Storage Bags|62;منظم خزانة ملابس معلق|Hanging Closet Organizer|68"],
["outdoor","خارجي ورحلات","OUTDOOR","حقيبة ظهر رحلات خفيفة|Lightweight Hiking Backpack|88;بساط نزهة مقاوم للرذاذ|Splash-Resistant Picnic Mat|66;حامل أكواب رحلات أرضي|Outdoor Cup Holder Stake|35;حقيبة أدوات رحلات منظمة|Outdoor Gear Organizer Bag|59;مظلة مطر قابلة للطي|Foldable Rain Umbrella|51;غطاء مطر لحقيبة الظهر|Backpack Rain Cover|38;حبل تعليق ملابس رحلات|Travel Clothesline|29;وسادة هوائية رحلات صغيرة|Small Inflatable Travel Pillow|42;حقيبة عزل طعام رحلات|Insulated Picnic Food Bag|71;مشابك تثبيت بساط رحلات|Picnic Mat Ground Clips|27"],
["stationery","قرطاسية","STAT","دفتر ملاحظات بغلاف صلب|Hardcover Notebook|44;طقم أقلام حبر ملونة|Colorful Gel Pen Set|36;منظم أقلام قماشي ملفوف|Roll-Up Pen Case|41;ملصقات تنظيم وملاحظات|Planner Sticker Set|28;مسطرة ومقص قرطاسية آمن|Stationery Ruler and Scissors Set|33;حقيبة قرطاسية بسحابين|Double-Zipper Pencil Case|39;فواصل دفتر ملاحظات ملونة|Colorful Notebook Dividers|27;ختم تاريخ مكتبي يدوي|Manual Date Stamp|38;مشابك ملفات معدنية ملونة|Colorful Binder Clips|25;لوحة رسم محمولة صغيرة|Small Portable Drawing Board|57"],
["craft","حرف وأعمال يدوية","CRAFT","منظم خيوط وأدوات خياطة|Sewing Thread and Tool Organizer|52;طقم إبر وخيوط أساسي|Basic Needle and Thread Set|34;حصيرة قص أعمال يدوية|Craft Cutting Mat|49;علبة خرز مقسمة شفافة|Divided Clear Bead Box|38;مقص قماش حاد آمن|Fabric Scissors|43;أشرطة زخرفة قماشية ملونة|Colorful Fabric Ribbon Set|31;منظم ألوان وأقلام فنية|Art Marker Organizer|54;قوالب سيليكون أشكال بسيطة|Simple Silicone Shape Molds|40;حقيبة أدوات حرف محمولة|Portable Craft Tool Bag|60;ملصقات ورقية زخرفية أصلية|Original Decorative Paper Stickers|29"],
["home_decor","ديكور منزل","DECOR","مزهرية سيراميك بسيطة|Simple Ceramic Vase|58;إطار صور خشبي المظهر|Wood-Look Photo Frame|46;سلة تخزين منسوجة يدوياً|Woven Storage Basket|64;غطاء وسادة زخرفي قطني|Cotton Decorative Cushion Cover|44;رف جداري خشبي صغير|Small Wooden Wall Shelf|72;شمعة ديكور دون عطر طبي|Unscented Decorative Candle|39;ستارة نافذة خفيفة بسيطة|Light Simple Window Curtain|69;صينية تقديم خشبية|Wooden Serving Tray|61;مرآة جدارية دائرية بسيطة|Simple Round Wall Mirror|84;منظم مفاتيح مدخل المنزل|Entryway Key Organizer|42"],
["gaming","إكسسوارات ألعاب","GAMING","حامل سماعة ألعاب مكتبي|Gaming Headset Desk Stand|51;بساط فأرة كبير للألعاب|Large Gaming Mouse Pad|48;حامل يد تحكم مزدوج|Dual Controller Stand|56;منظم ألعاب وأقراص|Game and Disc Organizer|53;غطاء حماية يد تحكم سيليكون|Silicone Controller Cover|36;حقيبة حمل يد تحكم|Controller Carry Case|47;مسند معصم ألعاب مريح|Gaming Wrist Rest|42;حامل جوال بث مباشر|Livestream Phone Holder|63;منظم كيبلات محطة ألعاب|Gaming Station Cable Organizer|39;ملصقات لوحة مفاتيح عربية|Arabic Keyboard Stickers|28"],
["photography","إكسسوارات تصوير","PHOTO","حامل جوال ثلاثي صغير|Small Phone Tripod|59;حقيبة كاميرا مبطنة صغيرة|Small Padded Camera Bag|76;قماش تنظيف عدسات احترافي|Lens Cleaning Cloth Set|30;حزام كاميرا قابل للتعديل|Adjustable Camera Strap|48;منظم بطاريات وبطاقات كاميرا|Camera Battery and Card Organizer|41;عاكس إضاءة تصوير قابل للطي|Foldable Photography Reflector|57;حامل خلفية تصوير محمول|Portable Photo Backdrop Stand|89;مشابك خلفية تصوير قوية|Strong Backdrop Clips|33;حقيبة إكسسوارات تصوير منظمة|Photography Accessories Bag|64;غطاء عدسة احتياطي بمقاسات|Spare Lens Cap Set|32"],
["seasonal","موسمي وهدايا","SEASON","علب هدايا قابلة للطي|Foldable Gift Boxes Set|42;أكياس هدايا ورقية أصلية|Original Paper Gift Bags|35;بطاقات تهنئة فارغة أنيقة|Blank Greeting Cards Set|29;أشرطة تغليف هدايا ملونة|Colorful Gift Wrapping Ribbons|27;منظم زينة موسمية صندوق|Seasonal Decoration Storage Box|58;أضواء زينة بطارية آمنة|Battery Decorative String Lights|49;أغطية أكواب ورقية للمناسبات|Party Paper Cup Covers|26;بالونات ورقية زخرفية قابلة للطي|Foldable Paper Party Decorations|38;حقيبة هدايا قماشية قابلة لإعادة الاستخدام|Reusable Fabric Gift Bag|36;ملصقات تغليف هدايا أصلية|Original Gift Wrap Stickers|25"],
];

const PCTS = [11, 11.5, 12, 12.5, 13, 14, 10.5, 12, 11.5, 13.5];
function makeProduct(cat, catAr, prefix, item, idx, startAt) {
  const [nameAr, nameEn, landedRaw] = item.split("|");
  const landed = Number(landedRaw);
  const pct = PCTS[idx % PCTS.length];
  const priceSar = Math.round((landed / (1 - pct / 100)) * 100) / 100;
  const demand = 3 + (idx % 3); const competition = 2 + (idx % 3);
  const shippingEase = 3 + ((idx + 1) % 3); const risk = 1 + (idx % 2);
  const sku = `DROP-${prefix}-${String(startAt + idx + 1).padStart(3, "0")}`;
  return {
    sku, category: cat, categoryAr: catAr, nameAr, nameEn,
    status: "draft_supplier_sample_required", type: "physical_dropshipping_candidate",
    aiName: true, aiPrice: true,
    image: { aiGeneratedOriginalOnly: true, status: "to_generate_or_license",
      coverPath: `dashboard/covers-drop/${sku.toLowerCase()}.png`,
      prompt: `Original e-commerce product photo of ${nameEn.toLowerCase()}, clean light background, no brand logos, no people, honest scale, soft daylight` },
    landedCostHypothesisSar: landed, ourPct: pct, priceSar,
    ourShareSar: Math.round((priceSar - landed) * 100) / 100, currency: "SAR",
    demand, competition, shippingEase, risk,
    compliance: "منتج عام بلا علامات مقلدة أو ادعاءات طبية؛ فحص سلامة ووسم لغة السوق والعينة قبل البيع، وشهادات السوق عند الحاجة",
    supplier: { status: "unverified", required: ["identity","quote_landed_cost","sample","quality_check","rights_no_counterfeit","export_compliance"] },
    shipping: { required: ["tracked_delivery","delivery_time_by_market","returns_address_or_process"] },
    customs: { required: ["hs_code_broker_review","duty_and_vat_estimate","restricted_goods_check"] },
    returns: { required: ["clear_policy_before_publish","defect_and_damage_process"] },
    gates: ["verified_supplier","sample_passed","landed_cost_confirmed","compliance_passed",
      "original_images","owner_approval_before_publish_or_purchase"],
    languages: LANGUAGE_CODES, channels: ["tiktok","instagram","youtube","x"], profitPromise: false,
  };
}
const EXTRA = [];
for (const [cat, catAr, prefix, list] of GROUPS) {
  const items = list.split(";");
  const startAt = BASE40.filter((p) => p.category === cat).length;
  items.forEach((item, i) => EXTRA.push(makeProduct(cat, catAr, prefix, item, i, startAt)));
}
const PRODUCTS200 = [...BASE40, ...EXTRA];
const CATEGORIES200 = [...new Set(PRODUCTS200.map((p) => p.category))];

// Demand-scout agent strategies. Sources: official API / licensed feed /
// platform insights / owner-supplied only. Cadence every minute for allowed
// signals; output is ranked drafts for owner review, never auto-buy/publish.
const SCOUT_STRATEGIES = [
  { id:"trend_velocity", agent:"TrendScout", cadence:"every_minute", signals:["official_trend_api","platform_insights"], rule:"طلب يرتفع 3 دورات متتالية دون قفزة مصطنعة", action:"queue_draft" },
  { id:"search_intent", agent:"SearchScout", cadence:"every_minute", signals:["licensed_keyword_feed","owner_search_console"], rule:"نية شراء واضحة وحجم بحث مستقر", action:"queue_draft" },
  { id:"problem_solution", agent:"ProblemScout", cadence:"every_minute", signals:["platform_insights","owner_supplied"], rule:"مشكلة يومية متكررة وحل يظهر في فيديو قصير", action:"content_angle_draft" },
  { id:"visual_demo", agent:"ContentScout", cadence:"every_minute", signals:["platform_insights"], rule:"قبل/بعد صادق بعينة حقيقية فقط", action:"video_script_draft" },
  { id:"margin_band", agent:"MarginScout", cadence:"every_minute", signals:["verified_supplier_quotes"], rule:"نسبتنا 10-15% بعد كل التكاليف وسعر تنافسي", action:"approve_draft_or_escalate" },
  { id:"light_shipping", agent:"ShippingScout", cadence:"every_minute", signals:["carrier_api","supplier_quotes"], rule:"خفيف صغير متتبع وإرجاع واضح", action:"rank_boost" },
  { id:"low_returns", agent:"QualityScout", cadence:"daily_review", signals:["sample_results","owner_returns_data"], rule:"مقاس/خامة واضحة تقلل الإرجاع", action:"rank_boost_or_block" },
  { id:"competition_gap", agent:"CompetitorScout", cadence:"every_minute", signals:["licensed_feed","platform_insights"], rule:"منافسة متوسطة وفجوة وصف/لغة/خدمة", action:"queue_draft" },
  { id:"seasonal", agent:"SeasonScout", cadence:"daily_review", signals:["official_calendar","licensed_feed"], rule:"موسم قادم قبل 45-60 يوماً مع شحن واقعي", action:"seasonal_draft" },
  { id:"bundle", agent:"BundleScout", cadence:"daily_review", signals:["owner_sales_data"], rule:"حزمة ترفع قيمة السلة دون إخفاء السعر", action:"bundle_draft" },
  { id:"localization_gap", agent:"LanguageScout", cadence:"daily_review", signals:["platform_insights"], rule:"طلب بلغة من 12 لغة ووصف محلي ضعيف عند المنافسين", action:"localized_draft_native_review" },
  { id:"supplier_reliability", agent:"SupplierScout", cadence:"every_minute", signals:["verified_supplier_api","owner_supplied"], rule:"مورد موثق وعينة وشهادات وحقوق مؤكدة", action:"gate_check_only" },
];

function validate200(products = PRODUCTS200) {
  const problems = []; const skus = new Set();
  if (products.length !== 200) problems.push(`count:${products.length}`);
  for (const p of products) {
    if (skus.has(p.sku)) problems.push(`duplicate:${p.sku}`); skus.add(p.sku);
    if (!(p.ourPct >= 10 && p.ourPct <= 15)) problems.push(`pct:${p.sku}`);
    if (!p.status.startsWith("draft")) problems.push(`not_draft:${p.sku}`);
    if (!p.gates.includes("sample_passed")) problems.push(`gate:${p.sku}`);
    const text = `${p.nameAr} ${p.nameEn}`.toLowerCase();
    if (BLOCKED.some((t) => text.includes(t))) problems.push(`blocked:${p.sku}`);
  }
  return { ok: problems.length === 0, problems, count: products.length,
    categories: CATEGORIES200.length };
}

// Hourly marketing within platform limits: prepare content every hour in
// active Riyadh hours, rotate product/language/channel, but publishing caps
// per platform per day are hard limits. No spam, no duplicate posts, paid
// ads only with owner budget. Bot is first every day.
const HOURLY_CAPS = { instagram: 3, tiktok: 3, youtube: 2, x: 4 };
function hourlyMarketingSchedule({ date = "2027-01-03" } = {}) {
  const channels = ["instagram","tiktok","youtube","x"];
  const ranked = [...PRODUCTS200].map((p) => ({ p, e: evaluate(p) }))
    .sort((a,b) => b.e.score - a.e.score).map((x) => x.p);
  const used = { instagram:0, tiktok:0, youtube:0, x:0 };
  const slots = [];
  for (let hour = 9; hour <= 23; hour++) {
    const i = hour - 9;
    const channel = channels[i % channels.length];
    const isBot = i === 0;
    const product = isBot ? FEATURED_FIRST : ranked[i % ranked.length];
    const canPublish = used[channel] < HOURLY_CAPS[channel];
    if (canPublish) used[channel]++;
    slots.push({
      date, timeRiyadh: `${String(hour).padStart(2,"0")}:00`, timezone: "Asia/Riyadh",
      channel, language: LANGUAGE_CODES[i % LANGUAGE_CODES.length],
      format: channel === "instagram" ? (i % 2 ? "story" : "reel")
        : channel === "x" ? "post" : "short_video",
      productSku: product.sku, productNameAr: product.nameAr, featuredBot: isBot,
      action: canPublish ? "publish_or_schedule_within_platform_limit"
        : "prepare_draft_only_daily_cap_reached",
      status: "draft_requires_owner_and_platform_approval",
      rules: ["no_spam","no_duplicate_content","original_or_licensed_media",
        "paid_ads_owner_budget_only","risk_warning_for_bot","no_profit_promises"],
    });
  }
  return { date, cadence: "hourly_active_hours_09_23_riyadh", capsPerDay: HOURLY_CAPS,
    slots, publishableSlots: slots.filter((s) => s.action.startsWith("publish")).length,
    note: "محتوى كل ساعة في الأوقات النشطة بتناوب منتج ولغة وقناة، والنشر الفعلي ضمن حد كل منصة اليومي فقط؛ الباقي مسودات، بلا سبام أو تكرار." };
}

function createDropshipping200() {
  return {
    mode: "dry_run_drafts_only", publishingEnabled: false, purchasingEnabled: false,
    featuredFirst: FEATURED_FIRST, categories: CATEGORIES200, languages: LANGUAGE_CODES,
    scoutStrategies: SCOUT_STRATEGIES,
    storefrontOrder: () => [FEATURED_FIRST, ...PRODUCTS200],
    products: () => PRODUCTS200.map((p) => ({ ...p })),
    byCategory: (c) => PRODUCTS200.filter((p) => p.category === c),
    validate: () => validate200(),
    ranked: () => PRODUCTS200.map((p) => ({ ...evaluate(p), product: p }))
      .sort((a,b) => b.score - a.score),
    topOpportunities: (n = 20) => PRODUCTS200.map((p) => ({ ...evaluate(p),
      nameAr: p.nameAr, priceSar: p.priceSar, category: p.category }))
      .sort((a,b) => b.score - a.score).slice(0, n),
    minuteScoutCycle: () => ({ intervalMs: 60000,
      sourcePolicy: "official_api_or_licensed_or_platform_insights_or_owner_supplied_only",
      strategies: SCOUT_STRATEGIES.length, evaluated: PRODUCTS200.length,
      strong: PRODUCTS200.map(evaluate).filter((e) => e.score >= 75).length,
      action: "ranked_drafts_for_owner_supplier_sample_review_only" }),
    hourlyMarketingSchedule,
    contentPlan: (sku) => {
      const p = sku === FEATURED_FIRST.sku ? FEATURED_FIRST
        : PRODUCTS200.find((x) => x.sku === sku);
      if (!p) return { ok:false, reason:"unknown_sku" };
      return { ok:true, sku, status:"draft_requires_owner_approval",
        channels:["tiktok","instagram","youtube","x"], languages: LANGUAGE_CODES,
        angles:[`مشكلة يومية يحلها ${p.nameAr}`,"تجربة عينة حقيقية بعد وصولها","مقارنة صادقة بالمقاسات والخامة"],
        forbidden:["صور أو علامات مقلدة","ادعاءات طبية","وعود نتائج أو ربح","نشر بيع قبل العينة والامتثال"] };
    },
    summary: () => ({ featuredFirst: FEATURED_FIRST.sku, total: PRODUCTS200.length,
      categories: CATEGORIES200.length,
      byCategory: Object.fromEntries(CATEGORIES200.map((c) =>
        [c, PRODUCTS200.filter((p) => p.category === c).length])),
      pctRange: [Math.min(...PRODUCTS200.map((p)=>p.ourPct)),
        Math.max(...PRODUCTS200.map((p)=>p.ourPct))],
      languages: LANGUAGE_CODES.length, scoutStrategies: SCOUT_STRATEGIES.length,
      status: "bot_first_then_200_drafts_sample_required" }),
  };
}
module.exports = { createDropshipping200, PRODUCTS200, CATEGORIES200, FEATURED_FIRST,
  SCOUT_STRATEGIES, validate200, hourlyMarketingSchedule };
