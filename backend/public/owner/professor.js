"use strict";

// Owner tab for the trading academy: access codes, their status, and a trial question to the professor.
window.professorUI = (() => {
    const $ = id => document.getElementById(id);
    const STATE = { unused: "لم يُستخدم", active: "فعّال", expired: "انتهى", revoked: "ملغى" }, PLAN = { trial: "الأسبوع الأول", monthly: "شهر", weekly: "أسبوعي (سابق)" };
    const el = (tag, text) => { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; };
    let session = 0;
    async function refresh() {
        const current = session, data = await request("academy");
        if (current !== session) return;
        $("pr-state").textContent = (data.ready ? "البروفيسور جاهز للإجابة عن الأسئلة. " : "الدروس والغرفة تعمل. أسئلة البروفيسور تنتظر ربط نموذج ذكاء اصطناعي في Railway. ") +
            (data.storeUrl ? "" : "أضف رابط منتج الاشتراك في NEXUS_ACADEMY_STORE_URL ليظهر زر الشراء. ") + (data.market ? "" : "لتشغيل الغرفة الحية لك وحدك اضبط NEXUS_MARKET_DATA_ENABLED=true. عرضها للعملاء يحتاج موافقة OKX المكتوبة.");
        if (data.room) $("pr-state").textContent += ` الغرفة الحية تعمل: ${data.room.cycle} دورة، والحساب الوهمي ${Math.round(data.room.equity).toLocaleString("en-US")}.`;
        $("pr-cards").replaceChildren(...Object.entries(STATE).map(([id, name]) => summaryCard(name, [["عدد الرموز", String(data.counts[id])]])));
        const STATUS = { buying: "قيد الشراء", open: "مفتوحة", closed: "مغلقة", refused: "رفضتها المنصة" };
        const SETUP = {
            okx: "غير مربوط. أنشئ في OKX مفتاح API للتداول التجريبي (Demo Trading) بصلاحيتي القراءة والتداول دون السحب، ثم ضعه في Railway: NEXUS_OKX_DEMO_API_KEY وNEXUS_OKX_DEMO_API_SECRET وNEXUS_OKX_DEMO_PASSPHRASE، ثم NEXUS_OKX_DEMO_ENABLED=true وNEXUS_MARKET_DATA_ENABLED=true.",
            binance: "غير مربوط. افتح Binance Demo Trading وأنشئ منه مفتاح API للتداول الفوري، ثم ضعه في Railway: NEXUS_BINANCE_DEMO_API_KEY وNEXUS_BINANCE_DEMO_API_SECRET، ثم NEXUS_BINANCE_DEMO_ENABLED=true وNEXUS_MARKET_DATA_ENABLED=true." };
        for (const id of ["okx", "binance"]) {
            const demo = data[id], state = $(`pr-${id}-state`), toggle = $(`pr-${id}-toggle`);
            state.textContent = !demo?.configured ? SETUP[id] : (demo.paused ? "متوقف عن فتح صفقات جديدة، ويغلق المفتوحة فقط." : "يعمل كل ساعة.") + ` الميزانية التجريبية ${demo.budget} USDT.` + (demo.lastError ? ` آخر خطأ: ${demo.lastError}.` : "") +
                (demo.lastError === "Binance 451" ? " هذا يعني أن Binance ترفض بلد الخادم. يحتاج الأمر نقل خدمة Railway إلى منطقة تقبلها Binance." : "");
            toggle.hidden = !demo?.configured; toggle.textContent = demo?.paused ? "استأنف الصفقات الجديدة" : "أوقف الصفقات الجديدة";
            toggle.onclick = async () => { try { await request(`academy/demo/${id}/${demo.paused ? "resume" : "pause"}`, { body: {} }); await refresh(); } catch (error) { state.textContent = error.message; } };
            $(`pr-${id}-trades`).replaceChildren(...(demo?.trades ?? []).map(trade => { const li = el("li"); li.append(el("b", trade.symbol), el("span", STATUS[trade.status]), el("span", trade.spend + " USDT"), el("span", "شراء " + (trade.bought ?? "—")), el("span", "بيع " + (trade.sold ?? "—"))); return li; }));
        }
        const EXAM = { studying: "ما زال يدرس", passed: "اجتاز كل الشروط", failed: "لم ينجح" };
        $("pr-exams").replaceChildren(...["okx", "binance"].filter(id => data.exams?.[id]).map(id => {
            const exam = data.exams[id], box = el("article"), head = el("header"), badge = el("span", EXAM[exam.state]), list = el("ul"); badge.className = "connect-badge"; badge.dataset.tone = exam.state === "passed" ? "good" : "warn";
            head.append(el("h4", id === "okx" ? "OKX التجريبي" : "Binance التجريبي"), badge); list.className = "pr-list";
            list.append(...exam.checks.map(c => { const li = el("li"); li.append(el("b", c.pass ? "✓" : "○"), el("span", c.name), el("span", c.now)); li.firstChild.setAttribute("aria-label", c.pass ? "تحقق" : "لم يتحقق بعد"); return li; }));
            box.append(head, list); return box;
        })); if (!$("pr-exams").children.length) $("pr-exams").append(el("p", "يبدأ الاختبار مع ربط أول حساب تجريبي، OKX أو Binance."));
        $("pr-audits").replaceChildren(...(data.audits.length ? data.audits.map((item, i) => {
            const box = el("details"), head = el("summary", `أسبوع ${item.week}: ${item.verdict}` + (item.stopped ? " أوقفت الصفقات التجريبية الجديدة." : "")); box.open = i === 0; box.append(head);
            for (const [name, key] of [["ما نجح", "worked"], ["ما فشل", "failed"], ["ما يجب أن يتوقف", "stop"]]) if (item[key].length) { const list = el("ul"); list.append(...item[key].map(text => el("li", text))); box.append(el("b", name), list); }
            return box;
        }) : [el("p", data.room ? "يصدر أول تقرير بعد أن تُغلق أول أفكار الغرفة." : "يبدأ عمله مع الغرفة الحية: اضبط NEXUS_MARKET_DATA_ENABLED=true في Railway.")]));
        const TRANSFER = { pending: "بانتظار تأكيدك", approved: "معتمد، لم يستلم العميل الرمز بعد", claimed: "استلم العميل الرمز", rejected: "مرفوض" };
        $("pr-transfers").replaceChildren(...(data.transfers.length ? data.transfers.map(item => {
            const li = el("li"); li.append(el("b", item.reference), el("span", item.payer), el("span", item.amount + (item.method === "usdt" ? " USDT" : " ريالًا")), el("span", PLAN[item.plan]), el("span", TRANSFER[item.status]));
            if (item.status === "pending") for (const [decision, label] of [["approve", "وصل المبلغ، اعتمد"], ["reject", "ارفض"]]) {
                const button = el("button", label); button.type = "button"; let sure = false;
                button.onclick = async () => {
                    if (!sure) { sure = true; button.textContent = "اضغط مرة أخرى للتأكيد"; setTimeout(() => { sure = false; button.textContent = label; }, 5000); return; }
                    try { await request(`academy/transfers/${item.id}/${decision}`, { body: {} }); await refresh(); } catch (error) { $("pr-code-status").textContent = error.message; }
                };
                li.append(button);
            }
            return li;
        }) : [el("li", "لا توجد تحويلات." + (data.payments.bank ? "" : " البنكي غير مفعّل: أضف في Railway NEXUS_OWNER_BANK_IBAN وNEXUS_OWNER_BANK_BENEFICIARY وNEXUS_OWNER_BANK_NAME ثم NEXUS_ACADEMY_BANK_TRANSFER=true.") + (data.payments.usdt ? "" : " USDT غير مفعّل: أضف NEXUS_ACADEMY_USDT_TRC20_ADDRESS ثم NEXUS_ACADEMY_USDT=true."))]));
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
    $("pr-claims").onsubmit = async event => {
        event.preventDefault();
        const button = event.target.querySelector("button"), out = $("pr-claims-result"); button.disabled = true;
        try {
            const { verdict, trading, problems } = await request("academy/claims", { body: { text: event.target.elements.text.value } }), list = el("ul");
            list.append(...problems.map(p => el("li", p.reason + (p.found ? `: «${p.found}»` : "") + ". " + p.fix)));
            out.replaceChildren(el("b", !trading ? "النص لا يتحدث عن التداول، فلا أحكم عليه." : verdict === "PASS" ? "لم أجد وعدًا مخالفًا. راجعه بنفسك أيضًا، فالفحص يعرف العبارات الشائعة فقط." : "لا تنشره قبل الإصلاح."), list);
        } catch (error) { out.textContent = error.message; } finally { button.disabled = false; }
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
        clear() { session++; for (const id of ["pr-cards", "pr-list", "pr-transfers", "pr-okx-trades", "pr-binance-trades", "pr-reply", "pr-audits", "pr-claims-result"]) $(id).replaceChildren(); $("pr-new-list").value = ""; $("pr-new").hidden = true; $("pr-state").textContent = $("pr-code-status").textContent = ""; $("pr-codes").reset(); $("pr-ask").reset(); $("pr-claims").reset(); }
    };
})();
