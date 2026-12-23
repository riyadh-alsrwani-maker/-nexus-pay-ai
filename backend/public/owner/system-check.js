"use strict";

// Toolbar: reload in place, and a live check of the links, the task queue and every agent.
window.systemCheckUI = (() => {
    const $ = id => document.getElementById(id);
    const MARK = { ok: "يعمل", warn: "يحتاجك", fail: "عطل", idle: "جاهز" }, ORDER = ["fail", "warn", "ok", "idle"];
    const el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const time = at => new Date(at).toLocaleString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    let session = 0;

    function line(name, item) {
        const li = el("li"), badge = el("span", MARK[item.state], "check-badge");
        badge.dataset.state = item.state;
        const body = el("div"), detail = item.detail ? window.liveAgentsUI?.explain?.(item.detail) ?? item.detail : "";
        body.append(el("strong", name), el("span", [item.text, detail, item.at && time(item.at)].filter(Boolean).join(" · ")));
        li.append(badge, body);
        return li;
    }
    function draw(report) {
        const { totals, items, agents } = report, broken = items.filter(item => item.state === "fail").length, waiting = items.filter(item => item.state === "warn").length;
        $("check-summary").textContent = (broken ? `عدد الأعطال: ${broken}. ` : waiting ? `لا أعطال. ما يحتاجك: ${waiting}. ` : "كل أجزاء النظام تعمل. ") +
            `الوكلاء ${totals.agents}: ` + [[totals.ok, "أثبتوا عملهم حديثًا"], [totals.idle, "جاهزون ولا مهمة حديثة لهم"], [totals.warn, "موقوفون"], [totals.fail, "تعثّرت آخر مهمة لهم"]].filter(([n]) => n).map(([n, text]) => `${n} ${text}`).join("، ") + ".";
        $("check-items").replaceChildren(...items.map(item => line(item.name, item)));
        const sorted = [...agents].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
        $("check-agents").replaceChildren(...sorted.map(agent => line(window.liveAgentsUI?.nameOf?.(agent.id) ?? agent.id, agent)));
        $("check-time").textContent = "وقت الفحص: " + time(report.at);
        $("check-result").hidden = false;
    }
    async function run() {
        const now = session, button = $("system-check");
        $("check-panel").hidden = false;
        button.disabled = true;
        $("check-summary").textContent = "جارٍ فحص الروابط والوكلاء. قد يستغرق ذلك نصف دقيقة…";
        try { const report = await request("system-check", { body: {} }); if (now === session) draw(report); }
        catch (error) { if (now === session) $("check-summary").textContent = "تعذّر الفحص: " + error.message; }
        finally { button.disabled = false; }
    }
    $("page-refresh").onclick = () => location.reload();
    $("system-check").onclick = run;
    $("check-close").onclick = () => { $("check-panel").hidden = true; };
    return { clear() { session++; $("check-panel").hidden = true; $("check-result").hidden = true; for (const id of ["check-items", "check-agents"]) $(id).replaceChildren(); $("check-summary").textContent = ""; } };
})();
