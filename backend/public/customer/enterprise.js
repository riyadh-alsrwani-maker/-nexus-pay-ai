"use strict";

// Company registration and verification status (the company account powers the university network).
window.enterpriseUI = (() => {
    const panel = customerId("enterprise-panel");
    const message = customerId("enterprise-message");
    const registration = customerId("enterprise-register");
    const labels = { pending: ["بانتظار التوثيق", "Verification pending"], verified: ["موثقة", "Verified"],
        rejected: ["رُفض التوثيق", "Verification rejected"] };
    const label = key => tr(...labels[key]);
    async function update(form) {
        const session = token;
        if (!session) return;
        try {
            if (form) await call("enterprise/register", "POST", Object.fromEntries(new FormData(form)));
            const state = await call("enterprise");
            if (session !== token) return;
            message.textContent = state.company ? state.company.name + " · " + label(state.company.status) :
                tr("سجّل مؤسسة لطلب التوثيق.", "Register a company to request verification.");
            registration.hidden = Boolean(state.company);
            if (form) form.reset();
        } catch (error) { if (session === token) message.textContent = error.message; }
    }
    customerId("enterprise-refresh").onclick = () => update();
    panel.ontoggle = () => { if (panel.open) void update(); };
    registration.onsubmit = event => { event.preventDefault(); void update(registration); };
    return { clear() {
        panel.open = false;
        registration.hidden = true;
        message.replaceChildren();
    } };
})();
