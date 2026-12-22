"use strict";

// Curriculum of the MIRACLE trading professor. Paid lessons leave the server only for a valid access code.
// Prices are in US dollars. A code runs for its own number of days and never renews by itself.
const plans = Object.freeze([
    { id: "free", name: "البداية", price: 0, currency: "SAR", period: "", days: 0, features: ["مشاهدة غرفة التداول وسجلها", "أول ثلاثة دروس", "محاكي التدريب وحاسبة المخاطرة"] },
    { id: "trial", name: "الأسبوع الأول", price: 20, currency: "SAR", period: "لأول أسبوع", days: 7, features: ["المنهج الكامل: اثنا عشر درسًا", "اسأل البروفيسور: عشرة أسئلة يوميًا", "مرة واحدة لكل مشترك جديد"] },
    { id: "monthly", name: "اشتراك شهر", price: 99, currency: "SAR", period: "لثلاثين يومًا", days: 30, features: ["كل ما في الأسبوع الأول", "جدّد متى شئت برمز جديد", "لا يُخصم أي مبلغ تلقائيًا"] }
]);

const lesson = (id, title, summary, minutes, body, question, options, answer, why, free = false) =>
    Object.freeze({ id, title, summary, minutes, free, body, quiz: { question, options, answer, why } });

const lessons = Object.freeze([
    lesson("candles", "ماذا تقول الشمعة؟", "أربعة أسعار فقط، وما لا تقوله الشمعة أهم.", 4, [
        "كل شمعة تلخص فترة واحدة بأربعة أسعار: الافتتاح، والأعلى، والأدنى، والإغلاق. الجسم هو المسافة بين الافتتاح والإغلاق، والفتيل هو ما وصل إليه السعر ثم تراجع عنه.",
        "الفتيل العلوي الطويل يعني أن السعر صعد ثم عاد قبل نهاية الفترة. هذا وصف لما حدث، وليس وعدًا بالهبوط.",
        "شمعة واحدة دليل ضعيف. اقرأها دائمًا مع الاتجاه، ومع حجم حركتها مقارنة بالشموع التي قبلها."],
    "شمعة لها فتيل علوي طويل. ما الذي نعرفه يقينًا؟", ["السعر سيهبط الآن", "السعر ارتفع خلال الفترة ثم تراجع قبل الإغلاق", "المشترون خرجوا من السوق"], 1,
    "الشمعة تسجل ما حدث فقط. توقع الهبوط أو نية المشترين تفسير يحتاج دليلًا آخر.", true),
    lesson("risk-first", "المخاطرة قبل الربح", "لماذا يبدأ المحترف بسؤال: كم أخسر إن أخطأت؟", 5, [
        "الخسارة والتعافي غير متماثلين. من يخسر 50٪ من حسابه يحتاج ربح 100٪ ليعود إلى نقطة البداية، ومن يخسر 10٪ يحتاج نحو 11٪ فقط.",
        "لذلك تُحدد نسبة المخاطرة أولًا. عند مخاطرة 1٪ في الصفقة تحتاج 69 خسارة متتالية ليهبط الحساب إلى النصف. وعند 10٪ تكفي سبع خسارات.",
        "حجم الصفقة نتيجة حسابية: المبلغ المعرّض للخسارة مقسومًا على المسافة إلى وقف الخسارة مع الرسوم. لا يُختار الحجم بالحماس."],
    "حساب خسر 50٪. كم يحتاج من الربح ليعود كما كان؟", ["50٪", "75٪", "100٪"], 2,
    "إذا أصبح 1000 ريال 500، فالعودة إلى 1000 تعني مضاعفة المبلغ، أي ربح 100٪.", true),
    lesson("trend", "الاتجاه والمتوسطات", "كيف يصف المتوسط المتحرك الاتجاه، ولماذا يتأخر؟", 5, [
        "المتوسط المتحرك الأسي يعطي الأسعار الحديثة وزنًا أكبر. حين يكون متوسط 20 فوق متوسط 50 فالأسعار الأخيرة أعلى من الأقدم، وهذا تعريف بسيط لاتجاه صاعد.",
        "المتوسط يتأخر دائمًا لأنه مبني على الماضي. في السوق العرضي يتقاطع المتوسطان مرات كثيرة، فتتراكم الرسوم والخسائر الصغيرة.",
        "قبل استخدام أي تقاطع اسأل: هل السوق في اتجاه أصلًا؟ ثم اختبر القاعدة على بيانات لم تستخدمها في بنائها."],
    "متى تكثر الإشارات الكاذبة لتقاطع المتوسطات؟", ["في السوق العرضي", "في الاتجاه القوي", "عند انخفاض الرسوم"], 0,
    "في الحركة العرضية يتنقل السعر حول المتوسطين، فيتقاطعان دون أن يتكون اتجاه.", true),
    lesson("momentum", "الزخم ومؤشر RSI", "التشبع لا يعني الانعكاس.", 6, [
        "مؤشر RSI يقارن متوسط المكاسب بمتوسط الخسائر خلال 14 شمعة عادةً، ويضع النتيجة بين 0 و100.",
        "قراءة فوق 70 تعني أن المكاسب الأخيرة غلبت الخسائر. في اتجاه قوي قد يبقى المؤشر فوق 70 أسابيع، فالبيع لمجرد التشبع قاعدة ضعيفة.",
        "الاستخدام الأدق أن تربطه بحالة السوق: في الاتجاه يصف القوة، وفي الحركة العرضية قد يشير إلى أن السعر ابتعد عن متوسطه."],
    "RSI عند 78 في اتجاه صاعد قوي. ما القراءة الأدق؟", ["الانعكاس مؤكد", "المكاسب الأخيرة قوية، والانعكاس غير محسوم", "المؤشر معطل"], 1,
    "RSI يقيس قوة الحركة السابقة، وقد يبقى مرتفعًا ما دام الاتجاه قائمًا."),
    lesson("structure", "الدعم والمقاومة كمناطق", "القمم والقيعان ذاكرة السوق، وليست جدرانًا.", 6, [
        "القمة المتأرجحة نقطة أعلى مما حولها على الجانبين. ولا تتأكد إلا بعد ظهور شموع بعدها، لذلك لا يمكن معرفتها لحظة تكوّنها.",
        "قمم وقيعان متصاعدة تصف بنية صاعدة، والعكس بالعكس. وإذا اختلفت القمم والقيعان فالبنية غير واضحة، وهذه معلومة مفيدة بحد ذاتها.",
        "ارسم الدعم والمقاومة منطقةً بعرض متوسط الحركة، لا خطًا رفيعًا. الأوامر تتوزع حول السعر، والاختراق الكاذب شائع."],
    "لماذا لا نعرف القمة المتأرجحة لحظة تكوّنها؟", ["لأن المنصات تخفيها", "لأن تأكيدها يحتاج شموعًا بعدها", "لأنها تظهر في الإطار اليومي فقط"], 1,
    "تعريف القمة أن يكون ما بعدها أدنى منها، وهذا لا يُعرف إلا لاحقًا. تجاهل ذلك يفسد نتائج الاختبار التاريخي."),
    lesson("volatility", "التقلب ومتوسط المدى ATR", "المسافة المناسبة للوقف يحددها السوق لا رغبتك.", 6, [
        "ATR يقيس متوسط مدى الحركة في الشمعة مع احتساب الفجوات. إن كان ATR ريالين، فحركة ريال واحد ضجيج معتاد.",
        "وقف خسارة أقرب من ATR واحد يُضرب كثيرًا بحركة عادية. والوقف الأبعد يعني حجمًا أصغر حتى يبقى المبلغ المعرّض للخسارة ثابتًا.",
        "التقلب يأتي في موجات: الفترات العنيفة تتبعها غالبًا فترات عنيفة. راجع الحجم كلما تغير التقلب."],
    "تضاعف التقلب وبقيت نسبة المخاطرة كما هي. ماذا يحدث لحجم الصفقة؟", ["يتضاعف", "ينخفض إلى نحو النصف", "لا يتغير"], 1,
    "الوقف يبتعد إلى الضعف، فينخفض عدد الوحدات إلى النصف تقريبًا ليبقى مبلغ المخاطرة ثابتًا."),
    lesson("expectancy", "التوقع الرياضي", "قد تربح 40٪ من الصفقات وتتقدم، أو 70٪ وتخسر.", 7, [
        "التوقع = نسبة الربح × متوسط الربح − نسبة الخسارة × متوسط الخسارة. نقيسه بوحدة R، أي مبلغ المخاطرة في الصفقة.",
        "نظام يربح 40٪ من صفقاته بمتوسط 2R ويخسر 60٪ بمقدار 1R توقعه +0.2R قبل الرسوم. ونظام يربح 70٪ بمتوسط 0.3R توقعه −0.09R.",
        "نسبة الربح وحدها إعلان لا دليل. اسأل عن متوسط الربح والخسارة، وعدد الصفقات، والرسوم، وأقصى تراجع."],
    "نظام يربح 70٪ من صفقاته بمتوسط 0.3R ويخسر 1R في الباقي. هل توقعه موجب؟", ["نعم، لأن النسبة عالية", "لا، توقعه سالب", "لا يمكن حسابه"], 1,
    "0.7 × 0.3 = 0.21، و0.3 × 1 = 0.30، فالنتيجة −0.09R في الصفقة."),
    lesson("entry-timing", "توقيت الدخول", "إغلاق فوق المستوى، لا لمسة له.", 5, [
        "حدد المستوى قبل أن يصل إليه السعر: قمة أول ربع ساعة من الجلسة، أو أعلى إغلاق في آخر 20 شمعة. المستوى الذي تختاره بعد الحركة يبرر رغبتك فقط.",
        "إشارة الدخول هي أول شمعة مكتملة تغلق فوق المستوى. الفتيل الذي تجاوزه ثم عاد ليس إشارة، والشمعة التي لم تكتمل لا تُحسب.",
        "إن مرّت أكثر من شمعة على الإشارة فالدخول المتأخر صفقة مختلفة: السعر أبعد، والوقف أبعد، والخطة تحتاج حسابًا جديدًا."],
    "تجاوز السعر المستوى أثناء الشمعة ثم أغلق تحته. ما الحالة؟", ["دخول مؤكد", "ما زلنا ننتظر", "صفقة خاسرة"], 1,
    "الإشارة هي الإغلاق فوق المستوى. اللمس وحده كثيرًا ما يكون اختراقًا كاذبًا."),
    lesson("time-machine", "آلة الزمن ونقطة التعادل", "جرّب الخطة عشرة آلاف مرة قبل أن تخاطر بريال.", 7, [
        "تأخذ آلة الزمن شموع السوق السابقة، وتخلطها لتبني آلاف المسارات الممكنة من سعر الدخول. ثم تعد: كم مرة وصل الهدف أولًا، وكم مرة وصل الوقف أولًا؟",
        "قارن النتيجة بنقطة التعادل: 1 ÷ (1 + R). هدف بمقدار 2R يحتاج أن يصل أولًا في 33٪ من الحالات المحسومة ليتعادل قبل الرسوم، وهدف 1R يحتاج 50٪.",
        "معظم الخطط ستظهر قريبة من التعادل، وهذه نتيجة صادقة. الخلط يلغي ترتيب الشموع، فلا يرى الاتجاهات المستمرة ولا الأخبار. إنها محاكاة للماضي القريب وليست توقعًا."],
    "هدف 2R وصل أولًا في 34٪ من الحالات المحسومة. ما الحكم؟", ["خطة قوية", "قريبة من التعادل", "خطة فاشلة"], 1,
    "التعادل عند 33٪ قبل الرسوم. فرق نقطة واحدة لا يكفي للحديث عن ميزة."),
    lesson("backtest", "الاختبار التاريخي الصادق", "كيف يخدعك اختبار ممتاز على الورق؟", 8, [
        "أكثر الأخطاء شيوعًا استخدام معلومة من المستقبل: أن تقرر عند إغلاق الشمعة وتنفذ بسعر الإغلاق نفسه، أو أن تستخدم قمة لم تتأكد بعد.",
        "الخطأ الثاني كثرة المحاولات. إن جربت 200 إعداد فسيبدو بعضها رائعًا بالمصادفة. احجز جزءًا من البيانات ولا تلمسه إلا مرة واحدة في النهاية.",
        "أضف الرسوم والانزلاق السعري، وقارن بالشراء والاحتفاظ. ثلاثون صفقة بداية للنقاش، وليست إثباتًا."],
    "جربت 200 إعداد واخترت أفضلها. لماذا لا تثق بنتيجته؟", ["قد يكون الأفضل بالمصادفة", "لأن العدد قليل", "لأن الرسوم لا تهم"], 0,
    "كثرة المحاولات تصنع فائزًا بالحظ. البيانات المحجوزة التي لم تُستخدم في الاختيار هي الحكم."),
    lesson("psychology", "الانضباط ودفتر الصفقات", "قيّم القرار، لا النتيجة.", 5, [
        "قرار جيد قد يخسر وقرار سيئ قد يربح. إذا كافأت نفسك على النتيجة وحدها فستتعلم العادات الخطأ من صفقات الحظ.",
        "اكتب قبل الدخول: السبب، ومبلغ المخاطرة، ومكان الوقف، وما الذي يثبت أنك مخطئ. وبعد الخروج: هل نفذت الخطة؟",
        "حدد حدًا يوميًا للخسارة تتوقف عنده. زيادة الحجم لتعويض خسارة هي أسرع طريق لخسارة أكبر."],
    "صفقة خالفت خطتك وربحت. كيف تسجلها؟", ["نجاح يستحق التكرار", "خطأ في التنفيذ رغم الربح", "لا تسجلها"], 1,
    "دفتر الصفقات يقيس جودة القرار. تكرار مخالفة ربحت بالحظ يكلفك لاحقًا."),
    lesson("ai-limits", "حدود الذكاء الاصطناعي", "ماذا يستطيع النموذج، وأين يخطئ بثقة؟", 6, [
        "النموذج اللغوي ممتاز في الشرح والتلخيص وترتيب الأسئلة. لكنه قد يخطئ بثقة، ولا يعرف السعر الحالي ما لم يُعطَ البيانات.",
        "الأنماط في الأسواق ضعيفة ومتغيرة. نموذج تعلّم من سنوات سابقة قد يفشل حين يتغير السوق، لذلك تُراقب نتائجه الحية باستمرار.",
        "أي جهة تعدك بربح ثابت من روبوت تداول تستحق الشك. اطلب سجلًا مدققًا ورخصة سارية، وتحقق منهما من موقع الجهة المنظمة نفسها."],
    "إعلان يعدك بربح شهري ثابت من روبوت ذكاء اصطناعي. ما أول خطوة؟", ["تجربة مبلغ صغير", "التحقق من الترخيص من موقع الجهة المنظمة", "سؤال مستخدمي القناة"], 1,
    "الربح الثابت المضمون علامة احتيال شائعة. ابدأ بالترخيص من المصدر الرسمي قبل دفع أي مبلغ.")
]);

// English edition, same ids. The right option keeps the same position as in Arabic.
const edition = (title, summary, body, question, options, answer, why) => ({ title, summary, body, quiz: { question, options, answer, why } });
const english = Object.freeze({
    candles: edition("What does a candle say?", "Only four prices, and what it does not say matters more.", [
        "Each candle sums up one period in four prices: open, high, low and close. The body is the distance between open and close. The wick shows where price went before it came back.",
        "A long upper wick means price rose and then fell back before the period ended. That describes what happened. It does not promise a fall.",
        "One candle is weak evidence. Always read it with the trend, and with the size of its move compared with the candles before it."],
    "A candle has a long upper wick. What do we know for certain?", ["Price will fall now", "Price rose during the period and came back before the close", "Buyers have left the market"], 1,
    "A candle only records what happened. A coming fall, or what buyers intend, is an interpretation that needs other evidence."),
    "risk-first": edition("Risk before profit", "Why does a professional first ask: how much do I lose if I am wrong?", [
        "Losing and recovering are not symmetrical. Lose 50% of an account and you need a 100% gain to get back. Lose 10% and you need about 11%.",
        "So the risk comes first. At 1% per trade it takes 69 losses in a row to halve the account. At 10% it takes seven.",
        "Position size is arithmetic: the money at risk divided by the distance to the stop, fees included. Excitement does not choose the size."],
    "An account lost 50%. How much must it gain to recover?", ["50%", "75%", "100%"], 2, "If 1,000 becomes 500, getting back to 1,000 means doubling the money: a 100% gain."),
    trend: edition("Trend and moving averages", "How does an average describe the trend, and why is it late?", [
        "An exponential moving average gives recent prices more weight. When the 20 is above the 50, recent prices are higher than older ones. That is a simple definition of an uptrend.",
        "The average always lags because it is built from the past. In a sideways market the two cross again and again, and fees and small losses add up.",
        "Before using any crossover ask whether the market is trending at all. Then test the rule on data you did not use to build it."],
    "When do moving-average crossovers give the most false signals?", ["In a sideways market", "In a strong trend", "When fees are low"], 0, "In a sideways market price moves around both averages, so they cross without a trend forming."),
    momentum: edition("Momentum and RSI", "Overbought does not mean reversal.", [
        "RSI compares average gains with average losses, usually over 14 candles, and puts the result between 0 and 100.",
        "Above 70 means recent gains beat losses. In a strong trend RSI can stay above 70 for weeks, so selling only because it is overbought is a weak rule.",
        "Tie it to the state of the market: in a trend it describes strength; in a range it can show that price has moved far from its average."],
    "RSI is 78 in a strong uptrend. Which reading is most accurate?", ["A reversal is certain", "Recent gains are strong and a reversal is not settled", "The indicator is broken"], 1, "RSI measures the strength of the past move and can stay high while the trend lasts."),
    structure: edition("Support and resistance are zones", "Highs and lows are the market's memory, not walls.", [
        "A swing high is a point above everything on both sides of it. It is confirmed only after later candles appear, so nobody can know it at the moment it forms.",
        "Rising highs and lows describe a rising structure, and the reverse. If highs and lows disagree the structure is unclear, which is useful to know.",
        "Draw support and resistance as a zone about one average range wide, not a thin line. Orders spread around a price, and false breaks are common."],
    "Why can we not know a swing high as it forms?", ["Platforms hide it", "Its confirmation needs later candles", "It only appears on the daily chart"], 1, "A high is defined by lower candles after it, which are known only later. Ignoring this ruins backtests."),
    volatility: edition("Volatility and ATR", "The market sets the right stop distance, not your wishes.", [
        "ATR measures the average range of a candle, gaps included. If ATR is 2, a move of 1 is ordinary noise.",
        "A stop closer than one ATR is hit often by normal movement. A wider stop means a smaller position, so the money at risk stays the same.",
        "Volatility comes in waves: violent periods are often followed by violent periods. Review your size whenever it changes."],
    "Volatility doubles and your risk stays the same. What happens to position size?", ["It doubles", "It falls to about half", "It does not change"], 1, "The stop moves twice as far away, so the number of units falls to about half to keep the money at risk fixed."),
    expectancy: edition("Expectancy", "You can win 40% of trades and grow, or win 70% and lose.", [
        "Expectancy = win rate × average win − loss rate × average loss. We measure it in R, the money risked per trade.",
        "A system that wins 40% of trades at 2R and loses 60% at 1R has an expectancy of +0.2R before fees. One that wins 70% at 0.3R has −0.09R.",
        "A win rate alone is advertising, not evidence. Ask for the average win and loss, the number of trades, the fees and the worst drawdown."],
    "A system wins 70% of trades at 0.3R and loses 1R on the rest. Is its expectancy positive?", ["Yes, the win rate is high", "No, it is negative", "It cannot be calculated"], 1, "0.7 × 0.3 = 0.21 and 0.3 × 1 = 0.30, so the result is −0.09R per trade."),
    "entry-timing": edition("Timing the entry", "A close above the level, not a touch.", [
        "Name the level before price reaches it: the high of the first fifteen minutes, or the highest close of the last 20 candles. A level chosen after the move only justifies what you wanted.",
        "The entry signal is the first completed candle that closes above the level. A wick that crossed it and came back is not a signal, and an unfinished candle does not count.",
        "If more than one candle has passed since the signal, a late entry is a different trade: price is further, the stop is further, and the plan needs new numbers."],
    "Price crossed the level during the candle and closed below it. What is the status?", ["Confirmed entry", "Still waiting", "A losing trade"], 1, "The signal is a close above the level. A touch alone is often a false break."),
    "time-machine": edition("The time machine and break-even", "Test the plan ten thousand times before you risk one riyal.", [
        "The time machine takes the market's past candles and shuffles them into thousands of possible paths from your entry. Then it counts how often the target came first and how often the stop did.",
        "Compare the result with break-even: 1 ÷ (1 + R). A 2R target must come first in 33% of decided cases to break even before fees; a 1R target needs 50%.",
        "Most plans will look close to break-even, and that is an honest result. Shuffling removes the order of candles, so it sees neither lasting trends nor news. It simulates the recent past; it does not forecast."],
    "A 2R target came first in 34% of decided cases. What is the verdict?", ["A strong plan", "Close to break-even", "A failed plan"], 1, "Break-even is 33% before fees. One point of difference is not an edge."),
    backtest: edition("Honest backtesting", "How does a perfect test on paper fool you?", [
        "The most common mistake is using information from the future: deciding at a candle's close and filling at that same close, or using a high that was not confirmed yet.",
        "The second is trying too many versions. Test 200 settings and some will look brilliant by chance. Keep part of the data aside and touch it only once, at the end.",
        "Add fees and slippage, and compare with buy and hold. Thirty trades start a conversation; they prove nothing."],
    "You tried 200 settings and picked the best. Why not trust its result?", ["It may be the best by chance", "The number is too small", "Fees do not matter"], 0, "Many attempts create a lucky winner. Data that was not used for the choice is the judge."),
    psychology: edition("Discipline and the trading journal", "Grade the decision, not the result.", [
        "A good decision can lose and a bad one can win. If you reward yourself only for results, lucky trades will teach you the wrong habits.",
        "Write before you enter: the reason, the money at risk, the stop, and what would prove you wrong. After you exit: did you follow the plan?",
        "Set a daily loss limit and stop when you reach it. Growing your size to win back a loss is the fastest way to a bigger one."],
    "A trade broke your plan and won. How do you record it?", ["A success to repeat", "An execution error despite the profit", "You do not record it"], 1, "The journal measures the quality of decisions. Repeating a violation that won by luck costs you later."),
    "ai-limits": edition("The limits of AI", "What can a model do, and where is it confidently wrong?", [
        "A language model is excellent at explaining, summarising and ordering questions. But it can be wrong with confidence, and it does not know the current price unless it is given the data.",
        "Market patterns are weak and they change. A model that learned from past years can fail when the market changes, so its live results must be watched all the time.",
        "Anyone who promises steady profit from a trading robot deserves suspicion. Ask for an audited record and a valid licence, and check both on the regulator's own site."],
    "An advert promises a fixed monthly profit from an AI robot. What is the first step?", ["Try a small amount", "Check the licence on the regulator's site", "Ask the channel's users"], 1, "Guaranteed fixed profit is a common sign of fraud. Start with the licence at its official source before paying anything.")
});

module.exports = { plans, lessons, english };
