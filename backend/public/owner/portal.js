"use strict";

const element = id => document.getElementById(id);
let token;
let expiration;
let otpChallenge;
let conversionRetry;

// The full session survives a reload of this tab only, until it expires or the owner signs out.
const SESSION_KEY = "miracle-owner-session";
const storedSession = {
    read() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY));
            return /^[a-f0-9]{64}$/i.test(saved?.token) && Date.parse(saved.expiresAt) > Date.now() ? saved : null;
        } catch { return null; }
    },
    write({ token: value, expiresAt }) { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token: value, expiresAt })); } catch { /* private mode: sign in again after a reload */ } },
    clear() { try { sessionStorage.removeItem(SESSION_KEY); } catch { /* nothing stored */ } }
};

async function request(path, { body, accept = "application/json", signal } = {}) {
    const headers = { Accept: accept };
    const requestToken = token;
    if (requestToken) headers.Authorization = "Bearer " + requestToken;
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch("/api/owner/" + path, {
        headers, cache: "no-store", signal, method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined
    });
    if (!response.ok) {
        if (response.status === 401 && requestToken === token && element("private").hidden === false) clearSession();
        const data = await response.json().catch(() => null);
        const error = new Error(data?.message || (response.status === 429 ? "طلبات كثيرة خلال وقت قصير. انتظر دقائق ثم حاول." : "تعذّر إتمام الطلب. حاول مجددًا."));
        error.status = response.status;
        error.requiresExistingAuthenticator = data?.requiresExistingAuthenticator === true;
        throw error;
    }
    return accept === "text/html" ? response.text() : response.json();
}

function clearSession() {
    token = undefined;
    storedSession.clear();
    window.systemCheckUI?.clear();
    quantDashboard.clear();
    clearEnterpriseVerification();
    window.ownerBankUI?.clear();
    window.liveViewUI?.clear();
    window.storeStudioUI?.clear();
    window.autopilotUI?.clear();
    window.purchasesUI?.clear();
    window.professorUI?.clear(); window.adTeamUI?.clear(); window.linksUI?.clear(); window.demandUI?.clear(); window.studyUI?.clear(); window.ceoUI?.clear(); window.arenaUI?.clear(); window.commandRoomUI?.clear(); window.tradingBotUI?.clear(); window.botPassesUI?.clear(); window.commandLabUI?.clear();
    window.liveAgentsUI?.clear();
    clearTimeout(expiration);
    element("dashboard").removeAttribute("srcdoc");
    element("owner-summary").replaceChildren();
    for (const id of ["balance-cards", "profit-cards", "investment-cards", "conversion-source", "conversion-target", "conversion-status"]) element(id).replaceChildren();
    element("profit-conversion").reset();
    conversionRetry = undefined;
    element("opportunities").textContent = "";
    element("revenue-panel").hidden = true;
    element("opportunity-hunter-status").replaceChildren();
    element("opportunity-hunter").reset();
    element("opportunity-hunter").elements.namedItem("id").replaceChildren(new Option("دون فرصة محددة", ""));
    element("opportunity-stage").reset();
    element("opportunity-stage").elements.namedItem("id").replaceChildren();
    clearMfaSetup();
    otpChallenge = undefined;
    element("otp-message").textContent = "";
    element("email-verification").reset();
    element("email-verification").hidden = true;
    element("mfa").reset();
    element("mfa").hidden = true;
    element("private").hidden = true;
    element("access").hidden = false;
}

function clearMfaSetup() {
    element("secret").textContent = "";
    element("mfa-qr").removeAttribute("src");
    element("mfa-qr").hidden = true;
}

async function showDashboard() {
    const currentToken = token;
    const [dashboard, data] = await Promise.all([
        request("dashboard", { accept: "text/html" }), request("dashboard")
    ]);
    if (!currentToken || token !== currentToken) return;
    quantDashboard.owner(data);
    element("dashboard").srcdoc = dashboard;
    const owner = summaryCard("حساب المالك", [
        ["اسم المستخدم", data.owner.username ?? data.owner.email],
        ["حالة الحساب", data.owner.accountStatus === "active" ? "نشط" : data.owner.accountStatus]
    ]);
    const profits = data.finances.byAsset.map(({ asset, verifiedRevenue, operatingExpenses, netProfit }) =>
        summaryCard("الأرباح · " + asset, [
            ["الإيراد المثبت", verifiedRevenue.amount], ["مصروفات التشغيل", operatingExpenses.amount],
            ["الفرق المسجّل", netProfit.amount]
        ]));
    if (!profits.length) profits.push(summaryCard("الأرباح", [["حالة السجل", "لا توجد قيود مالية مثبتة"]]));
    const investments = (data.investments ?? []).map(position => summaryCard(position.name, [
        ["الأصل", position.asset], ["حالة الاستثمار", position.status],
        ["رأس المال المسجّل", position.recordedPrincipal.amount],
        ["التقييم المسجّل", position.recordedValuation?.amount],
        ["مرجع القيد المالي", position.reconciliation?.reference ?? "غير مرتبط بقيد مالي مثبت"]
    ]));
    if (!investments.length) investments.push(summaryCard("مركز الاستثمار", [["حالة السجل", "لا توجد استثمارات مسجّلة"]]));
    const walletCards = data.wallets.map(wallet => summaryCard(wallet.asset ?? "محفظة", [
        ["الشبكة", wallet.network], ["الرصيد المرصود", wallet.balance.amount ?? "غير متاح"],
        ["وقت الرصد", wallet.balance.observedAt]
    ]));
    const bookBalances = data.finances.byAsset.map(({ asset, bookAssetBalance }) =>
        summaryCard(asset, [["صافي حركة الأصول في القيود المرحلة", bookAssetBalance.amount]]));
    if (!walletCards.length && !bookBalances.length) walletCards.push(summaryCard("الأرصدة", [["حالة البيانات", "لا تتوفر أرصدة مرصودة"]]));
    element("owner-summary").replaceChildren(owner);
    element("balance-cards").replaceChildren(...walletCards, ...bookBalances);
    element("profit-cards").replaceChildren(...profits);
    element("investment-cards").replaceChildren(...investments);
    const sources = data.finances.byAsset.filter(row => BigInt(row.netProfit.amountAtoms) > 0n);
    const destinations = new Map();
    for (const wallet of data.wallets.filter(wallet => wallet.registrationStatus === "registered")) {
        const key = JSON.stringify([wallet.asset, wallet.network]);
        destinations.set(key, destinations.has(key) ? null : `${wallet.asset} · ${wallet.network}`);
    }
    const options = [...destinations].filter(([, label]) => label).map(([value, label]) => ({ value, label }));
    fillSelect("conversion-source", sources.map(row => ({ value: row.asset, label: row.asset })));
    fillSelect("conversion-target", options);
    element("profit-conversion").hidden = !sources.length || !options.length;
    element("access").hidden = true;
    element("mfa").hidden = true;
    element("private").hidden = false;
    void request("revenue").then(report => {
        if (token === currentToken) quantDashboard.market(report);
    }).catch(() => {});
}

function summaryCard(title, fields) {
    const card = document.createElement("article");
    card.className = "summary-card";
    const heading = document.createElement("h3");
    heading.textContent = title;
    const list = document.createElement("dl");
    for (const [label, value] of fields) {
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        const text = document.createElement("bdi");
        term.textContent = label;
        text.textContent = value ?? "غير مسجّل";
        description.append(text);
        list.append(term, description);
    }
    card.append(heading, list);
    return card;
}

function saveSession(session) {
    token = session.token;
    if (!session.requiresMfaSetup) storedSession.write(session);
    clearTimeout(expiration);
    expiration = setTimeout(() => {
        clearSession();
        element("message").textContent = "انتهت الجلسة. سجّل الدخول مجددًا.";
    }, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    setTimeout(() => { window.liveViewUI?.start(); window.liveAgentsUI?.start(); window.storeStudioUI?.start(); window.autopilotUI?.start(); window.purchasesUI?.start(); window.professorUI?.start(); window.demandUI?.start(); window.studyUI?.start(); window.ceoUI?.start(); window.adTeamUI?.start(); window.linksUI?.start(); window.arenaUI?.start(); window.commandRoomUI?.start(); window.tradingBotUI?.start(); window.botPassesUI?.start(); window.commandLabUI?.start(); window.ownerTabs?.show(); }, 0);
}

function action(id, eventName, handler, messageId = "message", pendingMessage = "") {
    element(id).addEventListener(eventName, async event => {
        event.preventDefault();
        const button = event.submitter || event.currentTarget.querySelector("button") || event.currentTarget;
        button.disabled = true;
        const status = element(messageId);
        status.textContent = pendingMessage;
        try {
            await handler(event.currentTarget, event.submitter);
        } catch (error) {
            status.textContent = error.message;
        } finally {
            if (pendingMessage && status.textContent === pendingMessage) status.textContent = "";
            button.disabled = false;
        }
    });
}

function normalizeOwnerCode(input) {
    const code = String(input ?? "").replace(/\s/gu, "").replace(/[٠-٩۰-۹]/g, digit =>
        String(digit.charCodeAt(0) - (digit <= "٩" ? 0x660 : 0x6f0)));
    if (!/^[0-9]{6}$/.test(code)) throw new Error("أدخل رمز التحقق المكوّن من ستة أرقام فقط.");
    return code;
}
action("login", "submit", async form => {
    const input = Object.fromEntries(new FormData(form));
    input.method = element("existing-authenticator").hidden ? "email" : "totp";
    if (!input.password) throw new Error("أدخل كلمة مرور حساب المالك.");
    if (input.method === "totp") input.code = normalizeOwnerCode(input.code);
    let session;
    try {
        session = await request("login", { body: input });
    } catch (error) {
        if (error.requiresExistingAuthenticator) {
            const section = element("existing-authenticator");
            const label = document.createElement("label");
            label.textContent = "رمز تطبيق المصادقة المسجّل سابقًا ";
            const code = document.createElement("input");
            code.name = "code";
            code.inputMode = "numeric";
            code.autocomplete = "one-time-code";
            code.maxLength = 32;
            code.dir = "ltr";
            code.required = true;
            label.append(code);
            section.replaceChildren(label);
            section.hidden = false;
            code.focus();
        }
        throw error;
    }
    form.reset();
    element("existing-authenticator").replaceChildren();
    element("existing-authenticator").hidden = true;
    if (session.requiresEmailCode) {
        showOtpVerification(session);
        return;
    }
    saveSession(session);
    if (session.requiresMfaSetup) {
        const currentToken = token;
        const setup = await request("mfa/setup", { body: {} });
        if (!currentToken || token !== currentToken) return;
        element("secret").textContent = setup.secret;
        const qr = element("mfa-qr");
        qr.src = setup.qrDataUrl;
        qr.hidden = false;
        element("access").hidden = true;
        element("mfa").hidden = false;
    } else {
        await showDashboard();
    }
}, "login-message", "جارٍ التحقق من بيانات الدخول…");

function showOtpVerification(session) {
    otpChallenge = { challenge: session.challenge };
    element("otp-message").textContent = "";
    element("access").hidden = true;
    const form = element("email-verification");
    form.hidden = false;
    form.elements.namedItem("code").focus();
}

element("email-cancel").addEventListener("click", clearSession);
action("email-verification", "submit", async form => {
    const pending = otpChallenge;
    if (!pending) return;
    const code = normalizeOwnerCode(new FormData(form).get("code"));
    let session;
    try {
        session = await request("login/email/verify", {
            body: { challenge: pending.challenge, code }
        });
    } catch (error) {
        if (otpChallenge === pending) throw error;
        return;
    }
    if (otpChallenge !== pending) return;
    otpChallenge = undefined;
    form.reset();
    saveSession(session);
    element("otp-message").textContent = "جارٍ تحميل لوحة المالك…";
    try {
        await showDashboard();
        if (token === session.token) form.hidden = true;
    } catch {
        if (token === session.token) {
            clearSession();
            element("login-message").textContent = "تم التحقق من الرمز، لكن تعذّر تحميل لوحة المالك. سجّل الدخول مجددًا.";
        }
    }
}, "otp-message");

action("mfa", "submit", async form => {
    const currentToken = token;
    const code = normalizeOwnerCode(new FormData(form).get("code"));
    const session = await request("mfa/verify", { body: { code } });
    if (!currentToken || token !== currentToken) return;
    saveSession(session);
    form.reset();
    clearMfaSetup();
    await showDashboard();
});
action("refresh", "click", showDashboard);
action("profit-conversion", "submit", async form => {
    const currentToken = token;
    const { sourceAsset, amount, destination } = Object.fromEntries(new FormData(form));
    const [targetAsset, targetNetwork] = JSON.parse(destination);
    const fields = { sourceAsset, amount: amount.trim(), targetAsset, targetNetwork };
    const identity = JSON.stringify(fields);
    if (conversionRetry?.identity !== identity) conversionRetry = { identity, id: crypto.randomUUID() };
    const result = await request("dashboard/profit-conversion", { body: { ...fields, requestId: conversionRetry.id } });
    if (!currentToken || token !== currentToken) return;
    conversionRetry = undefined;
    form.elements.namedItem("amount").value = "";
    element("conversion-status").textContent = `حُفظ طلب المراجعة رقم ${result.id}.`;
}, "conversion-status", "جارٍ حفظ الطلب…");


async function showRevenue() {
    const currentToken = token;
    const report = await request("revenue");
    if (!currentToken || token !== currentToken) return;
    quantDashboard.market(report);
    element("revenue-panel").hidden = false;
    const form = element("opportunity-stage");
    const entries = new Map(report.tracked.map(entry => [entry.id, entry.opportunity]));
    for (const opportunity of report.opportunities) entries.set(opportunity.id, opportunity);
    const stages = new Map(report.tracked.map(entry => [entry.id, entry.stage]));
    const stageLabels = { researching: "قيد البحث", validated: "تحقّق المالك منها", archived: "مؤرشفة" };
    const opportunities = [...entries].map(([id, opportunity]) => summaryCard(opportunity.offer, [
        ["السوق", opportunity.market], ["المشكلة", opportunity.problem],
        ["مرحلة المتابعة", stageLabels[stages.get(id)] ?? "مقترحة"],
        ["التمويل المقدّم", opportunity.requiresUpfrontSpend ? "مطلوب تقدير المبلغ وموافقة المالك" : "لا يُتوقع تمويل مقدّم"],
        ["المبلغ المستثمر فعليًا", "غير مسجّل لهذه الفرصة"],
        ["ربح الفرصة المثبت", "غير منسوب لهذه الفرصة في السجل المالي"]
    ]));
    if (!opportunities.length) opportunities.push(summaryCard("الفرص", [["حالة البحث", "لا توجد فرص متاحة حاليًا"]]));
    element("opportunities").replaceChildren(...opportunities);
    const options = [...entries].map(([id, opportunity]) => new Option(opportunity.market + " — " + opportunity.offer, id));
    form.elements.namedItem("id").replaceChildren(...options);
    const hunter = element("opportunity-hunter").elements.namedItem("id");
    const selected = hunter.value;
    hunter.replaceChildren(new Option("دون فرصة محددة", ""), ...options.map(option => option.cloneNode(true)));
    if (options.some(option => option.value === selected)) hunter.value = selected;
    form.hidden = report.tracking !== "available" || options.length === 0;
}

action("revenue", "click", showRevenue);
action("opportunity-hunter", "submit", async form => {
    const currentToken = token;
    const { mode, id } = Object.fromEntries(new FormData(form));
    if (mode !== "discover" && !id) throw new Error("اختر فرصة لهذا النوع من البحث.");
    const { task } = await request("revenue/hunter", { body: { mode, ...(id && { id }) } });
    if (currentToken === token) {
        element("opportunity-hunter-status").textContent = "أُضيفت مهمة البحث إلى سجل مهام الوكلاء. رقم المهمة " + task.id;
    }
}, "opportunity-hunter-status", "جارٍ التحقق من النموذج وإرسال المهمة…");
action("opportunity-stage", "submit", async form => {
    const { id, stage } = Object.fromEntries(new FormData(form));
    await request("revenue/opportunities/" + encodeURIComponent(id) + "/stage", { body: { stage } });
    await showRevenue();
});
action("logout", "click", async () => {
    const currentToken = token;
    try {
        await request("logout", { body: {} });
    } finally {
        if (token === currentToken) clearSession();
    }
});

function fillSelect(id, options) {
    const select = element(id);
    const previous = select.value;
    select.replaceChildren(...options.map(option => {
        const item = document.createElement("option");
        item.value = option.value;
        item.textContent = option.label;
        return item;
    }));
    if (options.some(option => option.value === previous)) select.value = previous;
}

function appendListItem(list, text) {
    const item = document.createElement("li");
    item.textContent = text;
    list.append(item);
    return item;
}

async function loadOtpConfiguration() {
    try {
        const data = await request("phone-countries", { signal: AbortSignal.timeout?.(5000) });
        const availability = element("otp-availability");
        availability.hidden = data.emailAvailable === true;
        availability.textContent = "إرسال رمز البريد الإلكتروني غير مفعّل على هذا الخادم.";
    } catch {
        // The login endpoint reports delivery errors when status cannot be loaded.
    }
}

void loadOtpConfiguration();

async function restoreSession() {
    const saved = storedSession.read();
    if (!saved) return storedSession.clear();
    const message = element("login-message");
    message.textContent = "جارٍ فتح جلستك…";
    saveSession(saved);
    try {
        await showDashboard();
        message.textContent = "";
    } catch (error) {
        if (token !== saved.token) return;
        const ended = [401, 403].includes(error.status);
        clearSession();
        if (!ended) storedSession.write(saved); // a passing fault is not a sign-out: the next reload tries again
        message.textContent = ended ? "انتهت الجلسة. سجّل الدخول مجددًا." : "تعذّر الاتصال الآن. حدّث الصفحة بعد قليل.";
    }
}
window.addEventListener("DOMContentLoaded", restoreSession, { once: true });

function clearEnterpriseVerification() {
    element("enterprise-verification").open = false;
    element("enterprise-review-status").replaceChildren();
    element("enterprise-review-list").replaceChildren();
}

async function loadEnterpriseVerification() {
    const session = token;
    if (!session) return;
    const message = element("enterprise-review-status");
    try {
        const pending = await request("enterprise/verification");
        if (session !== token) return;
        message.textContent = pending.length ? "" : "لا توجد طلبات معلقة.";
        element("enterprise-review-list").replaceChildren(...pending.map(company => {
            const item = document.createElement("li");
            const form = document.createElement("form");
            const reference = document.createElement("input");
            reference.required = true;
            reference.maxLength = 120;
            reference.setAttribute("aria-label", "مرجع التحقق الخارجي");
            reference.placeholder = "مرجع التحقق الخارجي";
            form.append(reference);
            for (const [decision, label] of [["verified", "توثيق"], ["rejected", "رفض"]]) {
                const button = document.createElement("button");
                button.value = decision;
                button.textContent = label;
                form.append(button);
            }
            form.onsubmit = async event => {
                event.preventDefault();
                if (session !== token || !event.submitter) return;
                try {
                    await request("enterprise/verification/" + company.id, { body: { decision: event.submitter.value, reference: reference.value } });
                    if (session === token) await loadEnterpriseVerification();
                } catch (error) { if (session === token) message.textContent = error.message; }
            };
            item.append([company.name, company.industry, company.region].join(" · "), form);
            return item;
        }));
    } catch (error) { if (session === token) message.textContent = error.message; }
}
element("enterprise-review-refresh").onclick = loadEnterpriseVerification;
