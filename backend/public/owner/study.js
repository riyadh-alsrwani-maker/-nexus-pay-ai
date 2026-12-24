"use strict";

// The market study and sales plan the agents work from: local price, our price, and the most we may pay delivered.
window.studyUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const STATE = { go: ["ابحث الآن", "good"], maybe: ["بشرط شحن رخيص", "warn"] };
    let session = 0;
    function row(p) {
        const li = el("li"), body = el("div"), links = el("div", null, "ad-channels"), badge = el("span", STATE[p.verdict][0], "connect-badge"); badge.dataset.tone = STATE[p.verdict][1];
        body.append(el("b", p.name), el("span", `السعر المحلي ${p.local} · سعرنا ${p.price} ريالًا`), el("span", `أقصى تكلفة مع الشحن: ${p.maxCost} ريالًا`), ...(p.note ? [el("span", p.note)] : []));
        links.append(badge);
        if (p.source) { const a = el("a", "مصدر السعر", "ad-save"); a.href = p.source; a.target = "_blank"; a.rel = "noopener"; links.append(a); }
        li.append(body, links); return li;
    }
    async function start() {
        const current = ++session;
        try {
            const data = await request("autopilot/study"); if (current !== session) return;
            $("study-goal").textContent = "الهدف: " + data.strategy.goal; $("study-note").textContent = `${data.note} آخر فحص ${data.checkedOn}.`;
            $("study-list").replaceChildren(...data.products.filter(p => p.verdict !== "skip").map(row));
            $("study-skip").replaceChildren(...data.products.filter(p => p.verdict === "skip").map(p => el("li", `${p.name}: السعر المحلي ${p.local}، ولا يبقى للتكلفة والشحن إلا ${p.maxCost} ريالًا`)));
            $("study-plan").replaceChildren(...data.strategy.steps.map(step => { const li = el("li"); li.append(el("b", `${step.phase} (${step.days}): `), step.task); return li; }));
            $("study-rules").replaceChildren(...data.strategy.rules.map(rule => el("li", rule))); $("study-status").textContent = "";
        } catch (error) { if (current === session) $("study-status").textContent = error.message; }
    }
    return { start, clear() { session++; for (const id of ["study-list", "study-skip", "study-plan", "study-rules"]) $(id).replaceChildren(); for (const id of ["study-goal", "study-note", "study-status"]) $(id).textContent = ""; } };
})();
