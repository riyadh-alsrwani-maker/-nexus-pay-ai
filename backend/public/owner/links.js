"use strict";

// Owner screen of the link tracker: one link per video, its clicks, and the orders it brought.
window.linksUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const TONE = { winner: "good", review: "warn", wait: "" }, STATE = { winner: "يبيع", review: "يحتاج مراجعة", wait: "نجمع الأرقام" };
    let session = 0;
    const say = text => { $("lk-status").textContent = text; };
    const button = (text, work) => { const node = el("button", text); node.type = "button"; node.onclick = async () => { node.disabled = true; try { await work(); } catch (error) { say(error.message); } finally { node.disabled = false; } }; return node; };
    const tile = (label, value) => { const box = el("div", null, "studio-card"); box.append(el("span", label), el("strong", value)); return box; };
    function card(link, data) {
        const box = el("article", null, "connect-card"), head = el("header"), badge = el("span", link.archived ? "مؤرشف" : STATE[link.verdict.state], "connect-badge"), row = el("div", null, "connect-url");
        if (!link.archived) badge.dataset.tone = TONE[link.verdict.state];
        const full = (data.origin ?? location.origin) + link.path, code = el("code", full), sales = link.sales.map(s => `${s.value.toLocaleString("en")} ${s.currency}`).join(" + ");
        head.append(el("h4", link.name), badge);
        row.append(code, button("انسخ", async () => { try { await navigator.clipboard.writeText(full); say("نُسخ الرابط."); } catch { say("تعذّر النسخ. حدّد الرابط وانسخه."); } }));
        box.append(head, row, el("p", `${data.channels[link.channel]} · النقرات: ${link.clicks.toLocaleString("en")} · الطلبات: ${link.orders}${sales ? ` · القيمة: ${sales}` : ""}`), el("p", link.verdict.text, "connect-meta"),
            button(link.archived ? "أعد التفعيل" : "أرشف", async () => { await request(`links/${link.code}/archive`, { body: { archived: !link.archived } }); await refresh(); }));
        return box;
    }
    async function refresh() {
        const current = session, data = await request("links"); if (current !== session) return;
        const b = data.brief;
        $("lk-next").textContent = "الخطوة التالية: " + b.next;
        $("lk-brief").replaceChildren(tile("نقرات اليوم", b.clicksToday.toLocaleString("en")), tile("نقرات 7 أيام", b.clicksWeek.toLocaleString("en")), tile("طلبات 7 أيام", String(b.ordersWeek)),
            tile("طلبات عُرف مصدرها", String(b.matchedWeek)), tile("طلبات بلا مصدر", String(b.unknownWeek)));
        if (!$("lk-channel").options.length) $("lk-channel").replaceChildren(...Object.entries(data.channels).map(([id, name]) => new Option(name, id)));
        $("lk-list").replaceChildren(...(data.links.length ? data.links.map(link => card(link, data)) : [el("p", "لا روابط بعد. أنشئ رابطًا لكل فيديو قبل نشره.")]));
    }
    $("lk-form").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget, send = form.querySelector("button"); send.disabled = true;
        try { await request("links", { body: Object.fromEntries(new FormData(form)) }); form.elements.name.value = ""; await refresh(); say("الرابط جاهز. ضعه مع الفيديو."); }
        catch (error) { say(error.message); } finally { send.disabled = false; }
    });
    return { start: () => refresh().catch(error => say(error.message)), clear() { session++; for (const id of ["lk-list", "lk-brief"]) $(id).replaceChildren(); $("lk-next").textContent = ""; say(""); } };
})();
