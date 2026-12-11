"use strict";

window.enterpriseUI = (() => {
    const panel = customerId("enterprise-panel");
    const message = customerId("enterprise-message");
    const items = customerId("enterprise-requests");
    const registration = customerId("enterprise-register");
    const requestForm = customerId("enterprise-request");
    const labels = { pending: ["بانتظار التوثيق", "Verification pending"], verified: ["موثقة", "Verified"],
        rejected: ["رُفض التوثيق", "Verification rejected"], approval_required: ["تحتاج موافقة بشرية", "Human approval required"],
        quality_review: ["جاهزة لمراجعة الخطة", "Plan ready for review"] };
    const label = key => tr(...labels[key]);
    async function update(operation, form) {
        const session = token;
        if (!session) return;
        try {
            if (operation) await call("enterprise/" + operation, "POST", Object.fromEntries(new FormData(form)));
            const state = await call("enterprise");
            if (session !== token) return;
            message.textContent = state.company ? state.company.name + " · " + label(state.company.status) :
                tr("سجّل مؤسسة لطلب التوثيق.", "Register a company to request verification.");
            registration.hidden = Boolean(state.company);
            requestForm.hidden = state.company?.status !== "verified";
            items.replaceChildren(...state.requests.map(request => {
                const entry = document.createElement("li");
                entry.textContent = [request.description, label(request.status), request.plan.suggestedAgent].filter(Boolean).join(" · ");
                return entry;
            }));
            if (form) form.reset();
        } catch (error) { if (session === token) message.textContent = error.message; }
    }
    customerId("enterprise-refresh").onclick = () => update();
    panel.ontoggle = () => { if (panel.open) void update(); };
    for (const [form, operation] of [[registration, "register"], [requestForm, "requests"]]) {
        form.onsubmit = event => { event.preventDefault(); void update(operation, form); };
    }
    return { clear() {
        panel.open = false;
        registration.hidden = true;
        requestForm.hidden = true;
        message.replaceChildren();
        items.replaceChildren();
    } };
})();
