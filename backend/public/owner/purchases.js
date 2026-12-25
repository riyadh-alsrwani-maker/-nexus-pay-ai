"use strict";

// The «الشراء الآلي من CJ» part of the autopilot tab.
window.purchasesUI = (() => {
    const $ = id => document.getElementById(id);
    const STATUS = { open: ["ينتظر الشراء", "warn"], paying: ["نتأكد من الدفع", "warn"], paid: ["تم الشراء، وينتظر الشحن", "good"], shipped: ["شُحن، وأُرسل رقم التتبع", "good"], closed: ["أُغلق دون شراء", ""] };
    const el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const sar = value => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value) + " ريال";
    let data = null, active = 0, busy = false, poll;

    function render() {
        const s = data.settings, missing = [!data.configured.cj && "CJ", !data.configured.shopify && "Shopify"].filter(Boolean);
        $("buy-toggle").textContent = s.enabled ? "إيقاف الشراء الآلي" : "تشغيل الشراء الآلي";
        $("buy-toggle").setAttribute("aria-pressed", String(s.enabled));
        $("buy-toggle").disabled = busy || (!s.enabled && missing.length > 0);
        $("buy-test").disabled = busy || data.busy || !data.configured.cj;
        $("buy-state").textContent = missing.length ? "ينتظر ربط " + missing.join(" و") + " في Railway." :
            data.problem ? data.problem + "." :
            !s.enabled ? "متوقف. لن يُدفع أي مبلغ حتى تشغّله." :
            `يعمل. يفحص الطلبات المدفوعة كل 5 دقائق. صُرف اليوم ${sar(data.spentToday)} من ${sar(s.perDay)}.`;
        $("buy-rehearsal").textContent = data.busy ? "الشراء الآلي يعمل الآن…" : data.rehearsal ? (data.rehearsal.ok ? "✓ " : "✗ لم تنجح التجربة: ") + data.rehearsal.text : "لم تُجرَّب بعد.";
        $("buy-orders").replaceChildren(...(data.orders.length ? data.orders.map(order => {
            const [label, tone] = STATUS[order.status], li = el("li"), badge = el("span", label, "connect-badge"); badge.dataset.tone = tone;
            li.append(el("strong", "طلب " + order.name), " ", badge, order.amount ? " · دفعنا " + sar(order.amount) : "", ...(order.note ? [el("p", order.note, "ap-note")] : []));
            return li;
        }) : [el("li", "لا توجد طلبات بعد. يظهر هنا كل طلب مدفوع فيه منتج من CJ.", "muted")]));
        clearTimeout(poll);
        if (data.busy) { const session = active; poll = setTimeout(() => refresh(session).catch(() => {}), 5_000); }
    }
    function fill() { for (const key of ["perOrder", "perDay"]) $("buy-limits").elements[key].value = data.settings[key]; }
    async function refresh(session) { const next = await request("purchases"); if (session === active) { data = next; render(); } }
    async function send(path, body, statusId, done = "") {
        if (busy || !data) return;
        const session = active; busy = true; render();
        let message = done;
        try { const next = await request("purchases/" + path, { body }); if (session === active) data = next; }
        catch (error) { message = error.message; }
        busy = false;
        if (session === active) { render(); if (message) $(statusId).textContent = message; }
    }

    $("buy-toggle").onclick = () => {
        const on = !data?.settings.enabled;
        if (on && !confirm(`سيُدفع ثمن كل طلب مدفوع من رصيدك في CJ دون سؤالك، حتى ${sar(data.settings.perOrder)} للطلب و${sar(data.settings.perDay)} في اليوم. هل تشغّله؟`)) return;
        send("settings", { enabled: on }, "buy-state");
    };
    $("buy-test").onclick = () => send("rehearse", {}, "buy-rehearsal");
    $("buy-limits").onsubmit = event => { event.preventDefault(); send("settings", Object.fromEntries(new FormData(event.target)), "buy-limits-status", "حُفظت الحدود."); };

    async function start() {
        const session = ++active;
        try { await refresh(session); if (session === active) fill(); } catch { if (session === active) $("buy-state").textContent = "تعذّر تحميل الشراء الآلي. حدّث الصفحة."; }
    }
    function clear() {
        active++; clearTimeout(poll); data = null; busy = false; $("buy-orders").replaceChildren(); $("buy-limits").reset();
        for (const id of ["buy-state", "buy-rehearsal", "buy-limits-status"]) $(id).textContent = "";
    }
    return { start, clear };
})();
