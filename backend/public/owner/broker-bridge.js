"use strict";

// Approval-only Tickmill/MT5 bridge: propose a gold ticket from one agent, approve or reject it.
window.brokerBridgeUI = (() => {
    const $ = id => document.getElementById(id);
    const NAMES = {
        TRADING_CHIEF_STRATEGIST: "كبير الاستراتيجيين", REGIME_SWITCHING_STRATEGIST: "استراتيجي الحالات (HMM)",
        TECHNICAL_ANALYST: "المحلل الفني", MOMENTUM_ANALYST: "محلل الزخم",
        VOLATILITY_REGIME_ANALYST: "محلل التقلب", VOLUME_LIQUIDITY_ANALYST: "محلل السيولة والحجم"
    };
    const STATUS = { proposed: "بانتظار موافقتك", approved: "موافَق — بانتظار MT5", rejected: "مرفوضة", expired: "انتهت صلاحيتها",
        sent: "أُرسلت إلى MT5", filled: "نُفّذت", failed: "لم تُنفّذ" };
    const num = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
    let loaded = false;

    function cell(text, className) { const td = document.createElement("td"); td.textContent = text; if (className) td.className = className; return td; }

    function render(state) {
        $("bridge-state").textContent = state.enabled ? "الجسر مفعّل · الرمز " + state.symbol + " · مخاطرة " + num.format(state.maxRisk * 100) + "% لكل صفقة"
            : "الجسر مطفأ (NEXUS_LIVE_TRADING_ENABLED). يمكنك اقتراح التذاكر ومراجعتها، لكن MT5 لن يستلمها.";
        $("bridge-state").dataset.tone = state.enabled ? "good" : "warn";
        const select = $("bridge-agent");
        if (!select.options.length) {
            for (const agent of state.agents) {
                const option = document.createElement("option");
                option.value = agent; option.textContent = NAMES[agent] ?? agent;
                if (agent === "VOLUME_LIQUIDITY_ANALYST") option.selected = true;
                select.append(option);
            }
        }
        $("bridge-tickets").replaceChildren(...state.tickets.map(t => {
            const tr = document.createElement("tr");
            const actions = document.createElement("td");
            if (t.status === "proposed") {
                const input = document.createElement("input");
                input.placeholder = "اكتب APPROVE";
                input.setAttribute("aria-label", "اكتب APPROVE للموافقة على صفقة بمال حقيقي");
                input.autocomplete = "off";
                const approve = document.createElement("button");
                approve.type = "button"; approve.textContent = "موافقة";
                approve.addEventListener("click", () => decide(t.id, "approve", input.value.trim()));
                const reject = document.createElement("button");
                reject.type = "button"; reject.textContent = "رفض"; reject.className = "secondary";
                reject.addEventListener("click", () => decide(t.id, "reject"));
                actions.append(input, approve, reject);
            } else actions.textContent = t.message ?? "";
            tr.append(cell(new Date(t.createdAt).toLocaleString("ar", { dateStyle: "short", timeStyle: "short" })),
                cell(NAMES[t.agent] ?? t.agent), cell(t.side === "buy" ? "شراء" : "بيع", t.side === "buy" ? "pos" : "neg"),
                cell(num.format(t.referencePrice)), cell(num.format(t.stopDistance)), cell(num.format(t.targetDistance)),
                cell(STATUS[t.status] ?? t.status), cell(t.lots === null ? "—" : num.format(t.lots)),
                cell(t.fillPrice === null ? "—" : num.format(t.fillPrice)), actions);
            return tr;
        }));
        $("bridge-empty").hidden = state.tickets.length > 0;
    }

    async function refresh() {
        try { render(await request("agents/control/broker")); loaded = true; }
        catch (error) { $("bridge-status").textContent = error.message; }
    }

    async function propose(event) {
        event.preventDefault();
        const status = $("bridge-status");
        status.textContent = "الوكيل يقرأ آخر شمعة يومية مغلقة للذهب…";
        try {
            const result = await request("agents/control/broker/propose", { body: { agent: $("bridge-agent").value } });
            status.textContent = result.created ? "تذكرة جديدة بانتظار موافقتك." : "لا صفقة الآن: " + (result.proposal.reason ?? "");
            await refresh();
        } catch (error) { status.textContent = error.message; }
    }

    async function decide(id, decision, confirm) {
        const status = $("bridge-status");
        if (decision === "approve" && confirm !== "APPROVE") { status.textContent = "اكتب APPROVE بالأحرف الكبيرة لتأكيد صفقة بمال حقيقي."; return; }
        try {
            await request("agents/control/broker/tickets/" + encodeURIComponent(id) + "/" + decision, { body: { confirm } });
            status.textContent = decision === "approve" ? "تمت الموافقة. أمام MT5 ثلاثون دقيقة لاستلامها." : "رُفضت التذكرة.";
            await refresh();
        } catch (error) { status.textContent = error.message; }
    }

    $("bridge-form").addEventListener("submit", propose);
    $("bridge-refresh").addEventListener("click", refresh);
    new IntersectionObserver(([entry]) => { if (entry.isIntersecting && !loaded && typeof token !== "undefined" && token) refresh(); })
        .observe($("broker-bridge"));
    return { clear() { loaded = false; $("bridge-tickets").replaceChildren(); $("bridge-status").textContent = ""; } };
})();
