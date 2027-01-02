# إكمال الأتمتة — ما فعله الوكلاء وما ينتظر المالك فقط

## اكتمل آلياً
- حزم تسليم v2 غنية للمنتجات الرقمية الستة في `product-delivery-v2/` مع أغلفة PNG في `dashboard/covers-v2/`.
- كتالوج AI في `catalog.json`: اسم وصورة وسعر ووصف وSEO لكل منتج. الرقمي بالأسعار المعتمدة (149/299/199/249/179 ريال، والبوت 1875 ريال = 500 دولار). دروبشيبينغ مسودات بنسبة 11–14% داخل حد 10–15%، بانتظار مورد موثق.
- Shopify: تحقق حي أن المنتجات الست DRAFT بلا ملف أو صورة مرفقة. جُلبت روابط إرفاق Digital Products لكل منتج (أدناه).
- خادم ترخيص جاهز للنشر: `backend/services/licensing/server.js` مع حفظ دائم واختبار محلي، بلا أسرار في الكود.
- خطة Strategy Tester وديمو ومراقبة في `STRATEGY_TESTER_DEMO_PLAN_AR.md`.
- مسودات محتوى أربع لغات موجودة في `docs/launch/SOCIAL_LAUNCH_PACK.md` و`docs/social-channels/`.

## عائق Shopify الموثق
أداة Shopify المتاحة لا تستقبل ملفاً من المحادثة؛ `upload-digital-product-file` يعيد رابط إدارة فقط، و`upload_file` يعيد رابط Content → Files. النشر يرفض منتجاً بلا ملف مرفق. لذلك لم يُنشر شيء بلا تسليم.
روابط الإرفاق (يفتحها المالك، Add asset، يختار ZIP المقابل من `product-delivery-v2/`، ويرفع الغلاف من `dashboard/covers-v2/`):
- قوالب محتوى: https://admin.shopify.com/store/q0ek0y-h5/apps/digital-downloads/products/9866337583276
- لوحة وكلاء: https://admin.shopify.com/store/q0ek0y-h5/apps/digital-downloads/products/9866337943724
- دليل وكلاء: https://admin.shopify.com/store/q0ek0y-h5/apps/digital-downloads/products/9866338173100
- مسلسلات قصيرة: https://admin.shopify.com/store/q0ek0y-h5/apps/digital-downloads/products/9866338500780
- دليل مخاطر: https://admin.shopify.com/store/q0ek0y-h5/apps/digital-downloads/products/9866338828460
- NexusGridAI Pro: https://admin.shopify.com/store/q0ek0y-h5/apps/digital-downloads/products/9866343743660
- ملفات/أغلفة عامة: https://admin.shopify.com/store/q0ek0y-h5/content/files
بعد الإرفاق يقول المالك «تم» فيتحقق الوكيل بـ`get-digital-product` ثم ينشر بـ`publish-digital-product` ويعيد التحقق.

## ربط المنصات — خطوات مالك آمنة بلا كلمات مرور في المحادثة
- سلة: تطبيق في بوابة شركاء سلة بصلاحيات منتجات/طلبات + offline_access، رابط إعادة توجيه Muse كما أُرسل سابقاً، ثم رابط الربط الآمن. لا مفاتيح في المحادثة أو GitHub.
- زد: تطبيق خاص في لوحة شركاء زد، Callback مطابق حرفياً، صلاحيات منتجات/طلبات؛ زد يستخدم رمزين (Authorization + X-Manager-Token) فيحتاج محولاً مخصصاً بعد الربط.
- TikTok/YouTube/X: تسجيل دخول المالك وربط الحساب عبر خدمة نشر أو المتصفح؛ الوكلاء جهزوا المسودات والجدول. لا نشر قبل ربط وموافقة نص/وسائط.
- Instagram متصل (alsrwaniriyadh31) وShopify متصل (MIRACLE).

## خادم الترخيص — نشر
متغيرات بيئة على الخادم فقط: `LICENSE_PEPPER`, `LICENSE_SIGNING_KEY`, `LICENSE_ADMIN_TOKEN`, اختياري `PORT`, `LICENSE_DB_PATH`. شغّل `node backend/services/licensing/server.js` خلف HTTPS. نقاط: `GET /health`, `POST /license/activate`, `POST /license/validate`, وإدارة محمية `/admin/issue|revoke|renew|reset-seat`. يحتاج المالك: اختيار استضافة ودومين وإدخال الأسرار في مدير أسرار الاستضافة، ثم اختبار من الطرفين مع EA قبل بيع البوت.

## ينتظر المالك فقط
1. إرفاق ZIP والغلاف لكل منتج Shopify من الروابط أعلاه (أو اعتماد استضافة ملفات خارجية برابط مشاركة).
2. إكمال ربط سلة، ثم زد، وتسجيل دخول TikTok/YouTube/X.
3. اختيار استضافة خادم الترخيص وإدخال أسراره هناك.
4. تشغيل Strategy Tester على جهاز MT5 أو اعتماد نتائجه، وديمو 7 أيام.
لا ادعاء إكمال هذه الخطوات قبل حدوثها فعلياً.
