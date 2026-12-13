"use strict";

const customerId = id => document.getElementById(id);
const formFor = route => document.querySelector(`form[data-api="${route}"]`);
const strings = [...document.querySelectorAll("[data-en]")].map(element => ({ element, ar: element.textContent, en: element.dataset.en }));
let language = "ar";
let token;
let availability;
let selectedTicket;
const tr = (ar, en) => language === "ar" ? ar : en;
const notice = (ar, en) => { customerId("notice").textContent = tr(ar, en); };

function setLanguage(value) {
    language = value;
    document.documentElement.lang = language;
    document.documentElement.dir = tr("rtl", "ltr");
    customerId("language").textContent = tr("English", "العربية");
    for (const entry of strings) entry.element.textContent = entry[language];
    challengeUI.render();
    window.universityNetworkUI?.refreshIfOpen();
}

function clearAccount() {
    token = undefined;
    window.enterpriseUI?.clear();
    window.universityNetworkUI?.clear();
    challengeUI.clear();
    selectedTicket = undefined;
    customerId("account").hidden = true;
    customerId("access").hidden = false;
    for (const id of ["customer-email", "mfa-state", "mfa-key", "portfolio-status", "tickets", "ticket-detail"]) customerId(id).replaceChildren();
    for (const form of customerId("account").querySelectorAll("form")) form.reset();
    formFor("mfa/confirm").hidden = true;
    formFor("ticket-reply").hidden = true;
}

async function call(route, method = "GET", body) {
    const activeToken = token;
    const headers = { Accept: "application/json" };
    if (activeToken) headers.Authorization = `Bearer ${activeToken}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`/api/customer/${route}`, { method, headers, cache: "no-store",
        body: body === undefined ? undefined : JSON.stringify(body) });
    if (!response.ok) {
        if (response.status === 401 && activeToken && activeToken === token && method === "GET") clearAccount();
        const error = await response.json().catch(() => ({}));
        throw Error(error.message === "mail_unavailable" ? tr("إرسال البريد غير مهيّأ.", "Email delivery is not configured.") :
            error.message === "enterprise_unavailable" ? tr("مساحة المؤسسات غير مهيّأة على هذا الخادم.", "The company workspace is not configured on this server.") :
            error.message === "customer_unavailable" ? tr("خدمة العملاء غير مفعّلة على هذا الخادم.", "Customer accounts are not enabled on this server.") :
                tr("تعذّر إتمام الطلب. راجع البيانات أو حاول لاحقًا.", "The request could not be completed. Check your details or try later."));
    }
    return response.status === 204 ? null : response.json();
}

async function refresh() {
    const session = token;
    const [profile, portfolio, tickets] = await Promise.all([call("profile"), call("portfolio"), call("tickets")]);
    if (!session || token !== session) return;
    customerId("customer-email").textContent = profile.email;
    formFor("profile").elements.namedItem("name").value = profile.name;
    formFor("profile").elements.namedItem("language").value = profile.language;
    formFor("profile").elements.namedItem("marketingConsent").checked = profile.marketingConsent;
    customerId("mfa-state").textContent = profile.mfa ? tr("مفعّلة", "Enabled") : tr("اختيارية وغير مفعّلة", "Optional and disabled");
    formFor("mfa/setup").hidden = profile.mfa || availability?.mfa === false;
    customerId("portfolio-status").textContent = portfolio.portfolio
        ? tr("تم إنشاء السجل. الإيداع والسحب غير متاحين.", "Record created. Funding and withdrawals are unavailable.")
        : tr("لم يُنشأ سجل بعد.", "No portfolio record yet.");
    formFor("portfolio").hidden = Boolean(portfolio.portfolio);
    const items = tickets.map(ticket => {
        const row = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = ticket.subject;
        button.addEventListener("click", async () => {
            try { await openTicket(ticket.id, session); }
            catch (error) { customerId("notice").textContent = error.message; }
        });
        row.append(button);
        return row;
    });
    customerId("tickets").replaceChildren(...items);
    customerId("access").hidden = true;
    customerId("account").hidden = false;
    void challengeUI.load(session);
}

async function openTicket(id, session) {
    selectedTicket = id;
    formFor("ticket-reply").hidden = true;
    const details = await call(`tickets/${id}`);
    if (token !== session || selectedTicket !== id) return;
    customerId("ticket-detail").textContent = details.messages.map(item => item.message).join("\n\n");
    formFor("ticket-reply").hidden = details.status !== "open";
}

customerId("language").addEventListener("click", () => {
    setLanguage(tr("en", "ar"));
    if (token) void refresh().catch(error => { customerId("notice").textContent = error.message; });
    if (availability?.accounts === false) notice("خدمة العملاء غير مفعّلة على هذا الخادم.", "Customer accounts are not enabled on this server.");
});
customerId("logout").addEventListener("click", async () => {
    try { await call("logout", "POST", {}); clearAccount(); notice("تم تسجيل الخروج.", "Signed out."); }
    catch (error) { customerId("notice").textContent = error.message; }
});
for (const form of document.querySelectorAll("form[data-api]")) {
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const route = form.dataset.api;
        const session = token;
        const button = event.submitter ?? form.querySelector("button");
        button.disabled = true;
        try {
            const fields = Object.fromEntries(new FormData(form));
            if (route === "register") {
                fields.language = language;
                const url = new URLSearchParams(location.search);
                if (url.get("challenge") === "1") {
                    fields.campaign = true;
                    fields.referral = url.get("ref");
                }
            }
            if (route === "profile") fields.marketingConsent = form.elements.namedItem("marketingConsent").checked;
            const ticketId = selectedTicket;
            if (route === "ticket-reply" && !ticketId) return;
            const result = await call(route === "ticket-reply" ? `tickets/${ticketId}/messages` : route,
                form.dataset.method ?? "POST", fields);
            if (token !== session) return;
            if (route === "login") token = result.token;
            if (route === "profile") setLanguage(result.language);
            if (route === "mfa/setup") {
                customerId("mfa-key").textContent = result.secret;
                formFor("mfa/confirm").hidden = false;
            } else if (route === "mfa/confirm") {
                clearAccount();
                return notice("تم التفعيل. سجّل الدخول برمز جديد من التطبيق.", "Enabled. Sign in with a fresh authenticator code.");
            }
            form.reset();
            if (route === "ticket-reply" && selectedTicket === ticketId) await openTicket(ticketId, session);
            if (token) await refresh();
            if (route === "register" || route === "recover") notice("إذا كان الطلب مؤهلًا فسيصل الرمز إلى بريدك.", "If eligible, your code will be sent by email.");
            else notice("تم.", "Done.");
        } catch (error) { customerId("notice").textContent = error.message; }
        finally { button.disabled = false; }
    });
}

void call("availability").then(result => {
    availability = result;
    if (!result.accounts) {
        customerId("access").hidden = true;
        notice("خدمة العملاء غير مفعّلة على هذا الخادم.", "Customer accounts are not enabled on this server.");
    }
}).catch(error => { customerId("notice").textContent = error.message; });
