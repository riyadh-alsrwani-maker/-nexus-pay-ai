"use strict";

// The owner's conversation with the chief executive agent. Orders, results and decisions are drawn from the server's record.
window.ceoUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const STAGE = { thinking: "المدير يقرأ وضع المشروع ويضع الخطة", working: "الوكلاء يعملون", reviewing: "المدير يراجع نتائج الوكلاء" };
    const ORDER = { queued: "ينتظر دوره", running: "يعمل الآن", completed: "سلّم النتيجة", failed: "تعثّر" };
    const STARTS = ["ما وضع المشروع اليوم؟", "أي منتج نبدأ به ولماذا؟", "وزّع عمل اليوم على الوكلاء"];
    const name = id => window.liveAgentsUI?.nameOf?.(id) ?? id;
    let session = 0, timer, drawn = "", shown = 0, orderList = [];
    const button = (text, work) => { const node = el("button", text); node.type = "button"; node.onclick = work; return node; };

    function said(who, text, cls) { const box = el("div", null, "ceo-say " + cls); box.append(el("b", who), el("p", text)); return box; }
    function orders(turn) {
        const list = el("ul", null, "ceo-orders");
        for (const order of turn.orders) {
            const li = el("li"), head = el("header"), more = el("details"); li.dataset.state = order.status;
            head.append(el("b", order.name ?? name(order.agent)), el("span", order.status === "failed" ? order.error : ORDER[order.status], "connect-badge"));
            more.append(el("summary", order.text ? "المهمة والنتيجة" : "المهمة"), el("p", order.brief)); if (order.text) more.append(el("pre", order.text));
            li.append(head, more); list.append(li);
        }
        return list;
    }
    function decision(turn, offer, index) {
        const box = el("div", null, "ceo-decision"); box.dataset.state = offer.state; box.append(el("b", offer.label));
        if (offer.warning) box.append(el("p", offer.warning));
        if (offer.url) { const a = el("a", "شاهد شكل المنتج عند المورد"); a.href = offer.url; a.target = "_blank"; a.rel = "noopener"; box.append(a); }
        if (offer.state !== "pending") { box.append(el("p", offer.result ?? "يُنفَّذ الآن")); return box; }
        const row = el("div", null, "actions");
        const send = approve => async () => { for (const b of row.children) b.disabled = true; await act(() => request(`ceo/turns/${turn.id}/actions/${index}`, { body: { approve } })); };
        row.append(button("أوافق", send(true)), button("لا", send(false))); box.append(row); return box;
    }
    function draw(data) {
        const key = JSON.stringify(data); if (key === drawn) return;
        const talk = $("ceo-talk"), open = new Set([...talk.querySelectorAll("details[open]")].map(d => d.dataset.key)); drawn = key;
        const atEnd = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 80;
        talk.replaceChildren(...(data.turns.length ? data.turns.flatMap(turn => {
            const parts = [said("أنت", turn.text, "ceo-owner")];
            if (turn.reply) parts.push(said("المدير التنفيذي", turn.reply, "ceo-boss"));
            if (turn.orders.length) parts.push(orders(turn));
            if (turn.summary) parts.push(said("المدير التنفيذي", turn.summary, "ceo-boss"));
            if (turn.note) parts.push(el("p", turn.note, "ceo-note"));
            turn.proposals.forEach((offer, index) => parts.push(decision(turn, offer, index)));
            parts.forEach((part, p) => part.querySelectorAll?.("details").forEach((d, i) => { d.dataset.key = `${turn.id}-${p}-${i}`; d.open = open.has(d.dataset.key); }));
            return parts;
        }) : [el("p", "لا رسائل بعد. اكتب للمدير ما تريد إنجازه.", "ceo-note")]));
        const fresh = [...talk.children].slice(shown); if (shown && fresh.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) gsap.from(fresh, { y: 14, autoAlpha: 0, duration: 0.4, stagger: 0.07, ease: "power3.out", clearProps: "all" });
        shown = talk.children.length; orderList = data.turns.at(-1)?.orders ?? []; window.ceoMap?.orders(orderList);
        if (atEnd) talk.scrollTop = talk.scrollHeight;
        const active = data.turns.find(turn => STAGE[turn.status]);
        $("ceo-status").textContent = active ? STAGE[active.status] : data.ready ? "" : "المدير غير متصل. اربط Claude في Railway ليبدأ العمل.";
        $("ceo-send").disabled = data.busy || !data.ready; $("ceo-stop").hidden = !data.busy;
        $("ceo-starts").hidden = data.busy || !data.ready;
    }
    async function act(work) {
        const now = session; clearTimeout(timer);
        try { const data = await work(); if (now === session) show(data); return true; }
        catch (error) { if (now === session) { drawn = ""; await refresh(); if (now === session) $("ceo-status").textContent = error.message; } return false; }
    }
    // The portal shares one request allowance, so this asks only while the CEO is busy.
    function show(data) { draw(data); clearTimeout(timer); if (data.busy) timer = setTimeout(refresh, document.hidden ? 60_000 : 12_000); }
    async function refresh() {
        const now = session;
        try { const data = await request("ceo"); if (now === session) show(data); }
        catch (error) { if (now === session) { $("ceo-status").textContent = error.message; timer = setTimeout(refresh, 60_000); } }
    }
    const STATE = { ready: "يبحث وينفّذ", draft: "يجهّز مسودة" };
    const own = skill => skill.agent === "CENTRAL_ORCHESTRATOR", does = skill => skill.needs || (own(skill) ? "يقوم بها المدير نفسه" : STATE[skill.state]);
    function use(skill) { const text = $("ceo-text"); text.value = `استخدم مهارة «${skill.name}»: `; text.focus(); text.scrollIntoView({ block: "center" }); }
    if (window.ceoMap) window.ceoMap.onPick = skill => {
        const box = $("ceo-pick"); box.hidden = !skill; if (!skill) return;
        $("ceo-pick-name").textContent = skill.name; $("ceo-pick-note").textContent = does(skill); $("ceo-pick-use").hidden = own(skill); $("ceo-pick-use").onclick = () => { window.ceoMap.unpick(); use(skill); };
    };
    $("ceo-pick-close").onclick = () => window.ceoMap?.unpick();
    $("ceo-core").onclick = () => { $("ceo-text").focus({ preventScroll: true }); $("ceo-form").scrollIntoView({ block: "nearest" }); };
    async function skills() {
        const now = session, data = await request("ceo/skills"); if (now !== session) return;
        window.ceoMap?.library(data); window.ceoMap?.orders(orderList);
        $("ceo-skills").replaceChildren(...data.groups.map(group => {
            const mine = data.skills.filter(skill => skill.group === group.id), box = el("details"), list = el("ul");
            list.append(...mine.map(skill => {
                const li = el("li");
                li.append(own(skill) ? el("b", skill.name) : button(skill.name, () => use(skill)), el("span", does(skill)));
                return li;
            }));
            box.append(el("summary", `${group.name} (${mine.length})`), list); return box;
        }));
    }
    const send = text => act(() => request("ceo/messages", { body: { text } }));
    $("ceo-form").onsubmit = async event => { event.preventDefault(); const box = $("ceo-text"), text = box.value.trim(); if (!text) return; $("ceo-send").disabled = true; if (await send(text)) box.value = ""; };
    $("ceo-stop").onclick = () => act(() => request("ceo/stop", { body: {} }));
    $("ceo-starts").append(...STARTS.map(text => button(text, () => send(text))));
    return { start() { session++; refresh(); skills().catch(() => {}); }, clear() { session++; clearTimeout(timer); drawn = ""; shown = 0; orderList = []; window.ceoMap?.clear(); $("ceo-pick").hidden = true; $("ceo-talk").replaceChildren(); $("ceo-skills").replaceChildren(); $("ceo-status").textContent = ""; $("ceo-text").value = ""; } };
})();
