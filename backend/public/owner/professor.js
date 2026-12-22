"use strict";

// Owner tab for the trading academy: access codes, their status, and a trial question to the professor.
window.professorUI = (() => {
    const $ = id => document.getElementById(id);
    const STATE = { unused: "لم يُستخدم", active: "فعّال", expired: "انتهى", revoked: "ملغى" }, PLAN = { trial: "الأسبوع الأول", weekly: "أسبوعي" };
    const el = (tag, text) => { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; };
    let session = 0;
    async function refresh() {
        const current = session, data = await request("academy");
        if (current !== session) return;
        $("pr-state").textContent = (data.ready ? "البروفيسور جاهز للإجابة عن الأسئلة. " : "الدروس والغرفة تعمل. أسئلة البروفيسور تنتظر ربط نموذج ذكاء اصطناعي في Railway. ") +
            (data.storeUrl ? "" : "أضف رابط منتج الاشتراك في NEXUS_ACADEMY_STORE_URL ليظهر زر الشراء. ") + (data.market ? "" : "لعرض شموع حقيقية سابقة اضبط NEXUS_MARKET_DATA_ENABLED=true.");
        if (data.room) $("pr-state").textContent += ` الغرفة الحية تعمل: ${data.room.cycle} دورة، والحساب الوهمي ${Math.round(data.room.equity).toLocaleString("en-US")}.`;
        $("pr-cards").replaceChildren(...Object.entries(STATE).map(([id, name]) => summaryCard(name, [["عدد الرموز", String(data.counts[id])]])));
        const TRANSFER = { pending: "بانتظار تأكيدك", approved: "معتمد، لم يستلم العميل الرمز بعد", claimed: "استلم العميل الرمز", rejected: "مرفوض" };
        $("pr-transfers").replaceChildren(...(data.transfers.length ? data.transfers.map(item => {
            const li = el("li"); li.append(el("b", item.reference), el("span", item.payer), el("span", item.amount + " ريالًا"), el("span", PLAN[item.plan]), el("span", TRANSFER[item.status]));
            if (item.status === "pending") for (const [decision, label] of [["approve", "وصل المبلغ، اعتمد"], ["reject", "ارفض"]]) {
                const button = el("button", label); button.type = "button"; let sure = false;
                button.onclick = async () => {
                    if (!sure) { sure = true; button.textContent = "اضغط مرة أخرى للتأكيد"; setTimeout(() => { sure = false; button.textContent = label; }, 5000); return; }
                    try { await request(`academy/transfers/${item.id}/${decision}`, { body: {} }); await refresh(); } catch (error) { $("pr-code-status").textContent = error.message; }
                };
                li.append(button);
            }
            return li;
        }) : [el("li", data.bank ? "لا توجد تحويلات." : "التحويل البنكي غير مفعّل. أضف في Railway: NEXUS_OWNER_BANK_IBAN وNEXUS_OWNER_BANK_BENEFICIARY وNEXUS_OWNER_BANK_NAME، ثم NEXUS_ACADEMY_BANK_TRANSFER=true.")]));
        $("pr-list").replaceChildren(...data.codes.map(code => {
            const li = el("li"); li.append(el("b", "…" + code.hint), el("span", PLAN[code.plan] ?? code.plan), el("span", code.days + " يومًا"), el("span", STATE[code.state]));
            if (code.expiresAt) li.append(el("span", "ينتهي " + new Date(code.expiresAt).toLocaleDateString("ar-u-nu-latn-ca-gregory")));
            if (code.note) li.append(el("span", code.note));
            if (code.state === "unused" || code.state === "active") {
                const button = el("button", "ألغِ الرمز"); button.type = "button"; let sure = false;
                button.onclick = async () => {
                    if (!sure) { sure = true; button.textContent = "تأكيد الإلغاء"; setTimeout(() => { sure = false; button.textContent = "ألغِ الرمز"; }, 5000); return; }
                    try { await request(`academy/codes/${code.id}/revoke`, { body: {} }); await refresh(); } catch (error) { $("pr-code-status").textContent = error.message; }
                };
                li.append(button);
            }
            return li;
        }));
    }
    $("pr-codes").onsubmit = async event => {
        event.preventDefault();
        const form = event.target, button = form.querySelector("button"), values = Object.fromEntries(new FormData(form)); button.disabled = true;
        try {
            const { codes } = await request("academy/codes", { body: { ...values, days: Number(values.days), count: Number(values.count) } });
            $("pr-new-list").value = codes.join("\n"); $("pr-new").hidden = false; $("pr-code-status").textContent = `أُنشئت ${codes.length} رموز. انسخها الآن، فلن تظهر مرة أخرى.`; await refresh();
        } catch (error) { $("pr-code-status").textContent = error.message; } finally { button.disabled = false; }
    };
    $("pr-copy").onclick = async () => {
        try { await navigator.clipboard.writeText($("pr-new-list").value); $("pr-code-status").textContent = "نُسخت الرموز."; }
        catch { $("pr-new-list").select(); $("pr-code-status").textContent = "حدّدت لك الرموز، انسخها يدويًا."; }
    };
    $("pr-ask").onsubmit = async event => {
        event.preventDefault();
        const current = session, button = event.target.querySelector("button"), out = $("pr-reply"); button.disabled = true; out.textContent = "البروفيسور يفكّر…";
        try {
            const { id } = await request("academy/questions", { body: { question: event.target.elements.question.value } });
            for (let i = 0; current === session; i++) {
                await new Promise(done => setTimeout(done, 5000));
                const answer = await request("academy/questions/" + id);
                if (answer.status === "done") { out.textContent = answer.text; break; }
                if (answer.status === "failed" || i > 30) throw new Error("لم تصل الإجابة. حاول بعد قليل.");
            }
        } catch (error) { if (current === session) out.textContent = error.message; } finally { button.disabled = false; }
    };
    return {
        start() { session++; refresh().catch(() => { $("pr-state").textContent = "تعذّر تحميل الأكاديمية. حدّث الصفحة."; }); },
        clear() { session++; for (const id of ["pr-cards", "pr-list", "pr-transfers", "pr-reply"]) $(id).replaceChildren(); $("pr-new-list").value = ""; $("pr-new").hidden = true; $("pr-state").textContent = $("pr-code-status").textContent = ""; $("pr-codes").reset(); $("pr-ask").reset(); }
    };
})();
