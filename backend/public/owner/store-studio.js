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
    }
    function clear() {
        started = false; last = null;
        form.reset();
        status.textContent = "";
        $("studio-result").hidden = true;
        $("studio-history").replaceChildren();
    }
    return { start, clear };
})();
