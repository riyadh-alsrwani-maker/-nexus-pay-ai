"use strict";

// Timed bot passes: the owner issues codes to sell and sees who is running and for how long.
// The section stays hidden while passes are off on the server.
window.botPassesUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text) => { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; };
    const PLANS = { trial: "تجربة يوم", day: "يوم", week: "أسبوع" }, STATES = { unused: "لم يُفعّل", active: "يعمل", expired: "انتهى وحده", revoked: "ألغيته" };
    const KINDS = { real: "حقيقي", demo: "تجريبي" }, LOCKS = { switch: "تفعيله من إعدادات الخادم", licence: "رقم الترخيص في إعدادات الخادم", demo: "نجاح الحساب التجريبي في شروط الاختبار" };
    const REFRESH_MS = 60_000, OFF = 404;
    let session = 0, timer, busy = false;

    function remaining(ms) {
        const minutes = Math.max(0, Math.floor(ms / 60_000)), days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
        return [days && `${days} يوم`, hours && `${hours} ساعة`, `${minutes % 60} دقيقة`].filter(Boolean).join(" و");
    }
    function line(pass, now) {
        const row = el("li", `${PLANS[pass.plan]}، رمز ينتهي بـ ${pass.hint}، ${STATES[pass.state]}`);
        const facts = [pass.state === "active" ? `باقٍ ${remaining(Date.parse(pass.expiresAt) - now)}` : null, pass.login && `حساب ${KINDS[pass.kind] ?? ""} ${pass.login}`,
            pass.state === "active" && !pass.connected ? "لم يتصل MT5 بعد" : null, pass.stuck ? "أمر لم يؤكده MT5، ويمنع الأوامر الجديدة" : null, pass.note || null].filter(Boolean);
        if (facts.length) row.append(el("small", facts.join("، ")));
        const button = (text, label, question, action) => {
            const node = el("button", text);
            node.type = "button";
            node.setAttribute("aria-label", `${label} ${pass.hint}`);
            node.onclick = () => { if (confirm(question)) act(() => request(`bot-passes/${pass.id}/${action}`, { body: {} })); };
            row.append(node);
        };
        if (pass.stuck) button("أغلق الأمر المعلّق", "أغلق الأمر المعلّق للرمز الذي ينتهي بـ", "اسأل المشترك أولًا: هل فُتحت هذه الصفقة في MT5؟ سنسجّل الأمر كأنه لم يُنفّذ، ثم تصله أوامر جديدة. هل تغلقه؟", "settle");
        if (pass.state === "unused" || pass.state === "active") button("ألغِ", "ألغِ الرمز الذي ينتهي بـ", "سيتوقف هذا الرمز فورًا ولا يمكن إعادته. هل تلغيه؟", "revoke");
        return row;
    }
    function render(view) {
        const { counts } = view, now = Date.parse(view.now);
        $("bp").hidden = false;
        $("bp-summary").textContent = `يعمل الآن ${counts.active} من ${view.capacity}، ولم يُفعّل ${counts.unused}. ` +
            (view.source ? "البوت الرئيسي متصل." : "البوت الرئيسي لا يستطيع اتخاذ قرار الآن، فلا يستطيع أحد بدء مدته الآن.") +
            (view.real.open ? " الحساب الحقيقي مفتوح للعملاء." : " الحساب الحقيقي مقفل للعملاء. ينقصه: " + view.real.locks.map(name => LOCKS[name]).join("، ") + ".");
        $("bp-list").replaceChildren(...view.passes.map(pass => line(pass, now)));
    }
    function fail(error) {
        $("bp-error").textContent = error ? error.message : "";
        $("bp-error").hidden = !error;
    }
    async function read(current) {
        const view = await request("bot-passes");
        if (current === session) render(view);
    }
    async function refresh() {
        const current = session;
        clearTimeout(timer);
        let off = false;
        if (!busy && !document.hidden && !$("trading-bot").hidden) {
            try { await read(current); }
            catch (error) { off = error.status === OFF; if (current === session && !off) fail(error); }
        }
        if (current === session && !off) timer = setTimeout(refresh, REFRESH_MS);
    }
    async function act(change) {
        if (busy) return;
        const current = session;
        busy = true;
        let problem = null;
        try { await change(current); await read(current); } catch (error) { problem = error; }
        busy = false;
        if (current === session) fail(problem);
    }
    $("bp-issue").onsubmit = event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        act(async current => {
            const { codes } = await request("bot-passes", { body: { plan: fields.get("plan"), count: Number(fields.get("count")), note: fields.get("note") } });
            if (current !== session) return;
            $("bp-codes").value = codes.join("\n");
            $("bp-new").hidden = false;
        });
    };
    $("bp-copy").onclick = async () => {
        try { await navigator.clipboard.writeText($("bp-codes").value); $("bp-copy").textContent = "نُسخت"; }
        catch { $("bp-codes").select(); }
        setTimeout(() => { $("bp-copy").textContent = "انسخ الرموز"; }, 2000);
    };
    new MutationObserver(() => { if (!$("trading-bot").hidden && session) refresh(); }).observe($("trading-bot"), { attributes: true, attributeFilter: ["hidden"] });
    return {
        start() { session++; refresh(); },
        clear() { session++; clearTimeout(timer); busy = false; fail(null); $("bp").hidden = true; $("bp-new").hidden = true; $("bp-codes").value = ""; $("bp-list").replaceChildren(); $("bp-summary").textContent = ""; }
    };
})();
