"use strict";

window.ownerBankUI = (() => {
    const panel = element("owner-bank");
    const accountStatus = element("bank-account-status");
    const account = element("bank-account");
    const output = element("bank-iban");
    const reveal = element("bank-iban-reveal");
    const form = element("bank-request");
    const message = element("bank-request-status");
    let iban;
    let pending;
    function display(shown = false) {
        output.textContent = iban ? (shown ? iban : "SA •••• •••• •••• " + iban.slice(-4)) : "";
        reveal.textContent = shown ? "إخفاء الآيبان" : "عرض الآيبان";
        reveal.setAttribute("aria-expanded", String(shown));
    }
    reveal.onclick = () => display(reveal.getAttribute("aria-expanded") !== "true");
    panel.ontoggle = async () => {
        const session = token;
        if (!panel.open) { display(); return; }
        if (!session) return;
        try {
            const result = await request("dashboard/bank");
            if (token !== session || !panel.open) return;
            iban = result.account?.iban;
            account.hidden = !iban;
            display();
            accountStatus.textContent = iban ? "حساب مسجّل لفحص صيغة الآيبان وطلبات المراجعة." : "القناة البنكية غير مهيّأة.";
        } catch (error) { if (token === session && panel.open) accountStatus.textContent = error.message; }
    };
    form.onsubmit = async event => {
        event.preventDefault();
        const session = token;
        if (!session || !event.submitter) return;
        const button = event.submitter;
        const body = Object.fromEntries(new FormData(form));
        body.amount = body.amount.trim().replace(/[٠-٩]/g, digit => String(digit.codePointAt(0) - 0x660)).replace(/[٫,]/g, ".");
        const key = JSON.stringify(body);
        if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
        button.disabled = true;
        try {
            const result = await request("dashboard/bank/requests", { body: { ...body, requestId: pending.id } });
            if (token !== session) return;
            message.textContent = "حُفظ طلب المراجعة رقم " + result.id + ".";
            pending = undefined;
            form.reset();
            await showDashboard();
        } catch (error) { if (token === session) message.textContent = error.message; }
        finally { button.disabled = false; }
    };
    return { clear() {
        iban = undefined;
        pending = undefined;
        account.hidden = true;
        panel.open = false;
        form.reset();
        message.replaceChildren();
        accountStatus.replaceChildren();
        display();
    } };
})();
