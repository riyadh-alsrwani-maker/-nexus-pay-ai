"use strict";

// The films the ad team can use, each with a caption that has passed the honest auditor. A film and its caption always travel together.
const NOTICE = "محتوى تعليمي، والتداول قد يؤدي إلى خسارة رأس المال.";
const TAGS = "#تعلم_التداول #إدارة_المخاطر #ذكاء_اصطناعي";
const TOPICS = [
    { id: "auditor", title: "المراجع الذي لا يجامل", film: "auditor.mp4", shows: "غرفة الوكلاء، ثم المراجع يقرأ تقريره: لا تعِدوا أحدًا بربح من هذه الغرفة",
        caption: "ثمانية وكلاء ذكاء اصطناعي يتداولون بمال وهمي أمام الجميع. ثم أضفنا تاسعًا، وظيفته أن يقول لنا أين فشلنا.\nالغرفة مفتوحة مجانًا، والرابط في الصفحة." },
    { id: "losses", title: "سبع خسارات", film: "losses.mp4", shows: "عمودان ينقصان: مخاطرة 10 من كل 100 تفقد نصف الحساب بعد سبع خسارات، ومخاطرة 1 تحتاج 69",
        caption: "كم خسارة متتالية تكفي ليضيع نصف حساب التداول؟ من يخاطر بـ10 من كل 100 تكفيه سبع. ومن يخاطر بـ1 يحتاج 69.\nاحسب رقمك مجانًا، والرابط في الصفحة." },
    { id: "city", title: "مدينة الوكلاء", film: "city.mp4", shows: "مدينة أبراج في الثلج، كل برج وكيل، ولونه قراره: ذهبي اجتاز، وأحمر منع",
        caption: "كل برج هنا وكيل ذكاء اصطناعي، ولونه هو قراره: ذهبي إن اجتازت الفكرة، وأحمر إن منعها الحارس. تداول بمال وهمي، أمامك.\nادخل المدينة مجانًا من الرابط في الصفحة." },
    { id: "hammer", title: "ماذا تقول المطرقة؟", film: "hammer.mp4", shows: "شمعة تنزل ثم تعود فتتكون المطرقة، ثم نتيجة اختبارها على 468 سهمًا",
        caption: "شمعة نزلت ثم عادت، ويسمونها المطرقة. جرّبناها على 468 سهمًا: بعدها سار السعر كأي يوم عادي تقريبًا.\nالشمعة تخبرك بما حدث، لا بما سيحدث. تعلّم قراءة شموع التداول مجانًا من الرابط في الصفحة." },
    { id: "guard", title: "لماذا رفض الحارس؟", film: "guard.mp4", shows: "الوكلاء يعملون على فكرة، ثم يضيء الحارس الطاولة بالأحمر ويمنعها",
        caption: "الفكرة أعجبت الوكلاء، والحارس منعها لأن شرطًا واحدًا لم يتحقق. في التداول، أهم قرار قد يكون الذي لا تتخذه.\nشاهد الغرفة مجانًا من الرابط في الصفحة." }
].map(topic => ({ ...topic, kind: "academy", tail: `${NOTICE}\n${TAGS}` }));

// Ads for products in the owner's stores. List only what a customer can buy today, and only facts from its own page.
const PRODUCT_TOPICS = [
    { id: "guide-profit", title: "احسب ربحك قبل أن تفتح متجرك", film: "guide-profit.mp4", shows: "عمود يمثل 100 ريال، تُخصم منه 45 للمنتج و20 للشحن و25 للإعلان، ويبقى 10",
        product: { name: "دليل إطلاق متجرك الإلكتروني", price: 49, url: "https://q0ek0y-h5.myshopify.com/products/store-launch-guide" }, word: "دليل",
        caption: "بعت بـ100 ريال؟ لا تفرح قبل ما تحسب.\nالمنتج 45، والشحن 20، والإعلان 25. كم بقي لك؟\nالمعادلة كاملة في «دليل إطلاق متجرك الإلكتروني»: 14 صفحة بـ49 ريالًا.\nاكتب «دليل» في التعليقات ونرسل لك الرابط.",
        tail: "#تجارة_إلكترونية #سلة #زد #متجر_إلكتروني #السعودية" }
].map(topic => ({ ...topic, kind: "product" }));

const ALL = [...TOPICS, ...PRODUCT_TOPICS].map(topic => ({ ...topic, body: topic.caption, caption: `${topic.caption}\n${topic.tail}` }));
module.exports = { TOPICS: ALL, NOTICE, TAGS };
