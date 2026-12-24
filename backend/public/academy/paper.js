"use strict";

// The subscriber's paper desk. Everything shown comes from /api/academy/paper; the server checks every choice again.
(() => {
    const { t, locale, lang, switchTo } = window.AcademyText, $ = id => document.getElementById(id), el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
    const ICON = { pass: "✓", wait: "◷", stop: "✕" }, form = $("trading-setup"), parts = { broker: $("broker-fields"), solana: $("solana-fields") };
    let token = null, last = null, timer; try { token = localStorage.getItem("academy-token"); } catch { /* private mode */ }
    const usd = (n, sign) => `${n < 0 ? "−" : sign && n > 0 ? "+" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, price = n => Number(n.toPrecision(6)).toLocaleString("en-US", { maximumFractionDigits: 8 }), coin = s => s.replace("-USDT", "");
    const when = x => (x ? new Date(x).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"), num = (text, value) => { const b = el("bdi", text); b.dir = "ltr"; if (value !== undefined) b.dataset.sign = value >= 0 ? "up" : "down"; return b; };
    const badge = (tone, text) => { const b = el("span", null, "cr-badge"), i = el("i", ICON[tone]); b.dataset.tone = tone; i.setAttribute("aria-hidden", "true"); b.append(i, text); return b; };
    const rows = (...list) => { const dl = el("dl", null, "cr-rows"); for (const [name, value] of list) { const dd = el("dd"); dd.append(value); dl.append(el("dt", name), dd); } return dl; };
    const FEED = { live: ["pass", t("الأسعار تصل")], waiting: ["wait", t("بانتظار أول أسعار")], stale: ["wait", t("الأسعار متأخرة")], offline: ["stop", t("انقطعت بيانات السوق")], off: ["wait", t("مصدر الأسعار غير مفعّل")] };
    const NOTE = { paper: t("لا يحتاج إلى أي بيانات. تبدأ برصيد وهمي يتبع غرفة الروبوت من لحظة انضمامك."), broker: t("نحفظ رقم الحساب للربط لاحقًا. تفعيل الاتصال يحتاج تفويضًا رسميًا من الوسيط."), solana: t("نتابع الرصيد والمعاملات للقراءة فقط.") };
    const ENDED = { target: t("بلغت الهدف"), stop: t("وقف الخسارة"), time: t("انتهى وقتها") };

    async function api(path = "", body) {
        const response = await fetch("/api/academy/paper" + path, { method: body ? "POST" : "GET", cache: "no-store", headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body) }), data = await response.json().catch(() => null);
        if (!response.ok) throw Object.assign(new Error(data?.message ? t(data.message) : t("تعذّر الاتصال. حاول بعد قليل.")), { status: response.status });
        return data;
    }
    function choose() {
        const mode = form.elements.mode.value; for (const [name, section] of Object.entries(parts)) { section.hidden = mode !== name; section.disabled = mode !== name; }
        const none = mode === "broker" && !last?.brokers.length; $("pd-mode-note").textContent = none ? t("لا يوجد وسيط معتمد بعد. يظهر الخيار هنا حين يكتمل الاتفاق مع وسيط.") : NOTE[mode]; if (none) { parts.broker.hidden = true; parts.broker.disabled = true; } $("pd-go").disabled = none || (mode === "paper" && Boolean(last?.joined));
        $("pd-go").textContent = mode === "paper" && last?.joined ? t("بدأت التجربة") : t("متابعة");
    }
    function links(d) {
        const list = [], item = (title, state, info, part) => { const a = el("article"), b = el("button", t("احذف الربط")); a.append(el("h3", title), state, info); if (part) { b.type = "button"; b.onclick = async () => { b.disabled = true; try { render(await api(`/${part}/remove`, {})); } catch (error) { $("pd-status").textContent = error.message; b.disabled = false; } }; a.append(b); } list.push(a); };
        if (d.joined) item(t("الحساب الورقي"), badge("pass", t("يعمل")), rows([t("بدأ"), when(d.joined)]));
        if (d.broker) item(d.broker.name, badge("wait", t("محفوظ، وينتظر تفويض الوسيط")), rows([t("رقم الحساب"), num("•••• " + d.broker.hint)]), "broker");
        if (d.wallet) { const w = d.wallet, S = { connected: ["pass", t("متصل")], no_source: ["wait", t("محفوظة، وتنتظر ربط مصدر البيانات")], unavailable: ["stop", t("تعذّرت قراءتها الآن")], invalid: ["stop", t("عنوان غير صحيح")] }, box = el("div"); box.append(rows([t("العنوان"), num(`${w.address.slice(0, 6)}…${w.address.slice(-6)}`)], ...(w.status === "connected" ? [[t("الرصيد"), num(`${w.sol} SOL`)]] : [])));
            if (w.status === "connected") { const ul = el("ul", null, "cr-lines"); ul.append(...(w.transactions.length ? w.transactions.map(x => { const li = el("li"); li.append(num(x.signature.slice(0, 10) + "…"), el("span", when(x.time)), badge(x.failed ? "stop" : "pass", x.failed ? t("فشلت") : t("تمت"))); return li; }) : [el("li", t("لا معاملات."))])); box.append(ul); } item(t("محفظة Solana"), badge(...S[w.status]), box, "solana"); }
        $("pd-links").replaceChildren(...(list.length ? list : [el("p", t("لم تبدأ بعد. التداول الورقي لا يحتاج إلى أي بيانات."))]));
    }
    function curve(points, start) {
        const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), v = points.map(p => p.equity), lo = Math.min(...v, start), hi = Math.max(...v, start), y = n => 110 - (n - lo) / (hi - lo || 1) * 100, t0 = points[0].time, span = points.at(-1).time - t0 || 1; svg.setAttribute("viewBox", "0 0 600 120"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", t("قيمة الحساب الورقي")); svg.style.cssText = "width:100%;height:8rem";
        for (const [pts, stroke] of [[`0,${y(start)} 600,${y(start)}`, "#7f92c4"], [points.map(p => `${((p.time - t0) / span * 600).toFixed(1)},${y(p.equity).toFixed(1)}`).join(" "), "#5b9bff"]]) { const n = document.createElementNS(NS, "polyline"); for (const [k, a] of Object.entries({ points: pts, stroke, fill: "none", "stroke-width": 2, "vector-effect": "non-scaling-stroke" })) n.setAttribute(k, a); svg.append(n); } return svg;
    }
    const section = (title, ...children) => { const s = el("section"); s.append(el("h2", title), ...children); return s; };
    function decision(c, names) {
        const p = c.proposal, a = el("article"), ok = c.outcome === "accepted", wait = c.outcome === "wait"; a.append(badge(ok ? "pass" : wait ? "wait" : "stop", ok ? t("قُبل") : wait ? t("فضّل الانتظار") : t("رُفض")), " ", el("small", when(c.finished)));
        if (!wait) a.append(el("h3", t`اقتراح شراء ${t(names[p.symbol])}`)); const say = el("p", p.why); say.dir = "auto"; a.append(say); if (p.against) { const but = el("p", t`ما قد يُفشلها: ${p.against}`, "pd-note"); but.dir = "auto"; a.append(but); }
        if (!wait) { a.append(rows([t("الدخول"), num(price(p.entry))], [t("الهدف"), num(price(p.target))], [t("وقف الخسارة"), num(price(p.stop))])); const d = el("details"), ul = el("ul", null, "cr-lines"); d.open = !ok; d.append(el("summary", t`فحص المخاطر: ${c.checks.filter(x => x.pass).length} من ${c.checks.length}`)); ul.append(...c.checks.map(x => { const li = el("li"); li.append(badge(x.pass ? "pass" : "stop", t(x.pass ? x.name : x.fail)), num(x.detail)); return li; })); d.append(ul); a.append(d); }
        return a;
    }
    function board(d) {
        const b = d.board, box = $("pd-board"); $("pd-feed").replaceChildren(b?.feed ? badge(...FEED[b.feed.status]) : ""); if (!b) return box.replaceChildren();
        if (b.state === "unlicensed") return box.replaceChildren(el("p", t("سُجّلت بدايتك. تظهر الأسعار والاقتراحات بعد أن يوافق مزود الأسعار على عرضها للمشتركين."), "cr-alert"));
        const k = (name, value, note) => { const x = el("div", null, "cr-kpi"), v = el("b"); v.append(value); x.append(el("span", name), v, el("small", note)); return x; }, a = b.account, kpis = el("div", null, "cr-kpis"), grid = el("div", null, "cr-grid"), list = el("div", null, "pd-decisions");
        kpis.append(k(t("قيمة حسابك الورقي"), num(usd(a.equity)), t`بدأ بـ${"\u2066" + usd(a.start) + "\u2069"} وهمية`), k(t("ربح محقق بعد الرسوم"), num(usd(a.realized, true)), t("من الصفقات المغلقة فقط")), k(t("الصفقات المغلقة"), num(String(a.closed)), a.winRate === null ? t("تظهر نسبة الفوز بعد أول صفقة مغلقة") : t`نسبة الفوز ${Math.round(a.winRate * 100) + "%"}`));
        list.append(...(b.decisions.length ? b.decisions.map(c => decision(c, b.names)) : [el("p", t("لا اقتراحات بعد. يدرس الروبوت السوق كل بضع ساعات."))]));
        const open = el("div", null, "cr-list"), done = el("ul", null, "cr-lines"); open.append(...(b.open.length ? b.open.map(x => { const r = el("article"), h = el("header"); h.append(el("b", `${t(b.names[x.symbol])} · ${coin(x.symbol)}`), num(usd(x.pnl, true), x.pnl)); r.append(h, rows([t("الدخول"), num(price(x.entry))], [t("السعر الآن"), num(price(x.price))], [t("وقف الخسارة"), num(price(x.stop))], [t("الهدف"), num(price(x.target))])); if (x.before) r.append(el("p", t("فُتحت قبل انضمامك. يُحسب لك تغيّرها منذ بدايتك فقط."), "pd-note")); return r; }) : [el("p", t("لا مراكز مفتوحة الآن."))]));
        done.append(...(b.closed.length ? b.closed.map(x => { const li = el("li"); li.append(el("b", coin(x.symbol)), el("span", ENDED[x.ended]), el("span", when(x.closed)), num(usd(x.pnl, true), x.pnl)); return li; }) : [el("li", t("لا صفقات مغلقة بعد."))]));
        const side = el("div", null, "pd-decisions"); grid.append(section(t("اقتراحات روبوت MIRACLE"), list), side); for (const s of [section(t("الأداء بعد الرسوم"), curve(b.curve, a.start)), section(t("المراكز المفتوحة"), open), section(t("المراكز المغلقة"), done)]) { s.className = "pd-card"; side.append(s); } box.replaceChildren(kpis, grid);
    }
    function render(d) {
        last = d; $("pd-app").hidden = false; $("pd-enter").hidden = true; const pick = form.elements.brokerId, kept = pick.value; pick.replaceChildren(new Option(t("اختر وسيطًا مدعومًا"), ""), ...d.brokers.map(b => new Option(b.name, b.id))); pick.value = kept; choose(); links(d); board(d);
    }
    async function refresh() {
        clearTimeout(timer); if (!token) { $("pd-enter").hidden = false; return; }
        try { if (!document.hidden) render(await api()); } catch (error) { if (error.status === 402) { $("pd-app").hidden = true; $("pd-enter").hidden = false; return; } $("pd-status").textContent = error.message; }
        timer = setTimeout(refresh, 60_000);
    }
    form.elements.mode.addEventListener("change", choose);
    form.addEventListener("submit", event => { event.preventDefault(); form.dispatchEvent(new CustomEvent("trading:setup", { bubbles: true, detail: Object.fromEntries(new FormData(form)) })); });
    document.addEventListener("trading:setup", async event => {
        const button = $("pd-go"); button.disabled = true; $("pd-status").textContent = t("نحفظ اختيارك…");
        try { const data = await api("", event.detail); for (const name of ["accountId", "walletAddress"]) form.elements[name].value = ""; render(data); $("pd-status").textContent = t("حُفظ اختيارك."); } catch (error) { $("pd-status").textContent = error.message; button.disabled = false; }
    });
    $("lang").textContent = lang === "ar" ? "English" : "العربية"; $("lang").onclick = () => switchTo(lang === "ar" ? "en" : "ar"); refresh();
})();
