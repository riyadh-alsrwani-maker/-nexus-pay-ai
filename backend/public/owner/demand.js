"use strict";

// Products with proven demand elsewhere: price, evidence and source. Each has its own address inside the portal: /owner/#demand-<id>.
window.demandUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const link = (text, href) => { const a = el("a", text, "ad-save"); a.href = href; if (!href.startsWith("#")) { a.target = "_blank"; a.rel = "noopener"; } return a; };
    const MEASURE = { total: "منذ نشر العرض، تيك توك شوب أمريكا", monthly: "شهريًا لكل عرض، أمازون أمريكا" };
    const evidence = item => item.measure === "ratings" ? `${item.units.toLocaleString("en")} تقييم، لا وحدات` : item.units ? `${item.units.toLocaleString("en")} قطعة ${MEASURE[item.measure]}` : "لا رقم مبيعات منشور";
    let session = 0;
    function row(item, rate) {
        const li = el("li"), body = el("div"), links = el("div", null, "ad-channels"); li.id = "demand-" + item.id; li.tabIndex = -1;
        body.append(el("b", item.name), el("span", `${item.usd.toFixed(2)} دولارًا · نحو ${(item.usd * rate).toFixed(0)} ريالًا`), el("span", evidence(item)), el("span", item.note));
        links.append(link("رابطه في المشروع", "#" + li.id), link("المصدر", item.source));
        if (item.miracleUrl) links.append(link("صفحة البيع", item.miracleUrl)); else links.append(el("span", "لا صفحة بيع بعد", "connect-badge"));
        li.append(body, links); return li;
    }
    async function start() {
        const current = ++session;
        try {
            const data = await request("autopilot/demand"); if (current !== session) return;
            $("demand-note").replaceChildren(`أسعار بيع لدى متاجر أخرى وليست تكلفة شراء. آخر فحص ${data.checkedOn}. `, link("الجدول المحدّث", data.sheet));
            $("demand-list").replaceChildren(...data.products.map(item => row(item, data.rate))); $("demand-status").textContent = "";
            if (location.hash.startsWith("#demand-")) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "center" });
        } catch (error) { if (current === session) $("demand-status").textContent = error.message; }
    }
    return { start, clear() { session++; $("demand-list").replaceChildren(); $("demand-note").replaceChildren(); $("demand-status").textContent = ""; } };
})();
