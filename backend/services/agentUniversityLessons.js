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
        objective: "قياس دقة وكلاء NEXUS وزمن الاستجابة قبل تغيير النموذج.",
        brief: "Design a synthetic benchmark with a baseline, a held-out test set and a rubric for correctness, unsupported claims and latency. Propose one measurable prompt or model improvement.",
        checkpoint: "خطة تقييم قابلة للتكرار، مع معيار قبول وحدّ للفشل."
    },
    foundations_science: {
        title: "البحث العلمي · الإحصاء وإعادة التجربة",
        references: [{ title: "An Introduction to Statistical Learning", url: "https://www.statlearning.com/" },
            { title: "Center for Open Science · Preregistration", url: "https://www.cos.io/initiatives/prereg" }],
        objective: "صياغة فرضية قابلة للدحض وتحديد طريقة قياسها قبل التجربة.",
        brief: "Write a preregistered comparison of two synthetic NEXUS workflows. Specify the hypothesis, data split, metric, confounders, and replication steps. Separate observations from hypotheses.",
        checkpoint: "بروتوكول تجربة ومقاييس وتحليل للانحياز وحدود الاستنتاج."
    },
    foundations_revenue: {
        title: "ريادة الأعمال · اختيار أول خدمة مدفوعة",
        references: [{ title: "OpenStax · Entrepreneurship", url: "https://openstax.org/details/books/entrepreneurship" }],
        objective: "تحديد شريحة أول عميل واختبار الاستعداد للدفع دون إنفاق.",
        brief: "Draft a pilot offer for the NEXUS invoice readiness checker. Define the buyer, scope, cost assumptions and a measurable willingness-to-pay test. Distinguish quotes and forecasts from collected revenue. Do not contact anyone.",
        checkpoint: "عرض تجريبي ومعيار واضح للمتابعة أو التوقف."
    },
    nexus_engineering: {
        references: [{ title: "Node.js release and LTS schedule", url: "https://nodejs.org/en/about/previous-releases" }, { title: "WCAG 2.2", url: "https://www.w3.org/TR/WCAG22/" }],
        title: "هندسة البرمجيات · تطوير NEXUS",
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
        objective: "تحويل حاجة جديدة مثبتة إلى مقترح تخصص قابل للاختبار داخل NEXUS.",
        references: [{ title: "NIST AI Risk Management Framework", url: "https://www.nist.gov/itl/ai-risk-management-framework" }],
        brief: "Propose one emerging specialty. Identify the evidenced need, prerequisites, three sandbox lessons, an assessment, and a pilot project. Specify safe scope and what an independent reviewer must verify before catalog admission. Never invent evidence or activate the proposed role.",
        checkpoint: "مقترح تخصص يتضمن مصادر قابلة للتحقق، ومنهجاً، وتمريناً، ومعايير قبول."
    },
    nexus_agent_design: {
        references: [{ title: "NIST AI Risk Management Framework", url: "https://www.nist.gov/itl/ai-risk-management-framework" }],
        title: "هندسة الوكلاء · تصميم وكيل جديد",
        objective: "إعداد مواصفة لوكيل متخصص يمكن للمالك مراجعتها قبل إدراجه في سجل التشغيل.",
        brief: "Draft a specialized NEXUS agent specification with role, least-privilege permissions, inputs, outputs, a synthetic benchmark, and criteria for owner approval. Do not activate any capability.",
        checkpoint: "مواصفة دور وصلاحيات واختبار قابل للتكرار."
    },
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
        brief: "Design a historical replay study on fictional market data. Show the formulas and a worked example for EMA, RSI, ATR, and lot and contract sizing. Compare chronological, out-of-sample results to a no-change baseline and explain data leakage, fees, slippage, and drawdown. Treat news as timestamped evidence, check source provenance and independent corroboration, and separate reported events from assumptions about price impact. Use no real orders or investment recommendations.",
        checkpoint: "خطة تجربة خارج العينة مع فرضيات الرسوم والانزلاق وحالات التوقف."
    },
    market_indicators: {
        title: "مختبر مؤشرات العملات الرقمية والذهب",
        objective: "تصميم مؤشر قابل لإعادة الاختبار ومقارنته بمؤشر مرجعي عبر أكثر من سوق.",
        brief: "Propose one candidate indicator for crypto or gold with an exact formula, timestamped data provenance, input requirements, and a worked calculation. Separate development and out-of-sample periods, prevent look-ahead, compare with a named baseline across market regimes, and report fees, slippage, parameter sensitivity and failure cases. Draft an owner-review handoff to marketing describing only verified capabilities, measurement limits and any data redistribution restrictions. Do not publish, spend, or promise returns.",
        checkpoint: "مواصفة المؤشر وحالة اختبار حسابية ونتائج مستقلة ومسودة عرض قابلة للمراجعة."
    },
    trader_case_studies: {
        title: "دراسة قرارات المتداولين المحترفين",
        references: [{ title: "Market Wizards · Jack D. Schwager", url: "https://www.wiley.com/en-us/shop/general-finance-investments/market-wizards-interviews-with-top-traders-updated-p-9781118273050" }],
        objective: "استخلاص فرضيات قابلة للاختبار من المقابلات ودراسة حدود الاستدلال من قصص النجاح.",
        brief: "Use the publisher's Market Wizards index to identify interviews with Ed Seykota, Larry Hite, Paul Tudor Jones and Bruce Kovner. Base any claim about an interview on an excerpt supplied to you and cite its page. Without an excerpt, label the claim unverified. Compare two decision frameworks by entry conditions, invalidation, sizing, and response to losses. Formulate one paper-test hypothesis and explain selection and survivorship bias.",
        checkpoint: "مصفوفة قرارات موثقة، مع فرضية قابلة للدحض وسيناريو يبيّن متى تفشل."
    },
    market_structure: {
        title: "بنية الأسواق والأخبار",
        references: [{ title: "Gold Futures Contract Specs · CME Group", url: "https://www.cmegroup.com/markets/metals/precious/gold/specs.html" }],
        objective: "فهم اختلاف البيانات والتنفيذ بين العملات الرقمية والذهب والأسهم والعملات.",
        brief: "Compare spot crypto, gold futures, equities, and FX. Use authoritative contract, venue and release-calendar references supplied to you. Record the quote currency, session and timezone, tick and contract sizes where applicable, liquidity, fees, funding or roll, and corporate actions where relevant. For news, record publication and availability times separately and use only information available at the evaluation time. Do not infer causation from timing alone.",
        checkpoint: "بطاقة مواصفات لكل سوق، وسيناريو يختبر فصل وقت الخبر عن وقت معرفة الباحث به."
    },
    cross_market_indicator: {
        title: "مشروع تخرج: ابتكار مؤشر عبر الأسواق",
        references: [{ title: "Systematic Trading · Robert Carver", url: "https://www.harriman-house.com/authors/robert-carver/systematic-trading/9780857195005" }, { title: "Time Series Momentum · Moskowitz, Ooi and Pedersen", url: "https://www.aqr.com/insights/research/journal-article/time-series-momentum" }],
        objective: "تطوير نموذج أولي قابل لإعادة التشغيل والدراسة على أدوات وأسواق مختلفة بإشراف أستاذ مكلّف.",
        brief: "Turn a principle from a cited case study or research paper into an original indicator. Pre-register the exact formula, parameters, inclusion criteria, decision horizon, no-action condition, and acceptance thresholds. Use a chronological holdout, avoid fitting on it, report coverage and failures, compare identical time windows to simple baselines, and report fees, slippage and drawdown for any paper strategy. Compare spot crypto, gold futures and at least one equity or FX series if suitable data are supplied. Include a minimal worked test case. Submit source citations, data-license questions and a draft product description for independent review.",
        checkpoint: "معادلة وكود ونوافذ اختبار قابلة للتكرار وتقرير قبول أو رفض يراجعه الأستاذ قبل أي اعتماد تسويقي."
    },
    historical_traders_lab: {
        title: "مختبر روّاد التداول: سوروس، دروكنميلر، سيمونز، جونز، دينيس، ويليامز وليبشوتز",
        references: [
            { title: "The Soros Lectures · George Soros", url: "https://www.georgesoros.com/wp-content/uploads/2017/10/the_soros_lectures-human_uncertainty_principle-2017_10_05.pdf" },
            { title: "Market Wizards · Jack D. Schwager", url: "https://www.wiley.com/en-us/shop/general-finance-investments/market-wizards-interviews-with-top-traders-updated-p-9781118273050" },
            { title: "The New Market Wizards · Jack D. Schwager", url: "https://www.wiley-vch.de/en/areas-interest/finance-economics-law/the-new-market-wizards-978-1-59280-337-8" },
            { title: "Jim Simons Reflects on His Career · Simons Foundation", url: "https://www.simonsfoundation.org/2024/05/14/jim-simons-reflects-on-his-career-in-mathematics/" },
            { title: "Williams %R · Fidelity", url: "https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/williams-r" }
        ],
        objective: "تحويل الأساليب المنشورة إلى فرضيات قابلة للقياس، مع فصل المعادلات الموثقة عن اجتهاد الطالب.",
        brief: "Design a paper-only experiment based on one of seven case studies. For Soros and Druckenmiller, distinguish documented macro events, information available before the event, and your own hypotheses. For Simons, study reproducible quantitative research without claiming knowledge of proprietary equations. For Tudor Jones and Lipschutz, use sourced interviews to derive testable risk and decision-journal questions. For Dennis, compare a clearly attributed public breakout rule against a baseline. For Williams, compute the documented 14-period percent range and test flat-range handling. Submit the source, one worked example, a proposed original variation, a locked chronological test plan, and an independent acceptance criterion. Do not place orders or promise returns.",
        checkpoint: "دراسة موثقة ومعادلة قابلة للاختبار ومقارنة ورقية يراجعها الأستاذ قبل إدراج المؤشر في البوت."
    },
    paper_progression: {
        title: "مختبر مراحل رأس المال الورقي",
        objective: "قياس بلوغ الأهداف المتتابعة بالدولار والوقت والتراجع، ومراجعة جودة المؤشرات قبل أي تطوير.",
        brief: "Use a hypothetical paper account starting at USD 100 with checkpoints at 1000, 5000, 10000, 20000, 50000, 100000, 150000, 300000, 600000, and 1000000. Submit timestamped equity after simulated fees and slippage, excluding deposits and withdrawals. Report elapsed time, maximum drawdown, failed runs, and checkpoint crossings that share the same observation. Compare indicator computation to a reference and evaluate predictive performance against a baseline on untouched data. Propose a versioned model or indicator change for professor review and repeat evaluation on a separate period before adopting it. Do not adjust risk to chase a target or place trades.",
        checkpoint: "مسار رصيد زمني وتقرير مخاطر ودقة، مع مراجعة الأستاذ قبل اعتماد أي تعديل."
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
    return `Academic sandbox exercise for NEXUS PAY AI. ${lesson.brief}
${specialty ? "Apply this to the following specialty: " + specialty : ""}
${references ? "Reference pointers for reviewer verification: " + references + ". Do not claim to have read linked material unless supplied." : ""}
Return a written submission with four sections: Project objective, Proposed work, Verification checks, and Limitations.
Use hypothetical or supplied public evidence only. Clearly label unverified results. No changes, commands, external actions, or financial commitments.`;
}

const sharedCourses = Object.freeze(["foundations_programming", "foundations_ai", "foundations_science", "foundations_revenue"]);
module.exports = { lessons, lessonPrompt, sharedCourses };
