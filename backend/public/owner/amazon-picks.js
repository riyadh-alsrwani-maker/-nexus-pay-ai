"use strict";

// The owner's view of "our picks from Amazon": state, Associates tag, and every recommendation with its link.
window.amazonPicksUI = (() => {
    const $ = id => document.getElementById(id);
    const el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const STATUS = { live: "معروض في الصفحة", hidden: "مخفي", refused: "رفضه المجلس" };
    let data = null, busy = false, active = 0, poll;

    function stateText() {
        if (data.running) return "الوكلاء يبحثون في أمازون السعودية الآن…";
        if (!data.gate) return "متوقف لأن البيع الآلي متوقف. فعّله من أعلى الصفحة.";
        if (!data.enabled) return "قسم أمازون متوقف.";
        if (!data.ready) return "ينتظر ربط Claude في Railway.";
        const run = data.lastRun;
        return `يعمل وحده كل 4 ساعات. في الصفحة ${data.live} ترشيحًا.` + (!run ? "" : run.ok ? ` آخر دورة: وجد ${run.found}، أضاف ${run.added}، رفض المجلس ${run.refused}.` : " تعثّرت آخر دورة: " + run.message);
    }
    function render() {
        if (!data) return;
        $("az-state").textContent = stateText();
        $("az-toggle").textContent = data.enabled ? "إيقاف قسم أمازون" : "تشغيل قسم أمازون";
        $("az-toggle").disabled = $("az-run").disabled = busy;
        $("az-tag-note").textContent = data.tag ? "المعرّف محفوظ، وكل الروابط تحمله الآن." : "لم تضف المعرّف بعد. الروابط تعمل، لكنها لا تحسب لك عمولة حتى تضيفه.";
        $("az-items").replaceChildren(...data.items.map(item => {
            const card = el("article", null, "ap-item"), head = el("header"), actions = el("div", null, "actions");
            head.append(el("h4", item.title ?? item.name), el("span", STATUS[item.status], "connect-meta"));
            card.append(head);
            if (item.body) card.append(el("p", item.body));
            if (item.reason) card.append(el("p", "السبب: " + item.reason));
            const open = el("a", "افتحه في أمازون"); open.href = item.url; open.target = "_blank"; open.rel = "noopener noreferrer"; actions.append(open);
            if (item.status !== "refused") {
                const button = el("button", item.status === "live" ? "إخفاء" : "إظهار"); button.type = "button"; button.disabled = busy;
                button.onclick = () => send(`amazon-picks/items/${item.id}/${item.status === "live" ? "hide" : "show"}`, {}, "az-state");
                actions.append(button);
            }
            if (item.status === "live" && data.tag) {
                const x = el("a", "انشره في X"); x.target = "_blank"; x.rel = "noopener noreferrer";
                x.href = "https://x.com/intent/post?" + new URLSearchParams({ text: item.post + " (إعلان: رابط بالعمولة)", url: item.url }); actions.append(x);
            }
            card.append(actions);
            return card;
        }));
    }
    function schedule(session) { clearTimeout(poll); if (data?.running) poll = setTimeout(() => refresh(session).catch(() => {}), 20_000); }
    async function refresh(session) { const next = await request("amazon-picks"); if (session !== active) return; data = next; render(); schedule(session); }
    async function send(path, body, statusId, done) {
        if (busy || !data) return;
        const session = active; let message = "";
        busy = true; render(); $(statusId).textContent = "جارٍ التنفيذ…";
        try { const next = await request(path, { body }); if (session !== active) return; data = next; message = done ?? ""; }
        catch (error) { message = error.message; }
        finally { busy = false; if (session === active) { render(); schedule(session); if (message || statusId !== "az-state") $(statusId).textContent = message; } }
    }
    $("az-toggle").onclick = () => send("amazon-picks/settings", { enabled: !data?.enabled }, "az-state");
    $("az-run").onclick = () => send("amazon-picks/run", {}, "az-state");
    $("az-settings").onsubmit = event => { event.preventDefault(); send("amazon-picks/settings", { tag: event.target.elements.tag.value }, "az-tag-status", "حُفظ المعرّف."); };
    async function start() {
        const session = ++active;
        try { await refresh(session); if (session === active) $("az-settings").elements.tag.value = data.tag ?? ""; }
        catch { if (session === active) $("az-state").textContent = "تعذّر تحميل قسم أمازون. حدّث الصفحة."; }
    }
    function clear() {
        active++; clearTimeout(poll); data = null; busy = false;
        $("az-items").replaceChildren(); for (const id of ["az-state", "az-tag-note", "az-tag-status"]) $(id).textContent = ""; $("az-settings").reset();
    }
    return { start, clear };
})();
