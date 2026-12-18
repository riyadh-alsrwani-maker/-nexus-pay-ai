"use strict";

window.ownerBankUI = (() => {
    const panel = element("owner-bank");
    const accountStatus = element("bank-account-status");
    const account = element("bank-account");
    const output = element("bank-iban");
    const reveal = element("bank-iban-reveal");
    const form = element("bank-request");
    const message = element("bank-request-status");
    const actions = [...element("bank-actions").querySelectorAll("button")];
    const title = element("bank-request-title");
    const submit = element("bank-submit");
    const actionField = form.elements.namedItem("action");
    const amount = form.elements.namedItem("amount");
    let iban;
    let submitting = false;
    let accountCheck = 0;
    let pending;
    function display(shown = false) {
        output.textContent = iban ? (shown ? iban : "SA •••• •••• •••• " + iban.slice(-4)) : "";
        reveal.textContent = shown ? "إخفاء الآيبان" : "عرض الآيبان";
        reveal.setAttribute("aria-expanded", String(shown));
    }
    function select(button) {
        const action = button?.dataset.bankAction ?? "";
        if (actionField.value !== action) amount.value = "";
        actionField.value = action;
        form.hidden = !button;
        title.textContent = button ? "طلب " + button.textContent : "";
        for (const choice of actions) choice.setAttribute("aria-pressed", String(choice === button));
    }
    for (const button of actions) {
        button.onclick = () => {
            select(button);
            message.replaceChildren();
            amount.focus();
        };
    }
    reveal.onclick = () => display(reveal.getAttribute("aria-expanded") !== "true");
    panel.ontoggle = async () => {
        const check = ++accountCheck;
        const session = token;
        if (!panel.open) { display(); return; }
        submit.disabled = true;
        iban = undefined;
        account.hidden = true;
        if (!session) return;
        accountStatus.textContent = "جارٍ التحقق من إعداد القناة البنكية…";
        try {
            const result = await request("dashboard/bank");
            if (token !== session || !panel.open || check !== accountCheck) return;
            iban = result.account?.iban;
            account.hidden = !iban;
            submit.disabled = submitting || !iban;
            display();
            accountStatus.textContent = iban ? "حساب مسجّل لفحص صيغة الآيبان وطلبات المراجعة." : "القناة البنكية غير مهيّأة. يلزم تهيئتها قبل حفظ الطلب.";
        } catch (error) { if (token === session && panel.open && check === accountCheck) accountStatus.textContent = error.message; }
    };
    form.onsubmit = async event => {
        event.preventDefault();
        const session = token;
        if (!session || !iban || !actionField.value || submitting) return;

        const body = Object.fromEntries(new FormData(form));
        body.amount = body.amount.trim().replace(/[٠-٩]/g, digit => String(digit.codePointAt(0) - 0x660)).replace(/[٫,]/g, ".");
        const normalizedAmount = /^\d+(?:\.\d{1,2})?$/.test(body.amount)
            ? body.amount.replace(/^0+(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")
            : body.amount;
        const key = JSON.stringify([body.action, normalizedAmount]);
        if (pending?.key !== key) pending = { key, id: crypto.randomUUID() };
        submitting = true;
        message.textContent = "جارٍ حفظ الطلب…";
        submit.disabled = true;
        for (const choice of actions) choice.disabled = true;
        try {
            const result = await request("dashboard/bank/requests", { body: { ...body, requestId: pending.id } });
            if (token !== session) return;
            message.textContent = "حُفظ طلب المراجعة رقم " + result.id + ".";
            pending = undefined;
            amount.value = "";
            await showDashboard().catch(() => { if (token === session) message.append(" تعذّر تحديث اللوحة."); });
        } catch (error) { if (token === session) message.textContent = error.message; }
        finally {
            submitting = false;
            submit.disabled = !iban;
            for (const choice of actions) choice.disabled = false;
        }
    };
    return { clear() {
        accountCheck++;
        iban = undefined;
        pending = undefined;
        account.hidden = true;
        panel.open = false;
        select();
        submit.disabled = true;
        message.replaceChildren();
        accountStatus.replaceChildren();
        display();
    } };
})();
