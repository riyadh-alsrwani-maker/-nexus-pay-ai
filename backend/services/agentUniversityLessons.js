"use strict";

const lessons = Object.freeze({
    evidence: {
        title: "التحقق من الأدلة",
        objective: "ربط الادعاءات في تقارير NEXUS بمصادر قابلة للتحقق.",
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
        objective: "تحسين استخدام واجهات NEXUS بالعربية والإنجليزية.",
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
    market_bot: {
        title: "اختبار بوت الأسواق الورقي",
        objective: "دراسة مؤشرات الأسواق والعملات الرقمية والتحقق من فرضيات محاكاة البوت.",
        brief: "Design a historical replay study on fictional market data. Cover lot and contract sizing, data leakage, fees, slippage, and validation against a simple baseline. Use no real orders or investment recommendations.",
        checkpoint: "خطة تجربة خارج العينة مع فرضيات الرسوم والانزلاق وحالات التوقف."
    },
    reporting: {
        title: "التقارير القابلة للمراجعة",
        objective: "إيصال النتائج والشكوك والخطوة التالية بوضوح للمالك.",
        brief: "Draft a concise executive report from synthetic observations. Separate evidence, uncertainty, and decisions that require owner review.",
        checkpoint: "تقرير يفصل النتائج المثبتة عن الفرضيات والقرارات."
    }
});

function lessonPrompt(lesson) {
    return `Academic sandbox exercise for NEXUS PAY AI. ${lesson.brief}
Return a written submission with four sections: Project objective, Proposed work, Verification checks, and Limitations.
Use hypothetical or supplied public evidence only. Clearly label unverified results. No changes, commands, external actions, or financial commitments.`;
}

module.exports = { lessons, lessonPrompt };
