"use strict";

// The trading bot page: one main switch, one switch per market, and everything else behind "التفاصيل".
// It switches the server's side only. The bot itself runs inside MT5, so the page says when MT5 is not connected.
window.tradingBotUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text) => { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; };
    const pct = (value, digits = 1) => `${value < 0 ? "−" : ""}${Math.abs(value * 100).toFixed(digits)}%`;
    const REFRESH_MS = 10_000, MARKETS = { gold: symbol => symbol.startsWith("XAU"), bitcoin: symbol => symbol.startsWith("BTC") };
    let timer, session = 0, busy = false, state = null, explained = false;
    const RULE_NAMES = { agent: "ما دخله الوكيل", momentum: "الزخم بلا وكيل", channel: "دونشيان 20", reentry: "عودة بولينجر", pullback: "استئناف الاتجاه",
        breakout: "اختراق 48 شمعة", cross: "تقاطع المتوسطين", bounce: "ارتداد RSI", video: "قاعدة الفيديو الأول",
        breakOfStructure: "كسر الهيكل", changeOfCharacter: "تغيّر الاتجاه", insideBar: "الشمعة الداخلية", vwapReturn: "العودة إلى VWAP",
        powerCandle: "سكالبينج الشمعة القوية", levelReject: "سكالبينج رفض القمة والقاع",
        pace: "دخول كل بضع دقائق", quickBreak: "كسر آخر 5 دقائق", engulfing: "شمعة الابتلاع", vwapBounce: "الارتداد من VWAP", asiaBreakout: "كسر نطاق آسيا", asiaTarget: "آسيا بهدف ثابت", asiaTrail: "آسيا بخروج الفيديو", basket: "محرك السلة (على الورق)", other: "صفقات أخرى" };
    const CHECK_TEXT = { days: c => `أيام التداول قبل فتح الحقيقي ${Math.floor(c.value)} من ${c.need}`, trades: c => `الصفقات المغلقة ${c.value} من ${c.need}`,
        net: c => `الربح الصافي بعد التكاليف ${c.value.toFixed(2)}`,
        drawdown: c => c.value === null ? "أكبر تراجع، بانتظار الرصيد" : `أكبر تراجع ${pct(c.value)} والحد ${pct(c.need, 0)}`,
        unknown: c => `أوامر مجهولة النتيجة ${c.value}` };
    // Whether the breakout still behaves as it did in the test. The server only warns; it does not stop for this.
    const healthText = ({ trades, alarm }) => trades < 20 ? `إنذار الأداء يبدأ بعد 20 صفقة مغلقة لاستراتيجية آسيا، والمغلق الآن ${trades}.`
        : alarm ? "إنذار: آخر 20 صفقة أسوأ من 95% مما ظهر في الاختبار. راجع النتائج قبل الاستمرار." : "آخر 20 صفقة ضمن المتوقع من الاختبار.";
    // The morning review of the account's own trades (services/mt5NightReview.js).
    const VERDICTS = { few: "أقل من 20 صفقة، لا يكفي للحكم", losing: "تخسر بوضوح", winning: "تربح حتى الآن", unproven: "لم يثبت ربحها ولا خسارتها" };
    const NEXT = { wait: "لا توجد صفقات مغلقة هذا الأسبوع.", stop: "الخطوة التالية: أوقف الأنواع التي تخسر بوضوح، أو غيّر الوضع.",
        keep: "الخطوة التالية: استمر على التجريبي حتى تكتمل الشروط.", collect: "الخطوة التالية: انتظر صفقات أكثر قبل أي تغيير." };
    const counted = ({ trades, won, net }) => `${trades} صفقة، ربح منها ${won}، والصافي ${net.toFixed(2)}`;
    function renderReview(box, { day, week, before, setups, next }) {
        const list = el("ul");
        for (const row of setups) {
            const line = el("li", `${RULE_NAMES[row.rule] ?? row.rule}، ${row.side === "buy" ? "شراء" : "بيع"}: ${VERDICTS[row.verdict]}${row.again ? "، للأسبوع الثاني" : ""}`);
            line.append(el("small", counted(row)));
            list.append(line);
        }
        box.append(el("h4", "تقرير الصباح"), el("p", `آخر 24 ساعة: ${counted(day)}.`), el("p", `آخر 7 أيام: ${counted(week)}. والأسبوع الذي قبله: ${before.net.toFixed(2)}.`), list, el("p", NEXT[next]));
    }
    // The scout only watches gold (services/mt5Scout.js); its score is shown so that nobody trusts it before it has earned it.
    const READERS = { code: "قراءة الكود", ai: "قراءة الذكاء الاصطناعي" }, VIEW_TEXT = { up: "صعود", down: "هبوط", unclear: "غير واضح" };
    function renderScout(box, readers) {
        const list = el("ul");
        for (const { reader, readings, percent, proven, last } of readers) {
            const line = el("li", `${READERS[reader]}: ${readings ? `أصاب ${pct(percent / 100)} من ${readings} قراءة` : "لا توجد قراءة مكتملة بعد"}${proven ? "، وتجاوز حد الثقة" : ""}`);
            if (last) line.append(el("small", `آخر قراءة للساعة التالية: ${VIEW_TEXT[last.view]}`));
            list.append(line);
        }
        box.append(el("h4", "الوكيل الاستخباري للذهب"), el("p", "يقرأ الاتجاه كل ساعة ولا يغيّر أي صفقة. 50% تعني أنه مثل رمي العملة، والحكم بعد 200 قراءة."), list);
    }
    function renderCrowd(box, { open, most, by, why }) {
        box.append(el("h4", "عدد صفقات الذهب المفتوحة معًا"), el("p", by === "ai" ? `اختار الذكاء الاصطناعي حتى ${open} من ${most}: ${why}`
            : `حتى ${open}، وهو العدد الاحتياطي لأن الذكاء الاصطناعي لم يختر في آخر ساعتين. يستطيع أن يختار من 1 إلى ${most}.`));
    }
    // One arc for each condition: green when it is met. The words beside it carry the same count.
    function readinessRing({ checks, ready }) {
        const SVG = "http://www.w3.org/2000/svg", box = el("div"), ring = document.createElementNS(SVG, "svg"), share = 100 / checks.length;
        box.className = "tb-ring";
        ring.setAttribute("viewBox", "0 0 100 100");
        ring.setAttribute("aria-hidden", "true");
        checks.forEach((check, index) => {
            const arc = document.createElementNS(SVG, "circle");
            for (const [name, value] of Object.entries({ cx: 50, cy: 50, r: 42, pathLength: 100, "stroke-dasharray": `${share - 3} ${103 - share}`, "stroke-dashoffset": -index * share })) arc.setAttribute(name, value);
            if (check.pass) arc.setAttribute("class", "pass");
            ring.append(arc);
        });
        box.append(ring, el("p", ready ? "اجتاز شروط فتح الحساب الحقيقي." : `تحقق ${checks.filter(check => check.pass).length} من ${checks.length} شروط لفتح الحساب الحقيقي.`));
        return box;
    }
    function renderReport(accounts) {
        const box = $("tb-report");
        box.replaceChildren();
        renderCouncil(box);
        for (const account of accounts) {
            const real = account.mode === "live";
            box.append(el("h3", (real ? "الحساب الحقيقي " : "الحساب التجريبي ") + account.server));
            if (real) { box.append(el("p", !account.locked ? "يتداول الآن بقواعد التجريبي نفسها." : state.account?.real === "ready" ? "جاهز، وينتظر تبديلك إليه." : "مقفل حتى ينجح الحساب التجريبي لدى الوسيط نفسه.")); continue; }
            const checks = el("ul"), rules = el("ul");
            for (const check of account.readiness.checks) checks.append(el("li", (check.pass ? "تحقق: " : "لم يتحقق: ") + CHECK_TEXT[check.id](check)));
            for (const row of [...account.strategies].sort((a, b) => b.averageR - a.averageR)) {
                const line = el("li", `${RULE_NAMES[row.strategy] ?? row.strategy}، ${row.symbol}`);
                line.append(el("small", `${row.trades} صفقة وهمية، رابحة ${pct(row.winRate, 0)}، ومتوسط النتيجة ${row.averageR.toFixed(3)} من المخاطرة`));
                rules.append(line);
            }
            const hours = Math.floor(24 * (account.readiness.checks.find(check => check.id === "days")?.value ?? 0));
            box.append(el("p", hours >= 24 ? "اكتمل اختبار 24 ساعة، والنتائج أدناه." : `اختبار 24 ساعة: مضى ${hours} ساعة منذ أول صفقة مغلقة.`));
            if (account.review) renderReview(box, account.review);
            if (account.health) box.append(el("p", healthText(account.health)));
            if (account.crowd) renderCrowd(box, account.crowd);
            if (account.scout?.length) renderScout(box, account.scout);
            box.append(readinessRing(account.readiness), checks, el("h4", "مقارنة الاستراتيجيات"),
                el("p", account.strategies.length ? "صفقات وهمية بعد السبريد، دون العمولة والانزلاق. لا تكفي أقل من 100 صفقة للحكم." : "لا توجد صفقات وهمية مغلقة بعد."), rules);
        }
    }
    const REAL = { missing: "مقفل", testing: "مقفل", ready: "جاهز", on: "" };
    const using = () => state?.account?.trading ?? state?.mode, inUse = () => (state?.accounts ?? []).filter(account => account.mode === using());
    // Why the real account is closed, or what is left to do. Shown after the owner presses it.
    function realNote() {
        const tests = state.accounts.filter(account => account.mode === "demo").map(account => account.readiness);
        if (state.account.real === "ready") return "اجتاز التجريبي الشروط. يمكنك التبديل إلى الحساب الحقيقي.";
        if (tests.some(test => test.ready)) return "اجتاز التجريبي الشروط. بقي إضافة الحساب الحقيقي لدى الوسيط نفسه في إعدادات الخادم.";
        const best = id => { const found = tests.flatMap(test => test.checks.filter(check => check.id === id)); return `${Math.floor(Math.max(0, ...found.map(check => check.value)))} من ${found[0]?.need}`; };
        return `يُفتح الحقيقي بعد نجاح التجريبي. الأيام: ${best("days")}، والصفقات المغلقة: ${best("trades")}، مع ربح صافٍ وتراجع محدود.`;
    }
    // Practice trades every setup on the demo account. The real account never uses it.
    function renderPractice(enabled) {
        const button = $("tb-practice"), known = enabled && typeof state.practice === "boolean", on = known && state.practice;
        button.disabled = !known || busy;
        button.setAttribute("aria-checked", String(on));
        button.dataset.state = on ? "on" : "off";
        $("tb-practice-state").textContent = !known ? "" : on ? "ينفّذ كل فرصة على الحساب التجريبي فورًا، بحد خسارة يومي 5%." : "متوقف. لا يدخل البوت إلا بموافقة الذكاء الاصطناعي.";
    }
    // Who voted, and how often each model was right.
    function renderCouncil(box) {
        const council = state?.council;
        if (!council) return;
        const scores = el("ul"), { last } = council;
        for (const row of council.members) {
            const line = el("li", row.name);
            line.append(el("small", !row.entered && !row.waited ? "لا نتائج محسومة بعد" : `أيّد الدخول ${row.entered} مرة وربح منها ${row.won}` +
                (row.averageR === null ? "" : `، بمتوسط ${row.averageR.toFixed(2)} من المخاطرة`) + `. ونصح بالانتظار ${row.waited} مرة، وتجنّب بها ${row.avoided} خسارة`));
            scores.append(line);
        }
        box.append(el("h3", "مجلس النماذج"), scores);
        if (last) box.append(el("p", `آخر تصويت على ${last.side === "buy" ? "شراء" : "بيع"} ${last.symbol}: ` + last.votes.map(vote => `${vote.name} ${vote.action === "enter" ? "دخول" : "انتظار"}`).join("، ")));
    }
    function renderAccount(enabled) {
        const choice = enabled ? state.account : null, live = using() === "live";
        for (const [id, pressed] of [["tb-demo", !live], ["tb-live", live]]) {
            $(id).disabled = !choice || busy;
            $(id).setAttribute("aria-pressed", String(pressed));
        }
        $("tb-live-state").textContent = choice ? REAL[choice.real] : "";
        const servers = inUse().filter(account => !account.locked).map(account => account.server).join("، ");
        $("tb-account").textContent = !choice ? "" : live ? `أموال حقيقية، ${servers}` : explained || choice.real === "ready" ? realNote() : servers;
    }
    function renderMarket(name) {
        const button = $("tb-" + name), text = $("tb-" + name + "-state"), known = Boolean(state?.enabled && state.switches);
        const on = known && state.switches[name], seen = known && inUse().some(account => account.markets.some(market => MARKETS[name](market.symbol) && market.status === "connected"));
        const [tone, label] = !known ? ["off", ""] : !on ? ["off", "متوقف"] : state.halted ? ["off", "يبدأ مع البوت"] : seen ? ["on", "يعمل"] : ["wait", "ينتظر MT5"];
        button.disabled = !known || busy;
        button.setAttribute("aria-checked", String(on));
        button.dataset.state = tone;
        text.textContent = label;
        return tone;
    }
    // Why there is or is not a trade: the last decision for each market that is switched on.
    function renderDecision(enabled) {
        const names = { gold: { label: "الذهب", owns: MARKETS.gold }, bitcoin: { label: "BTC", owns: MARKETS.bitcoin } };
        const rows = enabled ? window.tradingBotDecision.rows(inUse(), state.switches, names) : [];
        $("tb-decision").hidden = !rows.length;
        $("tb-decision-lines").replaceChildren(...rows.map(row => {
            const line = el("li"), head = el("p", row.at ? `${row.market}، ${row.at}` : row.market);
            head.className = "tb-decision-head";
            line.append(head, el("p", row.text));
            if (row.answer) line.append(el("small", row.answer));
            return line;
        }));
    }
    function render() {
        const tones = Object.keys(MARKETS).map(renderMarket), power = $("tb-power"), enabled = Boolean(state?.enabled), running = enabled && !state.halted;
        const accounts = state?.accounts ?? [], lost = (state?.accounts ?? (state ? [state] : [])).some(account => account.reconciliationRequired);
        const flow = !running ? "off" : tones.includes("on") ? "on" : tones.includes("wait") ? "wait" : "off";
        $("tb-board").dataset.state = flow;
        power.disabled = !enabled || busy;
        $("tb-power-label").textContent = !state ? "جارٍ القراءة" : !enabled ? "غير مفعّل" : running ? "أوقف البوت" : "شغّل البوت";
        $("tb-state").textContent = !state ? "" : !enabled ? "التنفيذ غير مفعّل على الخادم."
            : lost ? "أُرسل أمر ولم يصل تأكيده. راجع الصفقات في MT5."
            : !running ? "البوت متوقف ولا يفتح صفقات جديدة."
            : flow === "on" ? "البوت يعمل." : flow === "wait" ? "البوت مشغّل، وينتظر اتصال MT5 على الكمبيوتر." : "البوت مشغّل، والسوقان متوقفان.";
        renderAccount(enabled);
        renderPractice(enabled);
        renderDecision(enabled);
        renderReport(accounts);
        $("tb-order").hidden = !enabled || state.mode !== "demo" || state.automatic === true;
    }
    function fail(error) {
        $("tb-error").textContent = error ? error.message : "";
        $("tb-error").hidden = !error;
    }
    const LABELS = { pending_approval: "بانتظار الاعتماد", approved: "معتمد", dispatched: "بانتظار تأكيد الوسيط", filled: "منفّذ", failed: "رفضه الوسيط", rejected: "مرفوض", cancelled: "ملغى", expired: "انتهت مهلته" };
    function renderOrders(queue) {
        const orders = (queue.accounts ?? [queue]).flatMap(account => account.orders).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10);
        $("tb-orders").replaceChildren(...orders.length ? orders.map(order => {
            const row = el("li", `${order.side === "buy" ? "شراء" : "بيع"} ${order.symbol}، ${LABELS[order.status]}`);
            const cost = order.fill_price > 0 && order.reference_price > 0 ? (order.fill_price / order.reference_price - 1) * (order.side === "buy" ? 1 : -1) : null;
            row.append(el("small", `${order.volume} لوت، والوقف ${order.stop_loss}` + (cost === null ? "" : `، وتكلفة التنفيذ ${pct(cost, 3)}`) + (order.profit === null || order.profit === undefined ? "" : `، والنتيجة ${order.profit.toFixed(2)}`)));
            const actions = order.status === "pending_approval" ? [["approve", "اعتمد"], ["reject", "ارفض"]] : order.status === "approved" ? [["cancel", "ألغِ"]] : [];
            for (const [path, label] of actions) {
                const button = el("button", label);
                button.type = "button";
                button.onclick = () => act(() => request(`execution/orders/${order.id}/${path}`, { body: {} }));
                row.append(button);
            }
            return row;
        }) : [el("li", "لا توجد أوامر بعد.")]);
    }
    async function read(current) {
        const next = await request("execution/status");
        if (current !== session) return;
        state = next;
        if (!state.enabled || !$("tb-details").open) return;
        const queue = await request("execution/orders");
        if (current === session) renderOrders(queue);
    }
    // A change is shown only after the server has confirmed it.
    async function act(change) {
        if (busy) return;
        const current = session;
        busy = true;
        render();
        let problem = null;
        try { await change(); } catch (error) { problem = error; }
        try { await read(current); } catch (error) { problem ??= error; }
        busy = false;
        if (current !== session) return;
        fail(problem);
        render();
    }
    async function refresh() {
        const current = session;
        clearTimeout(timer);
        if (!busy && !document.hidden && !$("trading-bot").hidden) {
            try { await read(current); if (current === session && !busy) { fail(null); render(); } }
            catch (error) { if (current === session) { state = null; render(); $("tb-power-label").textContent = "تعذّرت القراءة"; fail(error); } }
        }
        if (current === session) timer = setTimeout(refresh, REFRESH_MS);
    }
    $("tb-power").onclick = () => act(() => request("execution/halt", { body: { halted: !state.halted } }));
    for (const name of Object.keys(MARKETS)) $("tb-" + name).onclick = () => act(() => request("execution/market", { body: { market: name, on: !state.switches[name] } }));
    $("tb-practice").onclick = () => act(() => request("execution/practice", { body: { on: !state.practice } }));
    $("tb-demo").onclick = () => { explained = false; if (using() === "live") act(() => request("execution/account", { body: { mode: "demo" } })); else render(); };
    $("tb-live").onclick = () => {
        if (using() === "live") return;
        if (state.account.real !== "ready") { explained = true; render(); return; }
        if (confirm("سيتداول البوت بأموالك الحقيقية، بحجم 0.01 لوت وحد خسارة يومي 5%. نجاح التجريبي لا يضمن الربح. هل تريد التبديل؟")) act(() => request("execution/account", { body: { mode: "live" } }));
    };
    $("tb-details").ontoggle = () => { if ($("tb-details").open && state) refresh(); };
    $("tb-order").onsubmit = event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget), body = { side: fields.get("side") };
        for (const key of ["volume", "referencePrice", "stopLoss", "takeProfit"]) if (fields.get(key)) body[key] = Number(fields.get(key));
        act(() => request("execution/propose", { body }));
    };
    // Opening the tab reads at once instead of waiting for the next round.
    new MutationObserver(() => { if (!$("trading-bot").hidden && session) refresh(); }).observe($("trading-bot"), { attributes: true, attributeFilter: ["hidden"] });
    return {
        start() { session++; refresh(); },
        clear() { session++; clearTimeout(timer); state = null; busy = false; explained = false; fail(null); render(); $("tb-orders").replaceChildren(); $("tb-details").open = false; }
    };
})();
