"use strict";

(() => {
    const center = element("growth-center");
    const privateSection = element("private");
    const status = element("growth-status");
    const forms = [...center.querySelectorAll("form[data-growth]")];
    const draftSelect = element("growth-draft-select");
    const campaignSelect = element("growth-campaign-select");
    const recordSelectors = [draftSelect, campaignSelect];

    const entries = {
        research: { title: "title", fields: [["السوق", "market"], ["الملخّص", "summary"], ["المصدر", "source"], ["الحالة", "status"]] },
        leads: { title: "organization", fields: [["القطاع", "sector"], ["مجال الاهتمام", "interest"], ["المصدر", "source"], ["التقييم", "quality"]] },
        drafts: { title: "title", fields: [["اللغة", "language"], ["المحتوى", "body"], ["الحالة", "status"]] },
        posts: { title: "channel", fields: [["المسودة", "draftId"], ["الموعد", "scheduledAt"], ["الحالة", "status"]] },
        campaigns: { title: "name", fields: [["الجمهور", "audience"], ["الهدف", "goal"], ["مؤشر الأداء", "kpi"]] },
        "campaign-results": { title: "campaignId", fields: [["القناة", "channel"], ["التاريخ", "date"], ["مرات الظهور", "impressions"], ["النقرات", "clicks"], ["المصدر", "source"]] },
        inquiries: { title: "question", fields: [["الرد المحفوظ", "answer"], ["الحالة", "status"]] },
        events: { title: "action", fields: [["الوقت", "at"]] }
    };
    const translations = {
        low: "منخفض", medium: "متوسط", high: "مرتفع", ar: "العربية", en: "الإنجليزية",
        linkedin: "LinkedIn", x: "X", instagram: "Instagram", facebook: "Facebook",
        scheduled: "مجدول محليًا", draft: "مسودة", human_review: "بانتظار مراجعة بشرية",
        answered_locally: "أُعدّ رد محلي", awaiting_provider: "بانتظار ربط مزوّد النشر",
        recorded: "مسجّل", review_required: "يتطلّب المراجعة", draft_queued: "قيد إعداد المسودة",
        analysis_queued: "قيد التحليل", snapshot_only: "لقطة بيانات", planning: "قيد التخطيط"
    };
    const metrics = {
        totalLeads: "الجهات المسجّلة", registrations: "التسجيلات", conversionRate: "معدل التحويل",
        acquisitionCost: "تكلفة الاكتساب", attributedRevenue: "الإيرادات المنسوبة"
    };
    let pending;

    const make = (tag, text) => {
        const node = document.createElement(tag);
        node.textContent = text;
        return node;
    };

    function visible(session) {
        return Boolean(session && session === token && !privateSection.hidden && center.open);
    }

    function displayValue(value, field, titles) {
        if (["draftId", "campaignId"].includes(field)) return titles.get(value) ?? value;
        if (["scheduledAt", "at"].includes(field) && Number.isFinite(Date.parse(value))) {
            return new Date(value).toLocaleString("ar-SA", { dateStyle: "short", timeStyle: "short" });
        }
        if (typeof value === "string") {
            const translated = ["quality", "language", "channel", "status"].includes(field);
            return translated && Object.hasOwn(translations, value) ? translations[value] : value;
        }
        if (typeof value === "number") return String(value);
        return "";
    }

    function renderRecords(kind, records, titles) {
        const list = document.createElement("ul");
        list.className = "growth-records";
        const definition = entries[kind];
        for (const record of records.slice(0, 20)) {
            const item = document.createElement("li");
            item.append(make("strong", displayValue(record[definition.title] ?? record.kind, definition.title, titles)));
            for (const [label, field] of definition.fields) {
                const value = displayValue(record[field] ?? (field === "at" ? record.createdAt : undefined), field, titles);
                if (value) item.append(make("p", label + " · " + value));
            }
            const taskText = record.task?.result?.text;
            if (typeof taskText === "string") item.append(make("p", taskText));
            list.append(item);
        }
        element("growth-" + kind).replaceChildren(list.children.length ? list : make("p", "لا توجد سجلات."));
    }

    function renderGrowth(data) {
        const drafts = new Map(data.drafts.map(draft => [draft.id, draft.title]));
        const campaigns = new Map(data.campaigns.map(campaign => [campaign.id, campaign.name]));
        const titles = new Map([...drafts, ...campaigns]);
        for (const kind of Object.keys(entries)) {
            renderRecords(kind, data[kind === "campaign-results" ? "campaignResults" : kind] ?? [], titles);
        }
        fillSelect(draftSelect.id, [...drafts].map(([value, label]) => ({ value, label })));
        fillSelect(campaignSelect.id, [...campaigns].map(([value, label]) => ({ value, label })));
        for (const select of recordSelectors) select.form.querySelector("button").disabled = !select.options.length;
        center.querySelector('[name="automatic"]').checked = data.settings.automatic === true;

        const cards = Object.entries(metrics).map(([name, label]) => {
            const card = document.createElement("div");
            card.className = "growth-metric";
            card.append(make("strong", label), make("span", data.analytics[name] ?? "غير متاح"));
            return card;
        });
        const sources = data.analytics.sources;
        if (sources?.length) {
            const card = document.createElement("div");
            card.className = "growth-metric";
            card.append(make("strong", "مصادر الجهات"));
            for (const { source, count } of sources) card.append(make("p", source + " · " + count));
            cards.push(card);
        }
        element("growth-analytics").replaceChildren(...cards);
    }

    async function refresh(session) {
        const data = await request("growth");
        if (visible(session)) renderGrowth(data);
    }

    async function operate(button, work) {
        const session = token;
        if (pending || !visible(session)) return;
        const operation = {};
        pending = operation;
        button.disabled = true;
        center.setAttribute("aria-busy", "true");
        status.textContent = "جارٍ التحميل…";
        try {
            const message = await work(session);
            if (visible(session)) status.textContent = message ?? "";
        } catch (error) {
            if (visible(session)) status.textContent = error.message;
        } finally {
            if (pending === operation) {
                pending = undefined;
                button.disabled = recordSelectors.some(select => select.form === button.form && !select.options.length);
                center.removeAttribute("aria-busy");
            }
        }
    }

    for (const form of forms) {
        form.addEventListener("submit", event => {
            event.preventDefault();
            const button = event.submitter ?? form.querySelector("button");
            void operate(button, async session => {
                let kind = form.dataset.growth;
                let body = Object.fromEntries(new FormData(form));
                if (kind === "settings") body = { automatic: form.elements.namedItem("automatic").checked };
                if (kind === "posts") body.scheduledAt = new Date(body.scheduledAt).toISOString();
                if (kind === "campaign-results") {
                    body.impressions = Number(body.impressions);
                    body.clicks = Number(body.clicks);
                }
                if (button.value === "ai-draft") kind = button.value;
                const result = await request("growth/" + kind, { body });
                if (!visible(session)) return;
                const receipt = kind === "ai-draft" ? "أضيف طلب إعداد المسودة إلى الوكلاء · " + result.taskId : "تم الحفظ.";
                if (kind !== "settings") form.reset();
                try {
                    await refresh(session);
                } catch {
                    return receipt + " تعذّر تحديث السجل، جرّب تحديثه يدويًا.";
                }
                return receipt;
            });
        });
    }

    const refreshButton = element("growth-refresh");
    refreshButton.addEventListener("click", () => { void operate(refreshButton, refresh); });
    center.addEventListener("toggle", () => {
        if (center.open) void operate(refreshButton, refresh);
    });
    new MutationObserver(() => {
        if (!privateSection.hidden) return;
        pending = undefined;
        center.open = false;
        center.removeAttribute("aria-busy");
        status.textContent = "";
        for (const kind of Object.keys(entries)) element("growth-" + kind).replaceChildren();
        element("growth-analytics").replaceChildren();
        for (const select of recordSelectors) select.replaceChildren();
        for (const form of forms) {
            form.reset();
            for (const button of form.querySelectorAll("button")) button.disabled = recordSelectors.some(select => select.form === form);
        }
        refreshButton.disabled = false;
    }).observe(privateSection, { attributes: true, attributeFilter: ["hidden"] });
})();
