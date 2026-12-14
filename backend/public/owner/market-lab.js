"use strict";

window.marketLabUI = (() => {
    const panel = element("market-lab");
    const form = element("market-lab-form");
    const input = element("market-lab-input");
    const results = element("market-lab-results");
    const status = element("market-lab-status");
    const number = new Intl.NumberFormat("ar", { maximumFractionDigits: 8 });
    const percent = new Intl.NumberFormat("ar", { style: "percent", maximumFractionDigits: 2 });
    const direction = { above: "أعلى", below: "أقل", equal: "متساويان" };

    for (const link of document.querySelectorAll(".agent-world-links a")) {
        link.addEventListener("click", () => {
            const target = element(link.hash.slice(1));
            if (target.tagName === "DETAILS") target.open = true;
        });
    }

    element("market-lab-example").onclick = () => {
        const candles = Array.from({ length: 60 }, (_, index) => {
            const close = 100 + Math.floor(index / 2) + (index % 5) - 2;
            return { high: close + 2, low: close - 2, close };
        });
        input.value = JSON.stringify({
            series: [{ symbol: "DEMO", candles }], horizon: 5,
            paperEquity: [{ time: "2025-01-01T00:00:00Z", equityUsd: 100 }, { time: "2025-01-02T00:00:00Z", equityUsd: 125 }],
            scenario: { startingCapital: 1000, dailyLoss: 15, riskFraction: 0.005, dailyLossLimit: 0.02 },
            paper: { side: "buy", capital: 1000, entryPrice: 100, exitPrice: 105, stopPrice: 98, quantity: 1 }
        }, null, 2);
        results.replaceChildren();
        status.textContent = "تم تحميل بيانات اصطناعية. اضغط تشغيل المختبر لحساب النتائج.";
        input.focus();
    };
    action("market-lab-form", "submit", async () => {
        const session = token;
        let payload;
        try { payload = JSON.parse(input.value); }
        catch { throw Error("أدخل بيانات JSON صالحة."); }
        results.replaceChildren();
        const result = await request("agents/control/market-lab", { body: payload });
        if (session !== token) return;
        const cards = result.markets.flatMap(({ symbol, analysis, scanner, scenario, benchmark }) => [
            summaryCard(symbol + " · التحليل والمسح", [
                ["الشموع", String(analysis.samples)], ["الإغلاق الأخير", number.format(analysis.price)],
                ...Object.entries(analysis.indicators).map(([label, value]) => [label.toUpperCase(), number.format(value)]),
                ["EMA12 مقارنة بـ EMA26", direction[scanner.emaRelation]],
                ["Williams %R (14)", scanner.williamsR14 == null ? "غير معرّف عند ثبات النطاق" : number.format(scanner.williamsR14)],
                ["حركة الإغلاق الأخيرة", percent.format(scanner.latestCloseChange)],
                ["نطاق الحركة النسبي", percent.format(scanner.historicalAtrFraction)]
            ]),
            summaryCard(symbol + " · سيناريو تاريخي", [
                ["عدد المشاهدات في الأفق", String(scenario.horizon)], ["عدد النوافذ", String(scenario.windows)],
                ...scenario.observations.map(item => ["المئين " + number.format(item.percentile * 100), number.format(item.illustrativePrice)])
            ]),
            summaryCard(symbol + " · اختبار تاريخي خارج العينة", [
                ["نوافذ الاختبار", String(benchmark.samples)],
                ...(benchmark.status === "measured" ? [
                    ["متوسط خطأ العائد المطلق · وسيط العوائد السابقة", percent.format(benchmark.medianReplayMeanAbsoluteReturnError)],
                    ["متوسط خطأ العائد المطلق · خط أساس بلا تغير", percent.format(benchmark.noChangeMeanAbsoluteReturnError)]
                ] : [["النتيجة", "البيانات لا تكفي لقياس الخطأ"]])
            ])
        ]);
        if (result.risk) cards.push(summaryCard("المخاطر الافتراضية", [
            ["المبلغ المعرّض للمخاطرة", number.format(result.risk.hypotheticalRiskAmount)],
            ["نسبة الخسارة اليومية", percent.format(result.risk.dailyLossFraction)],
            ["بلوغ حد الخسارة", result.risk.lossLimitReached ? "نعم" : "لا"]
        ]));
        if (result.paper) cards.push(summaryCard("التنفيذ الورقي", [
            ["الربح أو الخسارة قبل التكاليف", number.format(result.paper.estimatedPnlBeforeCosts)],
            ["المخاطرة عند الوقف", number.format(result.paper.riskAtStop)],
            ["الحد التعليمي", result.paper.riskLimitPassed ? "مستوفى" : "متجاوز"]
        ]));
        if (result.paperProgress) {
            const progress = result.paperProgress;
            const usd = new Intl.NumberFormat("ar", { style: "currency", currency: "USD" });
            cards.push(summaryCard("سُلّم رأس المال الورقي · بيانات اختبار مدخلة", [
                ["الرصيد الختامي", usd.format(progress.endingEquityUsd)],
                ["أكبر تراجع من القمة", percent.format(progress.maxDrawdown)],
                ...progress.stages.map(({ fromUsd, targetUsd, firstHit }) => [
                    usd.format(fromUsd) + " ← " + usd.format(targetUsd),
                    firstHit ? firstHit.time + " · " + number.format(firstHit.observationsElapsed) + " فترات · تجاوز " +
                        usd.format(firstHit.overshootUsd) + (firstHit.crossedWithPreviousStage ? " · نفس مشاهدة المرحلة السابقة" : "") :
                        "لم يُرصد بلوغه"
                ])
            ]));
        }
        results.replaceChildren(...cards);
        status.textContent = "حُسبت النتائج من البيانات المدخلة. التنفيذ ورقي.";
    }, "market-lab-status", "جارٍ حساب النتائج…");
    return { clear() {
        panel.open = false;
        form.reset();
        status.replaceChildren();
        results.replaceChildren();
    } };
})();
