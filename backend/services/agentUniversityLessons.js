"use strict";

const lessons = Object.freeze({
    foundations_programming: {
        title: "البرمجة · التجريد والاختبارات",
        references: [{ title: "Structure and Interpretation of Computer Programs · JavaScript", url: "https://sicp.sourceacademy.org/" },
            { title: "Node.js Test Runner", url: "https://nodejs.org/docs/latest-v22.x/api/test.html" }],
        objective: "فصل قواعد فحص الفواتير عن قراءة الملفات وعرض النتائج.",
        brief: "Study abstraction and data representation. Draft a pure validation function for synthetic invoices, its input and output contract, and three node:test cases including malformed input. Do not claim the tests ran.",
        checkpoint: "مواصفة دالة وثلاث حالات اختبار قابلة للتنفيذ."
    },
    foundations_ai: {
        title: "تطوير الذكاء الاصطناعي · تقييم النماذج",
        references: [{ title: "Deep Learning · Goodfellow, Bengio and Courville", url: "https://www.deeplearningbook.org/" },
            { title: "Hugging Face LLM Course", url: "https://huggingface.co/learn/llm-course/chapter1/1" }],
        objective: "قياس دقة وكلاء MIRACLE وزمن الاستجابة قبل تغيير النموذج.",
        brief: "Design a synthetic benchmark with a baseline, a held-out test set and a rubric for correctness, unsupported claims and latency. Propose one measurable prompt or model improvement.",
        checkpoint: "خطة تقييم قابلة للتكرار، مع معيار قبول وحدّ للفشل."
    },
    foundations_science: {
        title: "البحث العلمي · الإحصاء وإعادة التجربة",
        references: [{ title: "An Introduction to Statistical Learning", url: "https://www.statlearning.com/" },
            { title: "Center for Open Science · Preregistration", url: "https://www.cos.io/initiatives/prereg" }],
        objective: "صياغة فرضية قابلة للدحض وتحديد طريقة قياسها قبل التجربة.",
        brief: "Write a preregistered comparison of two synthetic MIRACLE workflows. Specify the hypothesis, data split, metric, confounders, and replication steps. Separate observations from hypotheses.",
        checkpoint: "بروتوكول تجربة ومقاييس وتحليل للانحياز وحدود الاستنتاج."
    },
    foundations_revenue: {
        title: "ريادة الأعمال · اختيار أول خدمة مدفوعة",
        references: [{ title: "OpenStax · Entrepreneurship", url: "https://openstax.org/details/books/entrepreneurship" }],
        objective: "تحديد شريحة أول عميل واختبار الاستعداد للدفع دون إنفاق.",
        brief: "Draft a pilot offer for the MIRACLE invoice readiness checker. Define the buyer, scope, cost assumptions and a measurable willingness-to-pay test. Distinguish quotes and forecasts from collected revenue. Do not contact anyone.",
        checkpoint: "عرض تجريبي ومعيار واضح للمتابعة أو التوقف."
    },
    nexus_engineering: {
        references: [{ title: "Node.js release and LTS schedule", url: "https://nodejs.org/en/about/previous-releases" }, { title: "WCAG 2.2", url: "https://www.w3.org/TR/WCAG22/" }],
        title: "هندسة البرمجيات · تطوير MIRACLE",
        objective: "اقتراح تحسين لوحدة داخل المشروع وتحديد كيفية اختباره.",
        brief: "Draft a sandbox implementation plan for a bilingual, read-only opportunity dashboard. Specify the API contract, tests, and rollback criteria. Do not modify production.",
        checkpoint: "مواصفة تطوير وحالات اختبار ومقاييس قبول."
    },
    nexus_finance: {
        title: "الذكاء المالي · مراجعة البيانات",
        objective: "تصميم ضوابط مقارنة السجلات المالية ببيانات اصطناعية.",
        brief: "Design a reconciliation exercise with synthetic amounts and no external transactions. Explain discrepancies, rounding, and review gates.",
        checkpoint: "جدول مطابقة ومقاييس دقة ومسار مراجعة."
    },
    specialty_incubator: {
        title: "اكتشاف التخصصات الجديدة وتطوير مناهجها",
        objective: "تحويل حاجة جديدة مثبتة إلى مقترح تخصص قابل للاختبار داخل MIRACLE.",
        references: [{ title: "NIST AI Risk Management Framework", url: "https://www.nist.gov/itl/ai-risk-management-framework" }],
        brief: "Propose one emerging specialty. Identify the evidenced need, prerequisites, three sandbox lessons, an assessment, and a pilot project. Specify safe scope and what an independent reviewer must verify before catalog admission. Never invent evidence or activate the proposed role.",
        checkpoint: "مقترح تخصص يتضمن مصادر قابلة للتحقق، ومنهجاً، وتمريناً، ومعايير قبول."
    },
    nexus_agent_design: {
        references: [{ title: "NIST AI Risk Management Framework", url: "https://www.nist.gov/itl/ai-risk-management-framework" }],
        title: "هندسة الوكلاء · تصميم وكيل جديد",
        objective: "إعداد مواصفة لوكيل متخصص يمكن للمالك مراجعتها قبل إدراجه في سجل التشغيل.",
        brief: "Draft a specialized MIRACLE agent specification with role, least-privilege permissions, inputs, outputs, a synthetic benchmark, and criteria for owner approval. Do not activate any capability.",
        checkpoint: "مواصفة دور وصلاحيات واختبار قابل للتكرار."
    },
    evidence: {
        title: "التحقق من الأدلة",
        objective: "ربط الادعاءات في تقارير MIRACLE بمصادر قابلة للتحقق.",
        brief: "Compare the provenance and limitations of two hypothetical public sources. Give an evidence matrix and identify unsupported claims.",
        checkpoint: "جدول أدلة يبيّن المصدر، وتاريخ البيانات، وما تؤيده وما يبقى مجهولًا."
    },
    product: {
        title: "اختبار جدوى منتج رقمي",
        objective: "تحويل مشكلة قابلة للملاحظة إلى تجربة منخفضة التكلفة.",
        brief: "Design a zero-spend validation experiment for a fictional digital service. State the user need, success threshold, and stop criterion.",
        checkpoint: "فرضية قابلة للقياس وخطة تجربة وحدّ نجاح واضح."
    },
    accessibility: {
        title: "واجهة متاحة باللغتين",
        objective: "تحسين استخدام واجهات MIRACLE بالعربية والإنجليزية.",
        brief: "Write a manual test plan for a fictional bilingual interface. Cover keyboard navigation, mobile width, direction, and accessible names.",
        checkpoint: "حالات اختبار قابلة للتكرار مع النتائج المتوقعة."
    },
    data_quality: {
        title: "جودة البيانات المالية والسوقية",
        objective: "اكتشاف البيانات القديمة والمكررة والناقصة قبل التحليل.",
        brief: "Propose quality checks for a synthetic market dataset. Distinguish missing, outdated, and verified observations.",
        checkpoint: "قواعد تحقق وعينات اختبار لحالات البيانات غير الصالحة."
    },
    operations: {
        title: "موثوقية تشغيل الوكلاء",
        objective: "اختبار التعافي من فشل المهام ومنع تكرارها.",
        brief: "Draft a recovery rehearsal for a synthetic task queue with an expired lease and a temporarily unavailable model.",
        checkpoint: "خطوات رصد الفشل والتعافي دون تكرار نتائج المهام."
    },
    security_policy: {
        title: "خصوصية التقارير والبيانات",
        objective: "حماية بيانات المالك والعملاء قبل مشاركة أي تقرير.",
        brief: "Review a fictional reporting workflow for defensive privacy controls, access restrictions, and data minimization.",
        checkpoint: "قائمة تحقق للصلاحيات والحقول الحساسة وسجل التدقيق."
    },
    research_methods: {
        title: "منهجية دراسة الفرص والأسواق",
        objective: "تحديد الاحتياجات بالاستناد إلى مؤشرات عامة وفرضيات قابلة للاختبار.",
        brief: "Design a comparison of two hypothetical markets using public indicators and a plan to verify assumptions without demographic stereotypes.",
        checkpoint: "سؤال بحث ومؤشرات ومصادر محتملة وحدود الاستنتاج."
    },
    store_teardown: {
        title: "تشريح المتجر الناجح",
        objective: "استخراج بنية صفحة منتج ناجحة دون نسخ نصوصها أو صورها أو علامتها.",
        brief: "Given a supplied store analysis (section order, offer, prices, trust elements, payments), explain why each section exists, which customer doubt it answers, and how to rebuild the same structure with original copy and images for a different product. List anything that cannot be verified from the page (sales, ad spend, review authenticity).",
        checkpoint: "خريطة أقسام مع سبب كل قسم، وما لا يمكن التحقق منه."
    },
    offer_design: {
        title: "تصميم العرض والتسعير الخليجي",
        objective: "بناء عرض صادق بعملة محلية: سعر، خصم حقيقي، باقة أو هدية، وشحن.",
        brief: "Design an offer for a fictional product sold in Saudi Arabia, the UAE and Egypt. Price in SAR, AED and EGP with local rounding, show VAT treatment (15% KSA, 5% UAE, 14% Egypt) as an assumption to verify, compare a bundle with a gift, and state the real end date of any sale. Do not invent reference prices, review counts or stock levels.",
        checkpoint: "جدول أسعار بالعملات الثلاث وتاريخ انتهاء حقيقي وافتراضات الضريبة."
    },
    arabic_product_copy: {
        title: "كتابة صفحة المنتج بالعربية",
        objective: "كتابة عنوان ووصف وفوائد وأسئلة شائعة بعربية واضحة تناسب الخليج.",
        brief: "Write an Arabic product page for a fictional product: headline, three benefits, specifications, FAQ about delivery, cash on delivery and returns. Keep claims verifiable, avoid medical or earnings promises, and provide a short English version for review.",
        checkpoint: "مسودة صفحة عربية قابلة للمراجعة مع قائمة الادعاءات التي تحتاج دليلًا."
    },
    mena_payments_logistics: {
        title: "الدفع والشحن في الخليج وإفريقيا",
        objective: "اختيار طرق الدفع والشحن المناسبة لكل دولة مع ذكر المصدر وتاريخه.",
        brief: "For Saudi Arabia, UAE, Kuwait, Qatar, Bahrain, Oman, Egypt, Morocco, Nigeria and Kenya, draft a table of likely payment methods (cash on delivery, cards, Mada, Apple Pay, BNPL such as Tabby or Tamara, mobile money such as M-Pesa) and delivery expectations. Mark every row as an assumption until a dated public source confirms it.",
        checkpoint: "جدول دول مع مصدر وتاريخ لكل سطر."
    },
    honest_conversion: {
        title: "رفع التحويل بصدق",
        objective: "تحسين التحويل دون تقييمات مختلقة أو استعجال وهمي.",
        brief: "Audit a supplied product page for conversion and consumer-protection risk. Flag fake urgency (timers that reset, invented stock warnings), unverifiable reviews and misleading reference prices, and propose honest replacements: real delivery dates, verified buyer reviews, clear returns and real sale end dates.",
        checkpoint: "قائمة مخاطر وبدائل صادقة قابلة للقياس."
    },
    commerce_capstone: {
        title: "مشروع تخرج: إطلاق متجر لسوق خليجي",
        objective: "خطة إطلاق متكاملة من تحليل متجر ناجح إلى صفحة أصلية واختبار قابل للقياس.",
        brief: "Combine a store teardown, an honest offer, Arabic copy, payments and delivery into a launch plan for one Gulf or African market. Define one A/B test with a pre-registered metric and sample size, and the data needed before scaling ads. Do not spend, publish or contact anyone.",
        checkpoint: "خطة إطلاق واختبار مسجّل مسبقًا يراجعها الأستاذ."
    },
    reporting: {
        title: "التقارير القابلة للمراجعة",
        objective: "إيصال النتائج والشكوك والخطوة التالية بوضوح للمالك.",
        brief: "Draft a concise executive report from synthetic observations. Separate evidence, uncertainty, and decisions that require owner review.",
        checkpoint: "تقرير يفصل النتائج المثبتة عن الفرضيات والقرارات."
    }
});

function lessonPrompt(lesson, specialty) {
    const references = (lesson.references ?? []).map(reference => reference.title + " — " + reference.url).join("; ");
    return `Academic sandbox exercise for MIRACLE. ${lesson.brief}
${specialty ? "Apply this to the following specialty: " + specialty : ""}
${references ? "Reference pointers for reviewer verification: " + references + ". Do not claim to have read linked material unless supplied." : ""}
Return a written submission with four sections: Project objective, Proposed work, Verification checks, and Limitations.
Use hypothetical or supplied public evidence only. Clearly label unverified results. No changes, commands, external actions, or financial commitments.`;
}

const sharedCourses = Object.freeze(["foundations_programming", "foundations_ai", "foundations_science", "foundations_revenue"]);
module.exports = { lessons, lessonPrompt, sharedCourses };
