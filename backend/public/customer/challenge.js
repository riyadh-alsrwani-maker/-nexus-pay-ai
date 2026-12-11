"use strict";

const challengeUI = (() => {
    let state;
    let unavailable = false;
    const output = document.getElementById("challenge-progress");
    const message = document.getElementById("challenge-notice");
    const make = (tag, value) => {
        const element = document.createElement(tag);
        if (value !== undefined) element.textContent = value;
        return element;
    };

    async function change(route, payload, button) {
        const session = token;
        button.disabled = true;
        try {
            const result = await call(route, "POST", payload);
            if (token !== session) return;
            state = result;
            render();
            message.textContent = tr("حُفظ التقدم.", "Progress saved.");
        } catch (error) {
            if (token === session) message.textContent = error.message;
        } finally { button.disabled = false; }
    }

    function render() {
        output.replaceChildren();
        if (unavailable) output.append(make("p", tr("التحدي غير مفعّل على هذا الخادم.", "The challenge isn't enabled on this server.")));
        if (!state) return;
        if (!state.enrolled) {
            const begin = make("button", tr("ابدأ التحدي مجانًا", "Start free challenge"));
            begin.type = "button";
            begin.addEventListener("click", () => { void change("challenge/enroll", {}, begin); });
            output.append(begin);
            return;
        }
        const progress = make("progress");
        progress.max = state.totalDays;
        progress.value = state.completed.length;
        progress.setAttribute("aria-label", tr("تقدم التحدي", "Challenge progress"));
        output.append(progress, make("p", `${state.completed.length}/${state.totalDays} · ${state.points} ${tr("نقطة غير نقدية", "non-cash points")} · ${state.referrals} ${tr("إحالة مؤهلة", "qualified referrals")}`));
        const link = new URL("/challenge/", location.origin);
        link.searchParams.set("ref", state.inviteCode);
        const label = make("label", tr("رابط الدعوة", "Invite link"));
        const field = make("input");
        field.readOnly = true;
        field.dir = "ltr";
        field.value = link.href;
        label.append(field);
        output.append(label);
        const lesson = state.lesson;
        if (lesson) {
            output.append(make("h3", `${tr("اليوم", "Day")} ${lesson.day} · ${lesson.title[language]}`), make("p", lesson.summary[language]));
            const form = make("form");
            const group = make("fieldset");
            group.append(make("legend", lesson.question[language]));
            lesson.options.forEach((choice, index) => {
                const option = make("label");
                option.className = "challenge-answer";
                const radio = make("input");
                radio.type = "radio";
                radio.name = "answer";
                radio.value = String(index);
                radio.required = true;
                option.append(radio, make("span", choice[language]));
                group.append(option);
            });
            const submit = make("button", tr("تحقق واحفظ الإنجاز", "Check and complete"));
            form.append(group, submit);
            form.addEventListener("submit", event => {
                event.preventDefault();
                void change("challenge/complete", { day: lesson.day, answer: Number(new FormData(form).get("answer")) }, submit);
            });
            output.append(form);
        } else if (state.nextDay) output.append(make("p", `${tr("الدرس التالي متاح في", "Next lesson available at")} ${new Date(state.unlockAt).toLocaleString(language)}`));
        else {
            const services = make("a", tr("استكشف الخدمات المناسبة لأهدافك", "Explore services for your goals"));
            services.href = "/#services";
            const plans = make("button", tr("عرض الخطط المقترحة", "View proposed plans"));
            plans.type = "button";
            const planOutput = make("div");
            plans.addEventListener("click", async () => {
                const session = token;
                try {
                    const response = await fetch("/api/challenge/plans");
                    if (!response.ok) throw Error();
                    const catalog = await response.json();
                    if (token !== session) return;
                    const list = make("ul");
                    const interest = make("p");
                    interest.setAttribute("role", "status");
                    for (const plan of catalog.plans) {
                        const item = make("li", `${plan.title[language]} · ${plan.monthly} ${catalog.currency} ${tr("شهريًا", "per month")}`);
                        if (plan.status === "proposed") {
                            const button = make("button", tr("سجّل اهتمامك", "Register interest"));
                            button.type = "button";
                            button.onclick = async () => {
                                if (session !== token) return;
                                button.disabled = true;
                                try {
                                    await call("subscription-interest", "POST", { plan: plan.id });
                                    if (session === token) interest.textContent = tr("سُجّل اهتمامك بالخطة. لا توجد دفعة.", "Interest recorded. No payment was made.");
                                } catch {
                                    if (session === token) interest.textContent = tr("تعذّر تسجيل الاهتمام.", "Interest could not be recorded.");
                                } finally { button.disabled = false; }
                            };
                            item.append(" ", button);
                        }
                        list.append(item);
                    }
                    planOutput.replaceChildren(make("p", tr("أسعار مقترحة. الدفع غير متاح.", "Proposed prices. Checkout is unavailable.")), list, interest);
                } catch { if (token === session) planOutput.replaceChildren(make("p", tr("تعذّر تحميل الخطط.", "Plans could not be loaded."))); }
            });
            output.append(make("p", tr("أكملت التحدي ويمكنك استخدام تذاكر الدعم أدناه.", "You completed the challenge. Support tickets remain available below.")), services, plans, planOutput);
        }
        if (state.completed.length) {
            const log = make("details");
            log.append(make("summary", tr("سجل الإنجاز", "Completion history")));
            const list = make("ol");
            for (const item of state.completed) list.append(make("li", `${tr("اليوم", "Day")} ${item.day} · ${new Date(item.completedAt).toLocaleString(language)}`));
            log.append(list);
            output.append(log);
        }
    }
    return { render, clear() { state = undefined; unavailable = false; output.replaceChildren(); message.replaceChildren(); },
        async load(session) {
            try {
                const result = await call("challenge");
                if (token !== session) return;
                state = result;
                unavailable = false;
            } catch {
                if (token !== session) return;
                unavailable = true;
            }
            render();
        }
    };
})();
