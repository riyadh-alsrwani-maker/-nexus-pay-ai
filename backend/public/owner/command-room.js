"use strict";

// The command room: cards, cells and panels built from the last answer of /api/owner/academy/command-room. No number is made up here.
window.commandRoomUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
    const ICON = { active: "◉", pass: "✓", wait: "◷", stop: "✕", idle: "○", gold: "✦" };
    const usd = (n, sign) => `${n < 0 ? "−" : sign && n > 0 ? "+" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, price = n => Number(n.toPrecision(6)).toLocaleString("en-US", { maximumFractionDigits: 8 });
    const pct = (n, d = 1) => `${n < 0 ? "−" : ""}${Math.abs(n * 100).toFixed(d)}%`, coin = s => s.replace("-USDT", ""), num = text => { const b = el("bdi", text); b.dir = "ltr"; return b; };
    const when = t => (t ? new Date(t).toLocaleString("ar-u-nu-latn-ca-gregory", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
    const OUTCOME = { accepted: ["pass", "قُبل"], rejected: ["stop", "رُفض"], wait: ["wait", "فضّل الانتظار"], invalid: ["stop", "جواب غير صالح"], no_model: ["wait", "النموذج غير متاح"], no_answer: ["wait", "لم يصل جواب"] };
    const FEED = { live: ["pass", "الأسعار تصل"], waiting: ["wait", "بانتظار أول أسعار"], stale: ["wait", "الأسعار متأخرة"], offline: ["stop", "انقطعت بيانات السوق"], off: ["wait", "مصدر الأسعار غير مفعّل"] };
    const ENDED = { target: "بلغت الهدف", stop: "وقف الخسارة", time: "انتهى وقتها" }, REVIEW = { early: ["wait", "مبكر للحكم"], ahead: ["pass", "رابح بعد الرسوم"], behind: ["stop", "خاسر بعد الرسوم"], broken: ["stop", "السجل لا يتوازن"] };
    const NAMES = { market: "بيانات السوق", analysis: "التحليل والمؤشرات", liquidity: "السيولة", core: "المدير التنفيذي", strategy: "الاستراتيجية", risk: "بوابة المخاطر", ledger: "التنفيذ الورقي", monitor: "المراقبة" };
    const ORDER = ["market", "analysis", "liquidity", "core", "strategy", "risk", "ledger", "monitor"];
    let timer, received = 0, session = 0, data = null, chosen = null, cells = {}, path = null;

    // One state per cell, and how far the last decision travelled. The 3D room and the cards read the same object.
    function readCells(d) {
        const down = d.feed.status !== "live", c = d.completed, last = d.latest, p = c?.proposal, noModel = !d.model || last?.outcome === "no_model", facts = d.facts.length > 0, tone = FEED[d.feed.status];
        const passed = c?.checks.filter(x => x.pass).length ?? 0, out = {
            market: { tone: d.feed.status === "live" ? "pass" : tone[0], text: tone[1] },
            analysis: d.running && !down ? { tone: "active", text: "قراءات الدورة الجارية جاهزة" } : facts ? { tone: down ? "wait" : "pass", text: `العملات المقروءة: ${d.facts.length}` } : { tone: "wait", text: "بانتظار الأسعار" },
            liquidity: facts ? { tone: down ? "wait" : "pass", text: `الحجم والفارق لعدد ${d.facts.length}` } : { tone: "wait", text: "بانتظار الأسعار" },
            core: d.running ? { tone: "gold", text: "أصدر أوامره ويدرس السوق" } : noModel ? { tone: "wait", text: "النموذج غير متاح" } : c ? { tone: "gold", text: `آخر قرار: ${OUTCOME[c.outcome][1]}` } : { tone: "wait", text: "لم يصدر قرار بعد" },
            strategy: !c ? { tone: "idle", text: "لا اقتراح بعد" } : p?.action === "buy" ? { tone: "pass", text: `شراء ${coin(p.symbol)}` } : { tone: OUTCOME[c.outcome][0], text: OUTCOME[c.outcome][1] },
            risk: !c?.checks.length ? { tone: "idle", text: "لا اقتراح للفحص" } : c.outcome === "accepted" ? { tone: "pass", text: `اجتاز كل الفحوص: ${passed}` } : { tone: "stop", text: `رُفض: ${c.checks.find(x => !x.pass)?.fail ?? ""}` },
            ledger: c?.outcome === "accepted" ? { tone: "pass", text: `سُجّلت صفقة ${coin(p.symbol)}` } : { tone: "idle", text: d.open.length ? `المراكز المفتوحة: ${d.open.length}` : "لا مراكز مفتوحة" },
            monitor: d.feed.ok ? { tone: REVIEW[d.review.verdict][0], text: REVIEW[d.review.verdict][1] } : { tone: "wait", text: "لا سجل بعد" }
        };
        // While a new cycle runs, the later cells hold the previous decision, and say so.
        if (d.running && c) for (const id of ["strategy", "risk", "ledger"]) if (out[id].tone !== "idle") out[id] = { tone: "idle", text: "الدورة السابقة: " + out[id].text };
        let route;
        if (["offline", "stale", "off"].includes(d.feed.status)) route = { to: 0, tone: tone[0], key: "feed-" + d.feed.status };
        else if (d.running) route = { to: 3, tone: "active", key: "run-" + d.running.id };
        else if (noModel && last) route = { to: 3, tone: "wait", key: "model" };
        else if (!c) route = { to: 0, tone: "wait", key: "none" };
        else route = { to: { accepted: 7, rejected: 5, wait: 4, invalid: 3 }[c.outcome], tone: OUTCOME[c.outcome][0], key: "cycle-" + c.id };
        return { cells: out, path: route };
    }
    const badge = ([tone, text]) => { const b = el("span", null, "cr-badge"); b.dataset.tone = tone; const i = el("i", ICON[tone]); i.setAttribute("aria-hidden", "true"); b.append(i, text); return b; };
    const rows = (...list) => { const dl = el("dl", null, "cr-rows"); for (const [name, value] of list.filter(Boolean)) { const dd = el("dd"); dd.append(value instanceof Node ? value : typeof value === "string" && /^[\s\d$%+−.,:<>/A-Za-z—-]+$/.test(value) ? num(value) : value); dl.append(el("dt", name), dd); } return dl; };
    const checkList = checks => { const ul = el("ul", null, "cr-checks"); for (const c of checks) { const li = el("li"), d = el("details"), s = el("summary"); s.append(badge([c.pass ? "pass" : "stop", c.pass ? c.name : c.fail])); d.open = !c.pass; d.append(s, rows(["الفحص", c.name], ["القراءة / الحد", c.detail])); li.append(d); ul.append(li); } return ul; };
    const plan = p => rows(["الأصل", data.names[p.symbol].includes(coin(p.symbol)) ? data.names[p.symbol] : `${data.names[p.symbol]} (${coin(p.symbol)})`], ["الدخول", price(p.entry)], ["الهدف", price(p.target)], ["وقف الخسارة", price(p.stop)]);
    function candles(list) {
        const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), hi = Math.max(...list.map(c => c[1])), lo = Math.min(...list.map(c => c[2])), y = v => 4 + (hi - v) / (hi - lo || 1) * 72, add = (tag, a) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); svg.append(n); };
        svg.setAttribute("viewBox", "0 0 240 80"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "آخر 24 شمعة ساعة"); svg.classList.add("cr-candles");
        list.forEach(([o, h, l, c], i) => { const x = i * 10 + 5, up = c >= o; add("line", { x1: x, x2: x, y1: y(h), y2: y(l), stroke: up ? "#3ecf8e" : "#ff7c6e" }); add("rect", { x: x - 3, width: 6, y: y(Math.max(o, c)), height: Math.max(1, Math.abs(y(o) - y(c))), fill: up ? "#3ecf8e" : "#ff7c6e" }); });
        return svg;
    }
    // Each order is a real stage of the cycle, with the state its cell reports now.
    const ORDERS = { market: "اجلب أحدث الأسعار", analysis: "اقرأ المؤشرات", liquidity: "قس السيولة والفارق", strategy: "ضع خطة الدخول والخروج", risk: "افحص الخطة", ledger: "سجّل ما اجتاز", monitor: "راجع النتيجة" };
    const orders = () => { const ul = el("ul", null, "cr-orders"); for (const id in ORDERS) { const li = el("li"); li.append(el("b", ORDERS[id]), badge([cells[id].tone, cells[id].text])); ul.append(li); } return ul; };
    const SHAPE = { hammer: "مطرقة", shooting_star: "شهاب", bullish_engulfing: "ابتلاع صاعد", bearish_engulfing: "ابتلاع هابط", morning_star: "نجمة الصباح", evening_star: "نجمة المساء", strong_up: "شمعة صاعدة قوية", strong_down: "شمعة هابطة قوية", inside: "شمعة داخلية", doji: "دوجي",
        breakout_20: "كسر أعلى 20 إغلاقًا", bull_flag: "راية صاعدة", reclaim_ma20: "عودة فوق متوسط 20", oversold: "تشبع بيعي", oversold_bounce: "ارتداد من تشبع بيعي" };
    const odds = o => { if (!o) return []; const box = el("section"); box.append(el("h4", "آلة الزمن"), rows(["الهدف أولًا", pct(o.target, 0)], ["الوقف أولًا", pct(o.stop, 0)], ["لا هذا ولا ذاك", pct(o.neither, 0)], ["نقطة التعادل", pct(o.breakeven, 0)]), el("p", `${o.replays.toLocaleString("en-US")} إعادة من ${o.sample} شمعة سابقة، قبل التكاليف. محاكاة للماضي، وليست توقعًا، ولا تغيّر قرار البوابة.`)); return [box]; };
    // The trading skills this cell works by; the chief executive's panel lists them all.
    const skills = id => { const mine = data.skills.filter(s => id === "core" || s.cell === id); if (!mine.length) return ""; const box = el("section", null, "cr-skills"), ul = el("ul"); ul.append(...mine.map(s => { const li = el("li"); li.append(el("b", s.name), el("span", s.use)); return li; })); box.append(el("h4", id === "core" ? "مهارات التداول" : "مهارات هذه الخلية"), ul); return box; };
    const PANEL = {
        market: d => [rows(["المصدر", "أسعار OKX العامة"], ["المعادن", "ذهب مرمّز فقط: عملة رقمية يعلن مُصدرها أنها مغطاة بالذهب، وليست سبيكة تملكها"], ["آخر أسعار وصلت", when(d.feed.ok)], d.feed.failed && ["آخر محاولة فشلت", when(d.feed.failed)]), ...d.quotes.map(q => { const x = el("details"); x.append(el("summary", `${d.names[q.symbol]} · ${coin(q.symbol)}`), rows(["الشراء", price(q.ask)], ["البيع", price(q.bid)], ["تغيّر 24 ساعة", pct(q.change)], ["وقت السعر", when(q.time)])); return x; }), d.quotes.length ? "" : el("p", "لم تصل أسعار بعد.")],
        analysis: d => (d.facts.length ? [el("p", `قراءات دورة ${when(d.factsAt)}، من شموع الساعة المكتملة.`), ...d.facts.map((f, i) => { const x = el("details"); x.open = !i; x.append(el("summary", `${d.names[f.symbol]} · RSI ${f.rsi.toFixed(0)}`), f.candles ? candles(f.candles) : "", rows(["RSI 14", f.rsi.toFixed(1)], ["EMA 50", f.ema ? price(f.ema) : "—"], ["ATR 14", price(f.atr)], ["VWAP 24h", f.vwap ? price(f.vwap) : "—"], ["البعد عن EMA", pct(f.fromEma, 2)], f.shapes && ["أشكال الشارت", f.shapes.map(id => SHAPE[id]).join("، ") || "لا شيء"])); return x; })] : [el("p", "تظهر القراءات مع أول دورة.")]),
        liquidity: d => (d.facts.length ? d.facts.map(f => { const x = el("details"); x.open = true; x.append(el("summary", d.names[f.symbol]), rows(["حجم 24 ساعة", `$${Math.round(f.volume / 1e6).toLocaleString("en-US")}M`], ["الفارق", pct(f.spread, 3)], ["الحد الأقصى للفارق", pct(d.rules.maxSpread, 2)])); return x; }) : [el("p", "تظهر السيولة مع أول دورة.")]),
        core: d => [d.running ? el("p", `بدأت الدورة ${when(d.running.started)}. ينتظر جواب النموذج.`) : "", !d.model ? el("p", "لا يوجد نموذج ذكاء اصطناعي متاح الآن، فلا يصدر اقتراح.") : "", d.completed ? el("p", d.completed.proposal?.why ?? d.completed.reason) : el("p", "لم تكتمل أي دورة بعد."), d.completed?.proposal?.against ? rows(["ما قد يُفشلها", d.completed.proposal.against]) : "", el("h4", "أوامره للوكلاء"), orders(d), rows(["موعد الدورات", `كل ${d.everyHours} ساعات`])],
        strategy: d => (d.completed?.proposal?.action === "buy" ? [plan(d.completed.proposal), el("p", d.completed.proposal.why), ...odds(d.completed.proposal.odds)] : [el("p", d.completed ? d.completed.reason : "لا اقتراح بعد.")]),
        risk: d => (d.completed?.checks.length ? [checkList(d.completed.checks)] : [el("p", "لا يوجد اقتراح شراء لفحصه في آخر دورة."), rows(["مخاطرة الصفقة", pct(d.rules.risk)], ["أقصى تعرّض", pct(d.rules.exposure, 0)], ["أقصى مراكز", String(d.rules.maxOpen)], ["حد هبوط اليوم", pct(d.rules.dayLoss)])]),
        ledger: d => [d.open.length ? positions(d.open) : el("p", "لا مراكز مفتوحة."), rows(["رسوم كل تنفيذ", pct(d.rules.fee, 2)], ["انزلاق محسوب", pct(d.rules.slip, 2)], ["رسوم حتى الآن", usd(d.account.fees)])],
        monitor: d => [badge(REVIEW[d.review.verdict]), rows(["توازن السجل", d.review.balanced ? "متوازن" : "فيه خلل"], ["متوسط الصفقة بعد الرسوم", d.review.average === null ? "لا صفقات مغلقة" : usd(d.review.average, true)], ["أكبر هبوط", pct(d.review.drop)], d.review.needed && ["صفقات باقية قبل الحكم", String(d.review.needed)])]
    };
    function positions(list) { const box = el("div", null, "cr-list"); box.append(...list.map(t => { const a = el("article"), head = el("header"), gain = num(usd(t.pnl, true)); gain.dataset.sign = t.pnl >= 0 ? "up" : "down"; head.append(el("b", data.names[t.symbol].includes(coin(t.symbol)) ? data.names[t.symbol] : `${data.names[t.symbol]} · ${coin(t.symbol)}`), gain); a.append(head, rows(["الدخول", price(t.entry)], ["السعر الآن", price(t.price)], ["الوقف", price(t.stop)], ["الهدف", price(t.target)], ["المبلغ", usd(t.paid)], ["فُتحت", when(t.opened)])); return a; })); return box; }
    function select(id, move = true) {
        chosen = id; const panel = $("cr-panel"); for (const b of document.querySelectorAll("#cr-cells button")) b.setAttribute("aria-pressed", String(b.dataset.id === id)); $("cr-back").hidden = !id;
        const show = id ?? "core"; $("cr-panel-name").textContent = NAMES[show]; $("cr-panel-state").replaceChildren(cells[show] ? badge([cells[show].tone, cells[show].text]) : "");
        const open = new Set([...panel.querySelectorAll("details[open] > summary")].map(s => s.textContent)), same = panel.dataset.id === show;
        $("cr-panel-body").replaceChildren(...(data ? [...PANEL[show](data), skills(show)] : []).filter(Boolean)); if (same) for (const d of panel.querySelectorAll("details")) d.open = open.has(d.firstChild.textContent); panel.dataset.id = show;
        if (move) window.commandScene?.focus(id);
    }
    function curve(points, start) {
        const box = $("cr-curve"); if (points.length < 2) return box.replaceChildren(el("p", "يظهر المنحنى بعد تحديثين للحساب."));
        const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), v = points.map(p => p.equity), lo = Math.min(...v, start), hi = Math.max(...v, start), y = n => 110 - (n - lo) / (hi - lo || 1) * 100, t0 = points[0].time, span = points.at(-1).time - t0 || 1;
        svg.setAttribute("viewBox", "0 0 600 120"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", `قيمة الحساب الورقي من ${usd(v[0])} إلى ${usd(v.at(-1))}`);
        for (const [pts, stroke, dash] of [[`0,${y(start)} 600,${y(start)}`, "#7f92c4", "4 5"], [points.map(p => `${((p.time - t0) / span * 600).toFixed(1)},${y(p.equity).toFixed(1)}`).join(" "), "#5b9bff", ""]]) { const n = document.createElementNS(NS, "polyline"); for (const [k, a] of Object.entries({ points: pts, stroke, fill: "none", "stroke-width": 2, "stroke-dasharray": dash, "vector-effect": "non-scaling-stroke" })) n.setAttribute(k, a); svg.append(n); }
        const foot = el("p", null, "cr-axis"); foot.append(el("span", when(t0)), el("span", when(points.at(-1).time))); svg.setAttribute("direction", "ltr"); box.replaceChildren(svg, foot);
    }
    // The price tape: a row flashes only when its price really changed since the last answer.
    const seen = {};
    function tape(d) {
        $("cr-tape").replaceChildren(...d.quotes.map(q => { const li = el("li"), old = seen[q.symbol], move = num(pct(q.change, 2)); move.dataset.sign = q.change >= 0 ? "up" : "down"; if (old && old !== q.bid) li.dataset.move = q.bid > old ? "up" : "down"; seen[q.symbol] = q.bid; li.append(el("b", coin(q.symbol)), num(price(q.bid)), move); return li; }));
    }
    function beat() { if (!data) return; const age = data.feed.ok ? Math.max(0, Math.round((Date.now() - received + data.now - data.feed.ok) / 1000)) : null; $("cr-beat").textContent = age === null ? "" : age < 100 ? `آخر تحديث قبل ${age} ثانية. تتحدث الأسعار كل دقيقة.` : `آخر تحديث قبل ${Math.round(age / 60)} دقيقة.`; }
    setInterval(beat, 1000);
    function render(d) {
        data = d; received = Date.now(); tape(d); beat(); ({ cells, path } = readCells(d)); const a = d.account, c = d.completed;
        $("cr-feed").replaceChildren(badge(FEED[d.feed.status]), d.halted ? badge(["stop", "الصفقات الجديدة موقوفة"]) : ""); $("cr-halt").textContent = d.halted ? "استأنف الصفقات الجديدة" : "أوقف الصفقات الجديدة"; $("cr-halt").setAttribute("aria-pressed", String(d.halted)); $("cr-run").hidden = d.halted; $("cr-alert").hidden = ["live", "waiting"].includes(d.feed.status);
        $("cr-alert").textContent = d.feed.status === "off" ? "لتشغيل الغرفة اضبط NEXUS_MARKET_DATA_ENABLED=true في Railway." : `${FEED[d.feed.status][1]}. آخر أسعار وصلت: ${when(d.feed.ok)}. لا تُفتح صفقة جديدة حتى تعود، والسجل محفوظ.` + (d.feed.detail === "HTTP 403" || d.feed.detail === "HTTP 451" ? ` رفضت OKX الاتصال من منطقة الخادم (${d.feed.detail}). انقل خدمة Railway إلى منطقة أخرى.` : d.feed.detail ? ` السبب: ${d.feed.detail === "timeout" ? "انتهت مهلة الاتصال بـOKX" : d.feed.detail}.` : "");
        const card = (name, value, note, tone) => { const x = el("div", null, "cr-kpi"); if (tone) x.dataset.tone = tone; const b = el("b"); b.append(value); x.append(el("span", name), b, el("small", note)); return x; };
        $("cr-kpis").replaceChildren(card("آخر دورة مكتملة", c ? badge(OUTCOME[c.outcome]) : "لا توجد بعد", c ? when(c.finished) : `دورة كل ${d.everyHours} ساعات`),
            card("قيمة الحساب الورقي", num(usd(a.equity)), "بدأ بـ\u2066" + usd(a.start) + "\u2069 وهمية"), card("ربح محقق بعد الرسوم", num(usd(a.realized, true)), "من الصفقات المغلقة فقط"), card("ربح غير محقق", num(usd(a.unrealized, true)), d.feed.status === "live" ? "من المراكز المفتوحة" : "بآخر سعر معروف"),
            card("المراكز", num(`${d.open.length} / ${a.closed}`), "مفتوحة / مغلقة"), ...(a.winRate === null ? [] : [card("نسبة الفوز", num(pct(a.winRate, 0)), `الصفقات المغلقة: ${a.closed}`)]), card("آخر مراجعة", d.feed.ok ? badge(REVIEW[d.review.verdict]) : "لم تبدأ", d.feed.ok ? when(d.review.time) : ""));
        $("cr-cells").replaceChildren(...ORDER.map(id => { const b = el("button"); b.type = "button"; b.dataset.id = id; b.dataset.tone = cells[id].tone; const i = el("i", ICON[cells[id].tone]); i.setAttribute("aria-hidden", "true"); b.append(i, el("b", NAMES[id]), el("span", cells[id].text)); b.onclick = () => { select(id); if (matchMedia("(max-width:60rem)").matches) document.querySelector(".cr-room").scrollIntoView({ block: "start" }); }; return b; }));
        const box = $("cr-decision"), p = c?.proposal; box.dataset.tone = c ? OUTCOME[c.outcome][0] : "wait";
        box.replaceChildren(...(c ? [badge(OUTCOME[c.outcome]), el("h3", p?.action === "buy" ? `اقتراح شراء ${data.names[p.symbol]}` : OUTCOME[c.outcome][1]), el("p", c.outcome === "rejected" ? `رُفض الاقتراح: ${c.reason}.` : c.reason), ...(p?.action === "buy" ? [plan(p), rows(["مصدر الإشارة", "أسعار OKX العامة، ساعة"], ["وقت الإشارة", when(c.proposed)], ["الاستراتيجية", "اقتراح نموذج المدير التنفيذي"], ["سبب الاقتراح", p.why])] : []), ...(c.checks.length ? [Object.assign(el("button", "افتح فحوص المخاطر"), { type: "button", onclick: () => { select("risk"); $("cr-panel").scrollIntoView({ block: "nearest" }); } })] : [])] : [el("h3", "لا قرار بعد"), el("p", "يظهر هنا أول قرار مع سببه بعد اكتمال أول دورة.")]));
        $("cr-open").replaceChildren(d.open.length ? positions(d.open) : el("p", "لا مراكز مفتوحة الآن."));
        $("cr-closed").replaceChildren(...(d.closed.length ? d.closed.map(t => { const li = el("li"), g = num(usd(t.pnl, true)); g.dataset.sign = t.pnl >= 0 ? "up" : "down"; li.append(el("b", coin(t.symbol)), el("span", ENDED[t.ended]), el("span", when(t.closed)), g); return li; }) : [el("li", "لا صفقات مغلقة بعد.")]));
        $("cr-log").replaceChildren(...(d.decisions.length ? d.decisions.map(x => { const li = el("li"); li.append(badge(OUTCOME[x.outcome]), el("span", when(x.finished)), el("p", (x.proposal?.symbol ? coin(x.proposal.symbol) + ": " : "") + x.reason)); return li; }) : [el("li", "لا قرارات بعد.")]));
        const SOL = { no_source: ["wait", "مسجّلة، وتنتظر ربط مصدر البيانات"], unavailable: ["stop", "تعذّرت قراءتها الآن"], connected: ["pass", "متصل"], invalid: ["stop", "عنوان غير صحيح"] };
        $("cr-solana").replaceChildren(...(d.solana.length ? d.solana.map(w => { const a2 = el("article"); a2.append(badge(SOL[w.status]), rows(["العنوان", `${w.address.slice(0, 6)}…${w.address.slice(-6)}`], w.status === "connected" && ["الرصيد", `${w.sol} SOL`], w.status === "connected" && ["آخر معاملة", when(w.transactions[0]?.time)])); return a2; }) : [el("p", "لا محفظة Solana مسجّلة في سجل محافظ المالك.")]));
        curve(d.curve, a.start); select(chosen, false); window.commandScene?.update(d, cells, path); window.commandLabUI?.levels(d);
    }
    async function refresh() {
        const current = session; clearTimeout(timer);
        try { if (!document.hidden && !$("command-room").hidden || !data) { const d = await request("academy/command-room"); if (current !== session) return; if (!data || data.latest?.id !== d.latest?.id) $("cr-status").textContent = ""; render(d); } }
        catch (error) { if (current !== session) return; $("cr-status").textContent = error.message; }
        if (current !== session) return;
        if (!document.hidden && !$("command-room").hidden && $("cr-mt5-read").open) refreshMt5();
        if (!document.hidden && !$("command-room").hidden && $("cr-demo-execution").open) updateDemo();
        timer = setTimeout(refresh, 15_000);
    }
    $("cr-mt5-read").ontoggle = () => { if ($("cr-mt5-read").open) refreshMt5(); };
    $("cr-mt5-check").onclick = () => refreshMt5(true);
    function renderStudy(study) {
        const box = $("cr-study");
        box.replaceChildren();
        if (!study) return box.append(el("p", "بانتظار شموع مغلقة وسعر حديث ضمن حدود المخاطر."));
        if (study.blocked === "history") return box.append(el("p", "يلزم 80 شمعة متتالية على رأس الساعة. المتاح " + study.bars));
        const direction = s => s === null ? "ينقص الحجم" : s > 0 ? "صاعد" : s < 0 ? "هابط" : "محايد";
        const regime = { up:"اتجاه صاعد", down:"اتجاه هابط", range:"نطاق عرضي", blocked:"حركة شاذة" };
        const verdict = study.blocked === "spread" ? "توقف بسبب اتساع الفارق" : study.blocked ? "توقف بسبب حركة شاذة"
            : !study.decision ? "انتظار لغياب التوافق" : direction(study.decision);
        box.append(el("strong", regime[study.regime] + " · " + verdict),
            el("p", study.bars + " شمعة ساعة · فارق السعر " + pct(study.spread, 3)));
        if (study.distance != null) box.append(el("p", "مسافة الوقف النظرية " + price(study.distance) +
            " من وحدات السعر · سقف التعرّض الافتراضي " + pct(study.fraction)));
        const list = el("ul", null, "cr-study-grid");
        for (const r of study.ranking) {
            const item = el("li");
            item.append(el("strong", r.name), el("span", study.blocked ? "متوقف" : direction(r.signal)),
                el("small", r.sample + " تجربة · " + (r.average == null ? "عينة محدودة" : "متوسط " + pct(r.average, 3))));
            list.append(item);
        }
        if (study.selectedPeriod) box.append(el("p", "فترة الاختراق المختارة من النتائج السابقة · " + study.selectedPeriod + " ساعة"));
        box.append(list, el("p", study.drawdown95 == null ? "تحتاج محاكاة التراجع إلى 20 نتيجة للتصويت."
            : "المئين 95 لأقصى تراجع في 500 مسار معاد أخذ عيناتها " + pct(study.drawdown95, 2)),
            el("p", "الاختبار يتقدّم زمنيًا. الدخول عند الافتتاح التالي، والخروج عند الوقف أو إغلاق الساعة. التكلفة المفترضة " +
                pct(study.cost, 2) + " ذهابًا وإيابًا. المتوسط من رأس المال الافتراضي لكل تجربة بعد التكلفة، ويظهر من 12 تجربة. لا تمثّل النتائج أداء حسابك."));
        for (const [key, value] of Object.entries(study.values)) box.append(el("p", key + " · " + price(value)));
        if (study.unavailable.length) box.append(el("p", "بانتظار مصدر بيانات · " + study.unavailable.join(" · ")));
    }
    async function refreshMt5(manual = false) {
        const current = session, button = $("cr-mt5-check"), status = $("cr-mt5-status");
        if (button.disabled) return;
        button.disabled = true;
        if (manual) status.textContent = "جارٍ فحص اتصال MT5…";
        try {
            const result = await request("academy/mt5-status");
            if (current !== session) return;
            const labels = {
                disabled: "تحقق من اسم خادم MT5 ورقم الحساب ورمز القراءة في Railway.",
                waiting: "بانتظار أول إشارة من إضافة MT5.",
                stale: "توقفت الإشارات من MT5. تحقق من تشغيل المنصة والإضافة.",
                broker_disconnected: "الإضافة ترسل حالتها، لكن MT5 لا يبلغ عن اتصال بالوسيط.",
                connected: "تصل إشارات من الإضافة وMT5 يبلغ عن اتصال بالوسيط."
            };
            renderStudy(result.research);
            $("cr-mt5-history").replaceChildren(...(result.history || []).map(h =>
                el("li", `${when(h.bar * 1000)} · RSI ${h.rsi.toFixed(1)} · ATR ${h.atr.toPrecision(4)}`)));
            const modes = { real: "حساب حقيقي", demo: "حساب تجريبي", contest: "حساب مسابقة" };
            status.textContent = labels[result.status] + (result.receivedAt
                ? ` ${result.server} · ${modes[result.accountMode]} · ${result.symbol} · آخر إشارة: ${when(result.receivedAt)}` : "");
            if (result.status === "connected") {
                const { quote, risk, analysis: a } = result;
                status.textContent += quote ? ` · طلب / عرض البيع: ${quote.bid} / ${quote.ask} · ${when(quote.time * 1000)}` : " · لا يوجد سعر حديث";
                status.textContent += ` · انخفاض حقوق الحساب منذ أول قراءة اليوم UTC: ${risk.lossPct.toFixed(2)}%`;
                if (risk.halted) status.textContent += " · توقف التحليل بسبب حد الخسارة اليومي";
                else if (a) {
                    const direction = n => n === 1 ? "صاعد" : n === -1 ? "هابط" : "محايد";
                    status.textContent += ` · افتتاح آخر شمعة مغلقة ${when(result.barTime * 1000)} · دونشيان 20: ${direction(a.channel)} · عودة بولينجر: ${direction(a.reentry)} · استئناف الاتجاه: ${direction(a.pullback)}`;
                    const names = [a.breakout && "اختراق", a.cross && "تقاطع", a.bounce && "ارتداد"].filter(Boolean);
                    status.textContent += ` · H1 · RSI ${a.rsi.toFixed(1)} · ATR ${a.atr.toPrecision(4)} · ${names.join("، ") || (a.cross === null ? "لا اختراق ولا ارتداد" : "لا إشارة من القواعد الثلاث الأساسية")}`;
                    if (a.cross === null) status.textContent += " · التقاطع غير محسوب: يحتاج 200 شمعة ساعة على الأقل. حدّث الموصل إلى الإصدار 1.21";
                } else status.textContent += " · بانتظار سعر حديث و100 شمعة ساعة مغلقة على الأقل";
            }
        } catch (error) {
            if (current === session) { $("cr-study").replaceChildren(); status.textContent = error.message; }
        } finally {
            button.disabled = false;
        }
    };
    const RULE_NAMES = { agent: "الزخم بقرار الوكيل", momentum: "الزخم بلا وكيل", channel: "دونشيان 20", reentry: "عودة بولينجر", pullback: "استئناف الاتجاه",
        breakout: "اختراق 48 شمعة", cross: "تقاطع المتوسطين", bounce: "ارتداد RSI", video: "قاعدة الفيديو" };
    const CHECK_TEXT = { days: c => `مدة الاختبار ${Math.floor(c.value)} من ${c.need} يومًا`, trades: c => `الصفقات المغلقة ${c.value} من ${c.need}`,
        net: c => `الربح الصافي بعد التكاليف ${c.value.toFixed(2)}`,
        drawdown: c => c.value === null ? "أكبر تراجع: بانتظار الرصيد" : `أكبر تراجع ${pct(c.value, 1)} والحد ${pct(c.need, 0)}`,
        unknown: c => `أوامر مجهولة النتيجة ${c.value}` };
    function renderTest(accounts) {
        const box = $("cr-demo-report");
        box.replaceChildren();
        for (const account of accounts) {
            const real = account.mode === "live";
            box.append(el("h4", (real ? "حساب حقيقي · " : "حساب تجريبي · ") + account.server));
            if (real) { box.append(el("p", account.locked ? "مقفل حتى ينجح الحساب التجريبي لدى الوسيط نفسه." : "مفتوح: نجح الحساب التجريبي لدى الوسيط نفسه.")); continue; }
            const checks = el("ul");
            for (const check of account.readiness.checks) checks.append(el("li", (check.pass ? "تحقق · " : "لم يتحقق · ") + CHECK_TEXT[check.id](check)));
            box.append(el("p", account.readiness.ready ? "اجتاز شروط الجاهزية." : "لم يجتز شروط الجاهزية بعد."), checks);
            const rules = el("ul");
            for (const row of [...account.strategies].sort((a, b) => b.averageR - a.averageR)) {
                rules.append(el("li", `${RULE_NAMES[row.strategy]} · ${row.symbol} · ${row.trades} صفقة وهمية · رابحة ${pct(row.winRate, 0)} · متوسط ${row.averageR.toFixed(3)} من المخاطرة`));
            }
            box.append(el("p", account.strategies.length ? "مقارنة الاستراتيجيات بعد السبريد ودون العمولة والانزلاق. لا تكفي أقل من 100 صفقة للحكم." : "لا توجد صفقات وهمية مغلقة بعد."), rules);
        }
    }
    let demoBusy = false, demoHalted = true;
    async function updateDemo(action) {
        if (demoBusy) return;
        demoBusy = true;
        const current = session;
        const status = $("cr-demo-status"), controls = $("cr-demo-controls");
        try {
            if (action) await action();
            const state = await request("execution/status");
            if (session !== current) return;
            demoHalted = state.halted ?? true;
            controls.hidden = !state.enabled;
            $("cr-demo-order").hidden = state.mode !== "demo" || state.automatic === true;
            const mode = state.automatic ? "التجريبي التلقائي" : "التجريبي";
            status.textContent = !state.enabled ? "جسر تنفيذ MT5 غير مفعّل على الخادم."
                : (state.accounts ?? [state]).some(item => item.reconciliationRequired) ? "أُرسل أمر ولم يصل تأكيده. تحقّق من سجل MT5 قبل إرسال أمر جديد."
                : demoHalted ? `التنفيذ ${mode} متوقف.` : `التنفيذ ${mode} يعمل.`;
            $("cr-demo-halt").textContent = demoHalted ? "استئناف التنفيذ" : "إيقاف التنفيذ";
            renderTest(state.accounts ?? []);
            if (!state.enabled) return;
            const queue = await request("execution/orders");
            if (session !== current) return;
            const labels = { pending_approval:"بانتظار الاعتماد", approved:"معتمد", dispatched:"بانتظار تأكيد الوسيط",
                filled:"منفّذ", failed:"مرفوض", rejected:"رُفض", cancelled:"أُلغي", expired:"منتهي" };
            const orders = (queue.accounts ?? [queue]).flatMap(account => account.orders.map(order => ({ ...order, server: account.server })))
                .sort((a, b) => b.created_at.localeCompare(a.created_at));
            $("cr-demo-orders").replaceChildren(...orders.slice(0, 10).map(order => {
                const row = el("li", `${order.server ? order.server + " · " : ""}${order.symbol} · ${order.side === "buy" ? "شراء" : "بيع"} · ${order.volume} لوت · وقف ${order.stop_loss} · ${labels[order.status]}`);
                if (order.fill_price > 0 && order.reference_price > 0) {
                    const cost = (order.fill_price / order.reference_price - 1) * (order.side === "buy" ? 1 : -1);
                    row.append(el("small", " · فرق التنفيذ عن المرجع " + pct(cost, 3) + " (الموجب تكلفة)"));
                }
                const actions = order.status === "pending_approval" ? [["approve","اعتمد"],["reject","ارفض"]]
                    : order.status === "approved" ? [["cancel","ألغِ"]] : [];
                for (const [path,label] of actions) {
                    const button = el("button", label);
                    button.type = "button";
                    button.onclick = () => updateDemo(() => request(`execution/orders/${order.id}/${path}`, {body:{}}));
                    row.append(" ", button);
                }
                return row;
            }));
        } catch (error) {
            if (session === current) status.textContent = error.message;
        } finally { demoBusy = false; }
    }
    $("cr-demo-execution").ontoggle = () => {
        if ($("cr-demo-execution").open) updateDemo();
    };
    $("cr-demo-halt").onclick = () => updateDemo(() => request("execution/halt", {body:{halted:!demoHalted}}));
    $("cr-demo-order").onsubmit = event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const body = {side: fields.get("side"), volume:Number(fields.get("volume")),
            referencePrice:Number(fields.get("referencePrice")), stopLoss:Number(fields.get("stopLoss"))};
        if (fields.get("takeProfit")) body.takeProfit = Number(fields.get("takeProfit"));
        updateDemo(() => request("execution/propose", {body}));
    };
    $("cr-run").onclick = async () => { const b = $("cr-run"); b.disabled = true; try { $("cr-status").textContent = (await request("academy/command-room/run", { body: {} })).message; setTimeout(refresh, 4000); } catch (error) { $("cr-status").textContent = error.message; } setTimeout(() => { b.disabled = false; }, 5000); };
    $("cr-halt").onclick = async () => { const b = $("cr-halt"); b.disabled = true; try { const r = await request("academy/command-room/halt", { body: { halted: !data.halted } }); await refresh(); $("cr-status").textContent = r.message; } catch (error) { $("cr-status").textContent = error.message; } b.disabled = false; };
    $("cr-back").onclick = () => select(null);
    return { start() { session++; refresh(); }, select, get state() { return data && { data, cells, path }; }, NAMES, ORDER,
        clear() { session++; clearTimeout(timer); data = null; chosen = null; for (const id of ["cr-tape", "cr-beat", "cr-kpis", "cr-cells", "cr-decision", "cr-open", "cr-closed", "cr-log", "cr-solana", "cr-curve", "cr-panel-body", "cr-panel-state", "cr-feed", "cr-mt5-status", "cr-mt5-history", "cr-study", "cr-demo-status", "cr-demo-orders", "cr-demo-report"]) $(id).replaceChildren(); $("cr-demo-controls").hidden = true; $("cr-status").textContent = $("cr-alert").textContent = ""; $("cr-alert").hidden = true; window.commandScene?.clear(); } };
})();
