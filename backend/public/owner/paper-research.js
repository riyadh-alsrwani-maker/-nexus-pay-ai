"use strict";

window.paperResearchUI = (() => {
    const root = element("workspace-markets");
    const form = element("paper-order-form");
    const orderResults = element("paper-order-results");
    const state = element("paper-bot-state");
    const newsItems = element("paper-news-items");
    const base = "agents/paper-research";
    const reasons = { notional_limit: "تجاوز القيمة الاسمية", capital_limit: "تجاوز رأس المال",
        risk_limit: "تجاوز حد المخاطرة", daily_loss_limit: "بلوغ حد الخسارة اليومية" };
    const labels = { units: "الوحدات", notional: "القيمة الاسمية", riskAtStop: "المخاطرة عند الوقف",
        estimatedPnlBeforeCosts: "نتيجة الخروج الافتراضية قبل التكاليف" };
    const decimal = value => value.trim().replace(/[٠-٩]/g, digit => String(digit.codePointAt(0) - 0x660)).replace(/[٫,]/g, ".");
    const showState = result => { state.textContent = result.enabled ? "بوت الأبحاث مفعّل" : "بوت الأبحاث متوقف"; };
    const fields = names => Object.fromEntries(names.map(name => [name, decimal(form.elements.namedItem(name).value)]).filter(([, value]) => value !== ""));

    const observer = new MutationObserver(async () => {
        const session = token;
        if (root.hidden || !session) return;
        try {
            const result = await request(base);
            if (session === token && !root.hidden) showState(result);
        } catch (error) { if (session === token) state.textContent = error.message; }
    });
    observer.observe(root, { attributes: true, attributeFilter: ["hidden"] });

    element("paper-university-link").addEventListener("click", () => {
        const university = element("owner-operations");
        university.dataset.lesson = "market_bot";
        if (university.open) element("university-refresh").click();
    });

    element("paper-order-example").onclick = () => {
        for (const [key, value] of Object.entries({ brokerReference:"PAPER-001",symbol:"DEMO",lots:"0.25",contractSize:"100",
            lotIncrement:"0.01",priceIncrement:"0.01",side:"buy",entryPrice:"10.00",stopPrice:"9.90",
            exitPrice:"10.50",startingCapital:"1000",maxNotional:"500",riskPercent:"0.5" })) form.elements.namedItem(key).value = value;
        orderResults.replaceChildren();
        element("paper-order-status").textContent = "تم تحميل مثال اصطناعي.";
    };
    action("paper-order-form", "submit", async () => {
        const session = token;
        const brokerReference = form.elements.namedItem("brokerReference").value.trim();
        const instrument = fields(["symbol","contractSize","lotIncrement","priceIncrement"]);
        const order = fields(["side","lots","entryPrice","stopPrice","exitPrice"]);
        const limits = fields(["startingCapital","maxNotional"]);
        const percent = decimal(form.elements.namedItem("riskPercent").value);
        if (percent) {
            if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(percent)) throw Error("أدخل نسبة المخاطرة بدقة تصل إلى أربع خانات.");
            const [whole, fraction = ""] = percent.split(".");
            const scaled = whole.padStart(3, "0") + fraction;
            limits.maxRiskFraction = BigInt(scaled.slice(0, 1)).toString() + "." + scaled.slice(1);
        }
        const result = await request(base + "/review", { body: { brokerReference, instrument, order, limits } });
        if (session !== token) return;
        const rows = Object.entries(labels).filter(([key]) => result.metrics[key] !== null && result.metrics[key] !== undefined)
            .map(([key, label]) => [label, result.metrics[key]]);
        orderResults.replaceChildren(summaryCard(result.eligible === null ? "نتيجة المحاكاة بالبيانات المتاحة" : result.eligible ? "ضمن حدود المحاكاة" : "تجاوز حدود المحاكاة", rows));
        element("paper-order-status").textContent = result.blockReasons.length ?
            result.blockReasons.map(reason => reasons[reason] ?? reason).join(" · ") : result.eligible === null ? "تُحسب القيم المتاحة فقط. أضف الأسعار والحدود لتقييم المخاطرة." : "حُسبت النتيجة ورقيًا.";
    }, "paper-order-status", "جارٍ فحص المحاكاة…");

    action("paper-news-form", "submit", async form => {
        const session = token;
        const topic = new FormData(form).get("topic");
        const result = await request(base + "/news/" + encodeURIComponent(topic));
        if (session !== token) return;
        newsItems.replaceChildren(...result.items.map(article => {
            const item = document.createElement("li");
            const link = document.createElement("a");
            link.textContent = article.title;
            link.href = article.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            item.append(link, " · " + article.domain);
            return item;
        }));
        element("paper-news-status").textContent = result.status === "unavailable" ? "تعذّر تحديث مزوّد الأخبار." :
            result.status === "empty" ? "لا توجد عناوين لهذه الفئة." : "عناوين منشورة عبر GDELT.";
    }, "paper-news-status", "جارٍ قراءة العناوين…");

    action("paper-bot-form","submit", async (_form, button) => {
        const session = token;
        const result = await request(base + "/control", { body: { command: button?.value } });
        if (session !== token) return;
        showState(result);
        element("paper-bot-message").textContent = result.queued ? "أضيفت مهمة أبحاث إلى الطابور." :
            result.enabled ? "حُفظ التشغيل. تراجع الجدولة توافر المزوّد دوريًا." : "توقفت جدولة المهام الجديدة.";
    }, "paper-bot-message", "جارٍ حفظ حالة البوت…");

    return { clear() {
        form.reset();
        element("paper-news-form").reset();
        orderResults.replaceChildren();
        newsItems.replaceChildren();
        for (const id of ["paper-order-status","paper-news-status","paper-bot-message"]) element(id).replaceChildren();
        state.textContent = "بانتظار قراءة حالة البوت";
    } };
})();
