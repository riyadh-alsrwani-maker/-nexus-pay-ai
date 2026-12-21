"use strict";

window.storeStudioUI = (() => {
    const $ = id => document.getElementById(id);
    const form = $("studio-form");
    const status = $("studio-status");
    let last = null, started = false;
    const PLATFORM = { shopify: "Shopify", salla: "سلة", zid: "زد", youcan: "YouCan", woocommerce: "WooCommerce", expandcart: "ExpandCart",
        wix: "Wix", magento: "Magento", bigcommerce: "BigCommerce", unknown: "غير معروفة" };
    const SIGNAL = { countdown: "عدّاد تنازلي", free_shipping: "شحن مجاني", gift_or_bundle: "هدية أو باقة", reviews_widget: "تقييمات",
        ugc_video: "فيديوهات عملاء", guarantee: "ضمان / استرجاع", low_stock: "تنبيه كمية محدودة", faq: "أسئلة شائعة",
        whatsapp: "واتساب", sticky_cart: "زر سلة ثابت", size_guide: "دليل مقاسات" };
    const TRACKER = { meta_pixel: "Meta Pixel", tiktok_pixel: "TikTok Pixel", snap_pixel: "Snap Pixel", google_tag: "Google Tag" };
    const li = (text, cls) => { const item = document.createElement("li"); item.textContent = text; if (cls) item.className = cls; return item; };
    const card = (label, value) => {
        const div = document.createElement("div");
        div.className = "studio-card";
        const l = document.createElement("span"); l.textContent = label;
        const v = document.createElement("strong"); v.textContent = value ?? "—";
        div.append(l, v);
        return div;
    };
    const money = (v, c) => {
        if (v == null) return "—";
        try { return new Intl.NumberFormat("en-US", { style: "currency", currency: c || "USD", currencyDisplay: "code" }).format(v); } catch { return v + " " + (c ?? ""); }
    };

    function show({ analysis: a, blueprint: b }) {
        last = { analysis: a, blueprint: b };
        const p = a.product;
        const local = b.pricing?.local;
        $("studio-cards").replaceChildren(
            card("المنصة", PLATFORM[a.platform] ?? a.platform),
            card("المنتج", p?.name ?? (a.page.isProductPage ? "صفحة منتج" : "صفحة متجر")),
            card("السعر المرجعي", p ? money(p.price, p.currency) + (p.compareAt ? " · قبل الخصم " + money(p.compareAt, p.currency) : "") : null),
            card("الخصم المعلن", p?.discountPercent ? p.discountPercent + "%" : "لا يوجد"),
            card("التقييمات المعلنة", a.rating?.count ? a.rating.value + " من " + a.rating.count + " تقييم" : "غير معلنة"),
            card("السعر المقترح في " + b.market.name, local?.price != null ? money(local.price, local.currency) : local?.needsRate ? "أدخل سعر الصرف" : "حدّده من تكلفتك"),
            card("الضريبة في " + b.market.name, Math.round(b.market.vat * 1000) / 10 + "%"),
            card("اتجاه الصفحة", a.page.rtl ? "عربي (RTL)" : b.rtlNeeded ? "يحتاج تعريب RTL" : "LTR")
        );
        $("studio-sections").replaceChildren(...(a.sections.length ? a.sections.map(s => li((s.level === 1 ? "▣ " : s.level === 2 ? "▢ " : "· ") + s.text))
            : [li("لم تُعثر على عناوين واضحة (قد تكون الصفحة مبنية بالجافاسكربت).", "muted")]));
        $("studio-plan").replaceChildren(...b.sections.map(s => li(s.label)));
        const found = Object.entries(a.signals).filter(([, on]) => on).map(([id]) => SIGNAL[id] ?? id);
        $("studio-signals").replaceChildren(...[...found, ...a.payments.map(id => "دفع: " + id), ...a.trackers.map(id => "تتبع: " + (TRACKER[id] ?? id))]
            .map(text => li(text)), ...(found.length || a.payments.length ? [] : [li("لا شيء واضح", "muted")]));
        $("studio-payments").replaceChildren(...(b.missingPayments.length ? b.missingPayments.map(text => li(text)) : [li("مغطاة", "muted")]));
        $("studio-honesty").replaceChildren(...[...b.honesty.map(h => li(h.rule)), ...b.rules.map(r => li(r))]);
        $("studio-result").hidden = false;
        $("studio-agent-status").textContent = "";
    }

    form.onsubmit = async event => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(form));
        status.textContent = "جارٍ قراءة المتجر وتحليله…";
        form.querySelector("button").disabled = true;
        try {
            const result = await request("store-studio/analyze", { body });
            show(result);
            status.textContent = "اكتمل التحليل: " + result.analysis.domain;
            history();
        } catch (error) {
            status.textContent = "تعذّر التحليل: " + error.message;
        } finally { form.querySelector("button").disabled = false; }
    };

    $("studio-agents").onclick = async () => {
        if (!last) return;
        const a = last.analysis, b = last.blueprint;
        const input = ["Store analysis for an original rebuild (do not copy text, images or brand):",
            "Domain: " + a.domain + " | Platform: " + a.platform,
            "Product: " + (a.product?.name ?? "n/a") + " | Price: " + (a.product?.price ?? "n/a") + " " + (a.product?.currency ?? "") +
                (a.product?.discountPercent ? " | Discount " + a.product.discountPercent + "%" : ""),
            "Sections: " + a.sections.map(s => s.text).slice(0, 20).join(" / "),
            "Signals: " + Object.entries(a.signals).filter(([, on]) => on).map(([id]) => id).join(", "),
            "Payments seen: " + a.payments.join(", "),
            "Target market: " + b.market.name + " (" + b.market.currency + ", VAT " + b.market.vat * 100 + "%)",
            "Missing payments for market: " + b.missingPayments.join(", "),
            "Verify before reuse: " + b.honesty.map(h => h.id).join(", "),
            "Task: draft an Arabic launch plan with section order, honest offer, Arabic headline ideas and payment/delivery setup."].join("\n");
        $("studio-agent-status").textContent = "جارٍ الإرسال…";
        try {
            const result = await request("agents/tasks", { body: { agent: "STORE_STRATEGIST", provider: "local", input: input.slice(0, 6000) } });
            $("studio-agent-status").textContent = "أُرسلت المهمة إلى استراتيجي المتاجر (" + (result.task?.id ?? "") + "). تابع النتيجة في عالم الوكلاء.";
        } catch (error) {
            $("studio-agent-status").textContent = "لم تُرسل: " + error.message;
        }
    };

    const PLATFORM_STEPS = {
        salla: { name: "سلة", steps: [
            "أنشئ متجرك في سلة بالباقة المجانية (بيسك) من المتصفح.",
            "سجّل حساب شريك مطوّر في بوابة شركاء سلة وأنشئ تطبيقًا خاصًا، ثم ثبّته على متجرك.",
            "في إعدادات Webhooks للتطبيق: الحدث order.created، رابط البطاقة، والأمان Signature.",
            "انسخ المفتاح السري وضعه في Railway باسم المتغير الظاهر في البطاقة.",
            "عند تفعيل مدى والبطاقات رقِّ إلى باقة سلة بلس."] },
        zid: { name: "زد", steps: [
            "أنشئ متجرك في زد بالباقة المجانية (البداية).",
            "سجّل حساب شريك في لوحة شركاء زد وأنشئ تطبيقًا خاصًا، ثم ثبّته على متجرك.",
            "أضف Webhook للحدث order.create برابط البطاقة، مع رمز تفويض (Authorization) تختاره أنت.",
            "ضع نفس الرمز في Railway باسم المتغير الظاهر في البطاقة.",
            "عند تفعيل مدى والبطاقات (زد باي) رقِّ إلى باقة الانطلاقة."] },
        shopify: { name: "Shopify", steps: [
            "من Settings ثم Notifications ثم Webhooks أنشئ Webhook من نوع Order creation بصيغة JSON.",
            "استخدم رابط البطاقة، وانسخ مفتاح التوقيع الظاهر في نفس الصفحة.",
            "ضع المفتاح في Railway باسم المتغير الظاهر في البطاقة."] }
    };
    async function connections() {
        try {
            const { platforms } = await request("store-studio/connections");
            $("connect-cards").replaceChildren(...platforms.map(p => {
                const info = PLATFORM_STEPS[p.id];
                const card = document.createElement("article");
                card.className = "connect-card";
                const head = document.createElement("header");
                const h = document.createElement("h4"); h.textContent = info.name;
                const badge = document.createElement("span");
                badge.className = "connect-badge";
                badge.textContent = !p.configured ? "غير مربوط" : p.lastOrderAt ? "مربوط · يستقبل الطلبات" : "مفعّل · بانتظار أول طلب";
                badge.dataset.tone = !p.configured ? "muted" : p.lastOrderAt ? "good" : "warn";
                head.append(h, badge);
                const url = document.createElement("div"); url.className = "connect-url";
                const code = document.createElement("code"); code.textContent = p.webhookUrl;
                const copy = document.createElement("button"); copy.type = "button"; copy.textContent = "نسخ الرابط";
                copy.onclick = async () => {
                    try { await navigator.clipboard.writeText(p.webhookUrl); copy.textContent = "تم النسخ"; }
                    catch { copy.textContent = "انسخه يدويًا"; }
                    setTimeout(() => { copy.textContent = "نسخ الرابط"; }, 2000);
                };
                url.append(code, copy);
                const variable = document.createElement("p"); variable.className = "connect-meta";
                variable.textContent = "متغير Railway: " + p.variable;
                variable.dir = "auto";
                const meta = document.createElement("p"); meta.className = "connect-meta";
                meta.textContent = p.lastOrderAt ? "آخر طلب: " + new Date(p.lastOrderAt).toLocaleString("ar-SA-u-nu-latn", { timeZone: "Asia/Riyadh" }) +
                    " · طلبات آخر 24 ساعة: " + p.ordersLast24h : "لم يصل أي طلب بعد.";
                const steps = document.createElement("ol");
                steps.append(...info.steps.map(text => li(text)));
                card.append(head, url, variable, meta, steps);
                return card;
            }));
            $("connect-status").textContent = "";
        } catch (error) { $("connect-status").textContent = "تعذّر قراءة حالة الربط: " + error.message; }
    }

    $("team-form").onsubmit = async event => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData($("team-form")));
        const button = $("team-form").querySelector("button");
        button.disabled = true;
        $("team-status").textContent = "جارٍ الإرسال…";
        try {
            const result = await request("agents/tasks", { body: { agent: body.agent, provider: "local", input: String(body.input).slice(0, 5000) } });
            $("team-status").textContent = "أُرسلت المهمة (" + (result.task?.id ?? "") + "). تابع النتيجة في عالم الوكلاء.";
            $("team-form").reset();
        } catch (error) { $("team-status").textContent = "لم تُرسل: " + error.message; }
        finally { button.disabled = false; }
    };

    async function history() {
        try {
            const { analyses } = await request("store-studio/history");
            $("studio-history").replaceChildren(...(analyses.length ? analyses.map(item =>
                li(new Date(item.createdAt).toLocaleString("ar-SA-u-nu-latn", { timeZone: "Asia/Riyadh" }) + " · " + item.market + " · " + item.url))
                : [li("لا توجد تحليلات بعد.", "muted")]));
        } catch { /* optional */ }
    }

    async function start() {
        if (started) return;
        started = true;
        try {
            const { markets } = await request("store-studio/markets");
            $("studio-market").replaceChildren(...markets.map(m => new Option(m.name + " · " + m.currency, m.code)));
        } catch { $("studio-market").replaceChildren(new Option("السعودية · SAR", "SA")); }
        history();
        connections();
    }
    function clear() {
        started = false; last = null;
        form.reset();
        status.textContent = "";
        $("studio-result").hidden = true;
        $("studio-history").replaceChildren();
        $("connect-cards").replaceChildren();
        $("connect-status").textContent = "";
        $("team-form").reset();
        $("team-status").textContent = "";
    }
    return { start, clear };
})();
