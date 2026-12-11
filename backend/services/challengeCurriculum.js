"use strict";

const lessons = [
    [
        ["التسجيل والتعرّف على المنصة","Registration and platform orientation"],
        ["تعرّف على أقسام المنصة وأكمل إعداد حسابك من شاشة التسجيل الرسمية.","Explore the platform sections and complete account setup from the official registration screen."],
        ["ما أول خطوة قبل استخدام الأقسام الخاصة؟","What should you complete before using private sections?"],
        [["إعداد الحساب","Account setup"], ["مشاركة كلمة المرور","Share your password"], ["إدخال بيانات مالية عامة","Post financial data publicly"]], 0
    ],
    [
        ["التعرّف على مساعد الذكاء الاصطناعي","Using the AI assistant"],
        ["اكتب طلبًا يوضح الهدف والسياق والنتيجة المطلوبة ثم راجع الإجابة.","State your goal, context, and desired output, then review the answer."],
        ["أي طلب يعطي المساعد سياقًا أفضل؟","Which prompt gives the assistant better context?"],
        [["ساعدني بأي شيء","Help me with anything"], ["لخّص هذه الملاحظات في ثلاث نقاط","Summarize these notes in three bullets"], ["اقرأ أفكاري","Read my mind"]], 1
    ],
    [
        ["استكشاف تحليلات السوق","Exploring market analytics"],
        ["اقرأ وصف المؤشر ووحدته وتاريخ رصده قبل المقارنة بين الأسواق.","Check an indicator’s definition, unit, and observation date before comparing markets."],
        ["ماذا تتحقق منه عند مقارنة قيمتين؟","What should you check when comparing two values?"],
        [["لون الرسم","Chart color"], ["ترتيب أسماء البلدان","Country name order"], ["وحدة القياس والفترة","Unit and period"]], 2
    ],
    [
        ["إدارة المعلومات المالية","Managing financial information"],
        ["نظّم السجلات بحسب النوع والفترة واحتفظ بمستند يوضح كل حركة.","Group records by type and period, and keep supporting evidence for each entry."],
        ["ما الذي يسهّل تتبّع حركة مالية؟","What makes a financial entry easier to trace?"],
        [["معرّف الحركة ومستندها","Entry ID and supporting document"], ["عنوان مختصر فقط","A short heading only"], ["حذف التاريخ","Deleting the date"]], 0
    ],
    [
        ["اكتشاف فرص الأعمال","Discovering business opportunities"],
        ["ابدأ بمشكلة متكررة لدى فئة واضحة واختبر هل تستحق الحل.","Start with a recurring problem for a defined audience and test whether it is worth solving."],
        ["أي ملاحظة تستحق بحثًا إضافيًا؟","Which observation merits further research?"],
        [["شعار جذاب","A catchy slogan"], ["عدة عملاء يصفون المشكلة نفسها","Several customers report the same problem"], ["اسم منتج متاح","An available product name"]], 1
    ],
    [
        ["تحديد العميل","Defining a customer"],
        ["صف الفئة التي تواجه المشكلة ومتى تظهر في عملها اليومي.","Describe who experiences the problem and when it occurs in their work."],
        ["أي وصف أدق لفئة أولية؟","Which description gives the clearest initial segment?"],
        [["كل أصحاب الأعمال","All business owners"], ["أي شخص على الإنترنت","Anyone online"], ["متاجر صغيرة تطابق طلباتها أسبوعيًا","Small stores that reconcile orders weekly"]], 2
    ],
    [
        ["تقييم المصادر","Evaluating sources"],
        ["سجّل الجهة الناشرة وتاريخ البيانات وما تغطيه قبل الاستشهاد بها.","Record the publisher, date, and coverage before citing evidence."],
        ["أي مصدر أسهل للتحقق؟","Which source is easiest to verify?"],
        [["جدول منشور بمنهجية واضحة","A published table with a stated methodology"], ["لقطة مجهولة بلا تاريخ","An undated screenshot from an unknown source"], ["رقم متداول بلا رابط","A repeated figure without a link"]], 0
    ],
    [
        ["الفصل بين الملاحظة والفرضية","Separating observation from hypothesis"],
        ["صِف ما رصدته ثم اكتب تفسيرك باعتباره فرضية قابلة للاختبار.","Describe what you observed and state your explanation as a testable hypothesis."],
        ["أي عبارة تصف فرضية؟","Which statement is a hypothesis?"],
        [["تضم العينة 20 سجلًا","The sample has 20 records"], ["قد يقل وقت المطابقة بعد الأتمتة","Automation may reduce reconciliation time"], ["سُجلت البيانات يوم الاثنين","The data was logged on Monday"]], 1
    ],
    [
        ["مقابلات العملاء","Customer interviews"],
        ["اسأل عن تجربة فعلية ودع العميل يشرح الخطوات والصعوبات بكلامه.","Ask about a real experience and let customers describe their steps and obstacles in their own words."],
        ["أي سؤال يستحضر تجربة واقعية؟","Which question elicits a real experience?"],
        [["ألا يعجبك حلنا؟","Don’t you like our solution?"], ["هل ستشتري بالتأكيد؟","Will you definitely buy it?"], ["كيف طابقت آخر دفعة من الطلبات؟","How did you reconcile your last batch of orders?"]], 2
    ],
    [
        ["خريطة سير العمل","Mapping a workflow"],
        ["حدّد المدخلات والخطوات والنتائج ونقاط المراجعة البشرية.","Identify inputs, steps, outputs, and human review points."],
        ["ماذا تحدد قبل اقتراح الأتمتة؟","What should you identify before proposing automation?"],
        [["الخطوات الحالية ومواطن التأخير","Current steps and bottlenecks"], ["اسم الأداة فقط","Only the tool's name"], ["لون الواجهة فقط","Only the interface color"]], 0
    ],
    [
        ["تصميم نموذج أولي","Designing a prototype"],
        ["أنشئ عينة صغيرة تختبر فائدة واحدة بأقل عمل ممكن.","Build a small prototype that tests one benefit with minimal effort."],
        ["ما النطاق الأنسب لعينة أولى؟","Which scope suits a first prototype?"],
        [["كل خصائص المنتج","All planned features"], ["مهمة واحدة قابلة للتقييم","One measurable task"], ["نشر المنتج لكل العملاء","Release to every customer"]], 1
    ],
    [
        ["البيانات المصطنعة","Using synthetic data"],
        ["اختبر الفكرة بأمثلة مختلقة تحاكي شكل البيانات دون كشف معلومات العملاء.","Test with invented examples that match the data structure without exposing customer information."],
        ["أي ملف أنسب لتجربة عامة؟","Which file is best for a public demo?"],
        [["نسخة كاملة من سجلات عميل","A full copy of customer records"], ["تصدير يتضمن كلمات مرور","An export with passwords"], ["سجلات مصطنعة لا تمثل أشخاصًا حقيقيين","Synthetic rows for no real individuals"]], 2
    ],
    [
        ["خصوصية البيانات","Data privacy"],
        ["حدّد البيانات الضرورية للمهمة وتحقّق من الإذن قبل استخدامها أو مشاركتها.","Determine which data the task needs and verify permission before use or sharing."],
        ["ما التصرف الأنسب عند مشاركة عينة؟","What is the best approach when sharing a sample?"],
        [["استخدم أقل قدر من البيانات المصرح بها","Use the minimum authorized data"], ["أرسل كل الحقول احتياطًا","Send all fields just in case"], ["انشر نسخة من السجل الأصلي","Publish the original records"]], 0
    ],
    [
        ["حماية حسابك","Protecting your account"],
        ["استخدم كلمة مرور فريدة وأكمل المصادقة متعددة العوامل عبر القناة الرسمية.","Use a unique password and complete multi-factor authentication through the official channel."],
        ["ماذا تفعل برمز الدخول؟","How should you handle a sign-in code?"],
        [["تنشره كمثال","Post it as an example"], ["تدخله فقط في شاشة التحقق الرسمية","Enter it only on the official verification screen"], ["ترسله لأي شخص يطلبه","Send it to anyone who asks"]], 1
    ],
    [
        ["فهم التكاليف","Understanding costs"],
        ["احصر الوقت والتكاليف المباشرة والاشتراكات اللازمة قبل تقييم فرصة.","List time, direct expenses, and required subscriptions before evaluating an opportunity."],
        ["ماذا يُسجّل عند إعداد تقدير؟","What belongs in an estimate?"],
        [["سعر البيع وحده","Only the sale price"], ["أعلى عائد متخيّل","The highest imaginable return"], ["الوقت والتكاليف اللازمة للتنفيذ","The time and costs needed to deliver"]], 2
    ],
    [
        ["اختبار دون إنفاق أولي","Testing with no upfront spend"],
        ["استخدم موارد متاحة لإعداد عينة صغيرة وراجع أي التزام مالي قبل قبوله.","Use available resources to build a small sample and review any financial commitment before accepting it."],
        ["أي خطوة تناسب اختبارًا بلا إنفاق أولي؟","Which step fits a no-upfront-spend test?"],
        [["تشغيل نموذج محلي ببيانات مصطنعة","Run a local prototype with synthetic records"], ["شراء إعلانات مسبقًا","Buy ads upfront"], ["حجز خدمة مدفوعة تلقائيًا","Book a paid service automatically"]], 0
    ],
    [
        ["تحديد نطاق الخدمة","Scoping a service"],
        ["اكتب ما ستسلّمه وكيف يُراجع وما يتطلب موافقة منفصلة.","Describe what will be delivered, how it will be reviewed, and what requires separate approval."],
        ["ما العنصر الذي يخفف الالتباس؟","What reduces ambiguity?"],
        [["وعود مفتوحة بلا موعد","Open-ended promises"], ["مخرجات ومعايير قبول مكتوبة","Written deliverables and acceptance criteria"], ["طلب شفهي غير محدد","An unspecified verbal request"]], 1
    ],
    [
        ["مؤشرات الأداء","Performance metrics"],
        ["اختر مقياسًا له تعريف واضح وخط أساس يمكن المقارنة به.","Choose a defined metric with a baseline for comparison."],
        ["أي مؤشر يقيس أثر أتمتة المطابقة؟","Which measure captures the impact of reconciliation automation?"],
        [["عدد ألوان لوحة التحكم","Number of dashboard colors"], ["طول اسم النظام","Length of the system name"], ["الوقت اللازم لمعالجة دفعة مماثلة","Time to process a comparable batch"]], 2
    ],
    [
        ["قراءة بيانات المدفوعات","Reading payment records"],
        ["افصل بين الطلب والمبلغ المحصّل والتسوية والرسوم عند قراءة السجلات.","Distinguish orders, collections, settlements, and fees when reading payment records."],
        ["ما الخطوة التي تسبق جمع مبالغ من تقارير مختلفة؟","What comes before adding amounts from different reports?"],
        [["فهم تعريف كل مبلغ وتحديد التكرار","Understand each amount and identify duplicates"], ["إزالة معرّفات الحركات","Remove transaction IDs"], ["افتراض تطابق جميع القيم","Assume every figure matches"]], 0
    ],
    [
        ["مطابقة السجلات","Reconciling records"],
        ["اربط الصفوف بمعرّف موثوق وسجّل الفروقات للمراجعة.","Match rows using a reliable identifier and log discrepancies for review."],
        ["كيف تتعامل مع صف لم تجد له مطابقًا؟","How do you handle an unmatched row?"],
        [["تضمه إلى أقرب قيمة","Match it to the nearest amount"], ["تسجّله كحالة تتطلب المراجعة","Record it as requiring review"], ["تحذفه من التقرير","Delete it from the report"]], 1
    ],
    [
        ["الأصول والشبكات","Assets and networks"],
        ["ضع اسم الأصل والشبكة بجانب كل سجل ورصيد حتى تبقى المقارنة واضحة.","Label records and balances with both asset and network so comparisons stay clear."],
        ["ما الوصف الأكمل لسجل أصل رقمي؟","Which description is most complete for a digital asset record?"],
        [["رمز الأصل وحده","Asset symbol only"], ["عدد الوحدات فقط","Quantity only"], ["رمز الأصل مع الشبكة وتاريخ الرصد","Asset symbol, network, and observation date"]], 2
    ],
    [
        ["قراءة الملاحظات التحليلية","Reading analytical findings"],
        ["انظر إلى الاستثناءات والبيانات الناقصة قبل تفسير الاتجاهات.","Check exceptions and missing observations before interpreting trends."],
        ["ماذا تفعل عند غياب بيانات فترة؟","What should you do when data for a period is missing?"],
        [["توضح الفجوة في التحليل","Mark the gap in the analysis"], ["تستبدلها بصفر بلا توضيح","Replace it with zero without explanation"], ["تقدّم الرقم على أنه مؤكد","Present the value as verified"]], 0
    ],
    [
        ["مراجعة مخرجات المساعد","Reviewing assistant output"],
        ["تحقق من الأرقام والاقتباسات والحسابات قبل اعتماد أي مخرجات.","Verify figures, references, and calculations before relying on an answer."],
        ["ما التصرّف إذا لم يدعم المصدر رقمًا؟","What should you do if a source does not support a figure?"],
        [["تضيف خانات عشرية","Add decimal places"], ["تزيله أو توضّح أنه غير متحقق","Remove it or label it unverified"], ["تكرره في الملخص","Repeat it in the summary"]], 1
    ],
    [
        ["اختبار الجودة","Quality testing"],
        ["جرّب الحالة المعتادة والمدخلات الخاطئة وحدود البيانات وسجّل النتائج الفعلية.","Test normal inputs, invalid inputs, and boundaries, then record actual outcomes."],
        ["ما الذي يكمل اختبار المسار المعتاد؟","What complements a normal-path test?"],
        [["تشغيل المسار نفسه فقط","Run only the same path again"], ["تخطي الاختبارات عند النجاح","Skip tests after one success"], ["اختبار الرفض المتوقع للمدخلات الخاطئة","Test the expected rejection of invalid input"]], 2
    ],
    [
        ["صياغة العرض","Writing an offer"],
        ["اشرح العميل المستهدف والمشكلة والمخرجات بلغة محددة وقابلة للتحقق.","Describe the audience, problem, and deliverables in concrete, verifiable language."],
        ["أي صياغة أوضح؟","Which statement is clearer?"],
        [["نقدّم تقرير فروقات من ملف طلبات عيّني","We deliver a discrepancy report from a sample order export"], ["نضمن كل النتائج","We guarantee every outcome"], ["نعالج جميع المشكلات","We solve every problem"]], 0
    ],
    [
        ["تقييم الشراكات","Evaluating partnerships"],
        ["حدّد دور كل طرف وما يحتاج إلى موافقة قبل أي اتفاق أو التزام.","Clarify each party’s role and approval needs before making an agreement or commitment."],
        ["ما الذي تبدأ بتوضيحه مع شريك محتمل؟","What should you clarify first with a potential partner?"],
        [["وعد بإيرادات محددة","A promise of specific revenue"], ["الأدوار والمخرجات ومسار الموافقة","Roles, deliverables, and the approval path"], ["التزامات غير مكتوبة","Unwritten commitments"]], 1
    ],
    [
        ["تسليم خدمة رقمية","Delivering a digital service"],
        ["هيّئ دليل استخدام قصيرًا واختبر أن العميل يستطيع استلام المخرجات ومراجعتها.","Prepare brief instructions and check that the customer can receive and review the deliverables."],
        ["ما الذي يساعد العميل عند التسليم؟","What helps a customer at delivery?"],
        [["ملف بلا عنوان","An untitled file"], ["رابط مجهول الصلاحية","A link with unknown access"], ["دليل قصير وخطوة للتحقق من المخرجات","A short guide and a way to verify output"]], 2
    ],
    [
        ["مراجعة المخاطر","Reviewing risks"],
        ["رتّب المخاطر حسب أثرها واحتمالها وعيّن ضابطًا أو مسؤولًا لكل منها.","Rank risks by impact and likelihood and assign a safeguard or owner to each."],
        ["ما الخطوة بعد تحديد خطر مهم؟","What comes after identifying an important risk?"],
        [["وصف طريقة الحد منه وتحديد المسؤول","Describe mitigation and assign ownership"], ["حذفه من التقرير","Delete it from the report"], ["اعتباره مستحيلًا بلا دليل","Assume it cannot occur without evidence"]], 0
    ],
    [
        ["قياس تجربة أولية","Measuring a pilot"],
        ["قارن نتيجة تجربة صغيرة بخط الأساس ووثّق القيود قبل التوسّع.","Compare a small pilot with the baseline and document limitations before scaling."],
        ["ماذا تتضمن مراجعة التجربة؟","What belongs in a pilot review?"],
        [["الآراء الإيجابية فقط","Only positive feedback"], ["النتائج والقيود ومقارنة بخط الأساس","Results, limitations, and a baseline comparison"], ["توقّعات مؤكدة قبل القياس","Certain predictions before measuring"]], 1
    ],
    [
        ["خطة العمل النهائية","Final action plan"],
        ["اجمع أهم ما تعلمته واختر اختبارًا واحدًا له نطاق ومقياس وخطوة مراجعة.","Summarize what you learned and choose one test with scope, a metric, and a review step."],
        ["أي خطة أسهل في المتابعة؟","Which plan is easiest to follow up on?"],
        [["تنفيذ أفكار كثيرة في الوقت نفسه","Run many ideas simultaneously"], ["وعد بنتائج من دون موعد","Promise outcomes without a date"], ["اختبار واحد بمقياس وموعد مراجعة","One test with a metric and review date"]], 2
    ]
];

const bilingual = ([ar, en]) => ({ ar, en });

module.exports = lessons.map(([title, summary, question, options, answer], index) => ({
    day: index + 1,
    title: bilingual(title),
    summary: bilingual(summary),
    question: bilingual(question),
    options: options.map(bilingual),
    answer
}));
