import { createTradingFloor, AGENTS, SIGNALS } from "./floor3d.js";

const { t, locale } = window.AcademyText;
const E = window.AcademyEngine, D = window.AcademyDesk;
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
const num = (v, d = 2) => (v == null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(v));
const pct = (v, d = 1) => (v == null ? "—" : num(v * 100, d) + t("٪"));
const signed = (v, d = 2) => "\u2066" + (v > 0 ? "+" : "") + num(v, d) + "\u2069";
const inR = (v, d = 2) => "\u2066" + (v > 0 ? "+" : "") + num(v, d) + "R\u2069";
// Browser storage is a convenience: the page works without it.
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } } };

let token = store.get("academy-token"), overview = null;
/* Where the visitor came from: one word from the link (?from=tiktok), kept for this tab only and sent with no other detail */
const from = (() => { const word = /^[a-z]{1,12}$/.exec(new URLSearchParams(location.search).get("from") ?? "")?.[0]; try { if (word) sessionStorage.setItem("academy-from", word); return word ?? sessionStorage.getItem("academy-from") ?? "direct"; } catch { return word ?? "direct"; } })();
const firstVisit = () => { try { if (sessionStorage.getItem("academy-seen")) return ""; sessionStorage.setItem("academy-seen", "1"); } catch { /* counted again */ } return "&visit=1"; };
async function api(path, body) {
    if (window.ACADEMY_PREVIEW) return window.ACADEMY_PREVIEW(path, body);
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch("/api/academy/" + path, { method: body ? "POST" : "GET", headers, cache: "no-store", body: body && JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.message && /[\u0600-\u06ff]/.test(data.message) ? t(data.message) : t("تعذّر الاتصال الآن. حاول بعد قليل.")), { status: response.status });
    return data;
}

/* The brain's readings, in words */
const NAMES = { trend: t("الاتجاه"), momentum: t("الزخم"), structure: t("البنية"), volume: t("الحجم"), volatility: t("التقلب"), risk: t("المخاطرة") };
const DIRECTION = { up: t("صاعد"), down: t("هابط"), flat: t("غير محسوم") }, LEVEL = { high: t("مرتفع"), normal: t("معتاد"), low: t("منخفض") };
const stateName = l => (l.id === "structure" && l.state !== "flat" ? (l.state === "up" ? t("صاعدة") : t("هابطة")) : l.id === "structure" ? t("مختلطة") : l.id === "risk" ? { high: t("مرتفعة"), normal: t("معتادة"), low: t("منخفضة") }[l.state] : l.kind === "level" ? LEVEL[l.state] : l.id === "volume" ? { up: t("مع الصعود"), down: t("مع الهبوط"), flat: t("متوازن") }[l.state] : DIRECTION[l.state]);
const EXPLAIN = {
    trend: { up: t("متوسط 20 شمعة فوق متوسط 50، والسعر قريب منهما أو أعلى. الأسعار الأخيرة أعلى من الأقدم. تذكّر أن المتوسط يصف الماضي ويتأخر دائمًا."), down: t("متوسط 20 شمعة تحت متوسط 50. الأسعار الأخيرة أدنى من الأقدم. هذا وصف لما حدث، وليس حكمًا على الشمعة التالية."), flat: t("المتوسطان متقاربان. السوق بلا اتجاه واضح، وهنا تكثر الإشارات الكاذبة.") },
    momentum: { up: t("المكاسب الأخيرة تغلب الخسائر. الزخم القوي قد يستمر، فلا تفسّر ارتفاع RSI وحده بأنه انعكاس."), down: t("الخسائر الأخيرة تغلب المكاسب. انخفاض RSI يصف ضغطًا سابقًا، ولا يعني أن السعر صار رخيصًا."), flat: t("القوتان متقاربتان. لا يضيف الزخم دليلًا واضحًا في أي جهة.") },
    structure: { up: t("آخر قمة وآخر قاع مؤكدين أعلى مما قبلهما. هذا تعريف البنية الصاعدة."), down: t("آخر قمة وآخر قاع مؤكدين أدنى مما قبلهما. هذا تعريف البنية الهابطة."), flat: t("القمم والقيعان لا تتفق على جهة. عدم الوضوح معلومة أيضًا، وقد يكون الانتظار أصدق قراءة.") },
    volume: { up: t("أغلب حجم آخر 20 شمعة كان في شموع أغلقت على ارتفاع. الحجم يدعم الحركة السابقة ولا يضمن استمرارها."), down: t("أغلب حجم آخر 20 شمعة كان في شموع أغلقت على انخفاض."), flat: t("الحجم موزّع بين الصعود والهبوط، فلا يرجّح جهة.") },
    volatility: { high: t("الشموع أوسع من معظم تاريخ هذه السلسلة. إن بقيت المخاطرة ثابتة فحجم الصفقة يجب أن يصغر."), normal: t("مدى الحركة ضمن المعتاد. استخدم ATR لتعرف أي حركة هي ضجيج عادي."), low: t("السوق أهدأ من معتاده. الهدوء لا يدوم، فلا تكبّر الحجم لمجرد أن الشموع صغيرة.") },
    risk: { high: t("التقلب مرتفع أو السعر بعيد عن قمته الأخيرة. ابدأ بسؤال: كم أخسر إن أخطأت؟"), normal: t("المخاطرة ضمن المعتاد، ويبقى تحديد مبلغ الخسارة قبل الدخول أول خطوة."), low: t("التقلب منخفض والسعر قريب من قمته الأخيرة. المخاطرة المنخفضة اليوم قد ترتفع غدًا.") }
};
const FACTS = {
    trend: (f, r) => [[t("متوسط 20"), num(f.ema20)], [t("متوسط 50"), num(f.ema50)], [t("آخر إغلاق"), num(r.price)]],
    momentum: f => [["RSI (14)", num(f.rsi, 1)], [t("مدرج MACD"), signed(f.macd)]],
    structure: f => [[t("أقرب قمة فوق السعر"), num(f.resistance)], [t("أقرب قاع تحت السعر"), num(f.support)]],
    volume: f => [[t("حصة الشموع الصاعدة من الحجم"), pct(f.upShare, 0)]],
    volatility: f => [[t("ATR من السعر"), pct(f.atrPercent)], [t("أعلى من"), pct(f.rank, 0) + t(" من الشموع السابقة")]],
    risk: f => [[t("البعد عن أعلى إغلاق في 120 شمعة"), pct(f.drawdown)]]
};

let floor = null, professor = null, reading = null, candles = [], chosen = "trend", seed = 2, simulated = true;

/* Speech */
let typing;
function say(text) {
    clearInterval(typing);
    const out = $("speech"), quick = matchMedia("(prefers-reduced-motion: reduce)").matches;
    out.textContent = text;
    window.speechSynthesis?.cancel();
    if (quick || $("stage").dataset.mode !== "professor") return;
    professor?.speak(true);
    typing = setTimeout(() => professor?.speak(false), Math.min(9000, text.length * 55));
}
function voice() { return window.speechSynthesis?.getVoices().find(v => v.lang.startsWith(window.AcademyText.lang)); }
function offerVoice() { $("listen").hidden = !voice(); }
window.speechSynthesis?.addEventListener?.("voiceschanged", offerVoice);
$("listen").onclick = () => {
    const speech = new SpeechSynthesisUtterance($("speech").textContent);
    speech.voice = voice(); speech.lang = speech.voice?.lang ?? window.AcademyText.lang; speech.rate = 0.95;
    speech.onstart = () => { clearTimeout(typing); professor?.speak(true); };
    speech.onend = speech.onerror = () => professor?.speak(false);
    speechSynthesis.cancel(); speechSynthesis.speak(speech);
};

/* Charts (SVG, left to right) */
const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs, parent) => { const node = document.createElementNS(NS, tag); for (const k in attrs) node.setAttribute(k, attrs[k]); parent?.append(node); return node; };
function drawChart(box, list, { ema20, ema50, levels = [], scale = list, slots = list.length, marks = [], label = c => (typeof c.time === "string" ? c.time.slice(0, 10) : t("شمعة ") + (c.time + 1)) } = {}) {
    box.replaceChildren();
    const W = box.clientWidth, H = box.clientHeight || 400;
    if (W < 50) return;
    const style = getComputedStyle(box), w = W - parseFloat(style.paddingLeft) * 2, h = H - parseFloat(style.paddingTop) * 2;
    const root = svg("svg", { viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": t("رسم شموع") }, box);
    const right = 62, top = 8, bottom = 24, plot = w - right;
    const values = [...scale.flatMap(c => [c.high, c.low]), ...levels.map(l => l.price)];
    const hi = Math.max(...values), lo = Math.min(...values), y = v => top + (hi - v) / (hi - lo || 1) * (h - top - bottom), step = plot / slots, x = i => (i + 0.5) * step;
    for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4; svg("line", { x1: 0, x2: plot, y1: y(v), y2: y(v), stroke: "#54412f", "stroke-width": 0.6 }, root); svg("text", { x: plot + 8, y: y(v) + 4 }, root).textContent = num(v, v > 1000 ? 0 : 2); }
    const bw = Math.max(1.5, Math.min(9, step - 2));
    list.forEach((c, i) => {
        const up = c.close >= c.open, color = up ? "#c4942b" : "#b8402f", a = y(Math.max(c.open, c.close)), b = Math.max(1.5, y(Math.min(c.open, c.close)) - a);
        svg("line", { x1: x(i), x2: x(i), y1: y(c.high), y2: y(c.low), stroke: color, "stroke-width": 1.2 }, root);
        svg("rect", { x: x(i) - bw / 2, y: a, width: bw, height: b, fill: up ? "#1d1610" : color, stroke: color, "stroke-width": 1.4, rx: 1 }, root);
    });
    for (const [line, attrs] of [[ema50, { stroke: "#a8927a", "stroke-dasharray": "5 4" }], [ema20, { stroke: "#f4e6cc" }]]) {
        if (!line) continue;
        const d = line.map((v, i) => (v == null || v > hi || v < lo ? null : `${x(i)},${y(v)}`)).reduce((path, p, i, all) => path + (p ? (i && all[i - 1] ? "L" : "M") + p : ""), "");
        svg("path", { d, fill: "none", "stroke-width": 2, ...attrs }, root);
    }
    for (const l of levels) { svg("line", { x1: 0, x2: plot, y1: y(l.price), y2: y(l.price), stroke: l.color, "stroke-width": 1.5, "stroke-dasharray": l.dash ?? "none" }, root); const mark = svg("text", { x: 6, y: y(l.price) - 5, style: "fill:#f8efe1;font-size:13px" }, root); mark.textContent = l.name; }
    for (const m of marks) { const c = list[m.at], near = m.at / slots; if (!c) continue; svg("circle", { cx: x(m.at), cy: Math.max(4, y(c.high) - 9), r: 3.5, fill: "#e6bd6c" }, root); if (m.name) svg("text", { x: x(m.at), y: Math.max(14, y(c.high) - 18), "text-anchor": near < 0.2 ? "start" : near > 0.8 ? "end" : "middle", style: "fill:#f8efe1;font-size:14px;font-weight:700" }, root).textContent = m.name; }
    svg("text", { x: 0, y: h - 5 }, root).textContent = label(list[0]);
    svg("text", { x: plot, y: h - 5, "text-anchor": "end" }, root).textContent = label(list.at(-1));
    const cross = svg("line", { y1: top, y2: h - bottom, stroke: "#f8efe1", "stroke-width": 0.8, visibility: "hidden" }, root), tip = el("div", null, "tip"); tip.hidden = true; box.append(tip);
    root.onpointermove = event => {
        const i = Math.floor((event.clientX - root.getBoundingClientRect().left) / step), c = list[i];
        tip.hidden = !c; cross.setAttribute("visibility", c ? "visible" : "hidden"); if (!c) return;
        cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); tip.dir = "rtl";
        tip.textContent = t`${label(c)} · افتتاح ${num(c.open)} · أعلى ${num(c.high)} · أدنى ${num(c.low)} · إغلاق ${num(c.close)}`;
    };
    root.onpointerleave = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); };
}

/* Reading */
function renderLobes() {
    $("lobes").replaceChildren(...reading.lobes.map(l => {
        const b = el("button"); b.type = "button"; b.setAttribute("aria-pressed", String(l.id === chosen));
        const meter = el("span", null, "meter" + (l.kind === "direction" ? " mid" : "")), fill = el("i");
        if (l.kind === "direction") { fill.style.left = (l.score < 0 ? 50 + l.score / 2 : 50) + "%"; fill.style.width = Math.abs(l.score) / 2 + "%"; } else { fill.style.left = 0; fill.style.width = l.score + "%"; }
        meter.append(fill); b.append(el("b", NAMES[l.id]), el("span", stateName(l)), meter);
        b.onclick = () => choose(l.id);
        return b;
    }));
}
function choose(id, speak = true) {
    chosen = id;
    const lobe = reading.lobes.find(l => l.id === id), text = EXPLAIN[id][lobe.state];
    renderLobes(); professor?.select(id); floor?.redraw();
    $("lobe-title").textContent = NAMES[id] + ": " + stateName(lobe);
    $("lobe-text").textContent = text;
    $("lobe-facts").replaceChildren(...FACTS[id](lobe.facts, reading).map(([k, v]) => { const row = el("div"); row.append(el("dt", k), el("dd", v)); return row; }));
    if (speak) say(NAMES[id] + ": " + stateName(lobe) + ". " + text);
}
function renderChart() {
    const view = innerWidth < 700 ? 50 : 90;
    drawChart($("chart"), candles.slice(-view), { ema20: reading.ema20.slice(-view), ema50: reading.ema50.slice(-view) });
}
function showReading() {
    reading = E.readMarket(candles);
    professor?.setCandles(candles, reading.ema20); professor?.setStrength(reading.lobes);
    stopCandles(); renderChart(); renderSetups(); renderCandles();
    const { similar, baseline, horizon } = reading.history;
    $("past").replaceChildren(...[[t("حالات مشابهة"), similar, "bar now"], [t("كل الفترات"), baseline, "bar"]].map(([name, data, cls]) => {
        const row = el("div", null, cls), head = el("div"), track = el("div", null, "track"), fill = el("i");
        head.append(el("span", `${name} (${data.samples})`), el("span", data.samples ? t`ارتفع في ${pct(data.up, 0)}` : t("لا توجد عينات")));
        fill.style.width = (data.up ?? 0) * 100 + "%"; track.style.display = "block"; track.append(fill); row.append(head, track); return row;
    }));
    $("past-note").textContent = t`بعد ${horizon} شموع، لحالات لها نفس ترتيب المتوسطين وإشارة MACD. ` + (similar.samples < 30 ? t("العينة أصغر من أن تثبت نمطًا. ") : "") + t("قارن العمودين: إن تقاربا فالحالة لا تضيف معلومة.");
    const table = $("candle-table"), head = el("tr");
    for (const name of [t("الشمعة"), t("افتتاح"), t("أعلى"), t("أدنى"), t("إغلاق")]) head.append(el("th", name));
    table.replaceChildren(head, ...candles.slice(-10).reverse().map(c => { const tr = el("tr"); for (const v of [typeof c.time === "string" ? c.time.slice(0, 10) : c.time + 1, num(c.open), num(c.high), num(c.low), num(c.close)]) tr.append(el("td", v)); return tr; }));
    const { lead, votes, of } = reading.agreement;
    choose(chosen, false);
    say(lead === "flat" ? t("قراءاتي الأربع لا تتفق على جهة في هذا الشارت. عدم الوضوح معلومة مهمة. اضغط أي منطقة من عقلي لأشرح دليلها.")
        : t`${votes === of ? t("قراءاتي الأربع كلها تصف") : t`${votes} من ${of} قراءات تصف`} حركة ${lead === "up" ? t("صاعدة") : t("هابطة")} سابقة. هذا وصف لما حدث، وليس توقعًا. اضغط أي منطقة من عقلي لأشرح دليلها.`);
}
/* Candle movement: each candle is drawn as it forms, and its pattern is named only after it closes */
const SEEN = 36;
// Ten sessions later on 468 US stocks: [times seen, share that went the pattern's way, share of all days]. From candle-study.js.
const STUDY = { hammer: [9289, 0.547, 0.558], shooting_star: [9220, 0.439, 0.440], bullish_engulfing: [10907, 0.559, 0.558], bearish_engulfing: [15186, 0.452, 0.440], morning_star: [9505, 0.559, 0.558], evening_star: [9272, 0.448, 0.440], strong_up: [16259, 0.561, 0.558], strong_down: [14690, 0.420, 0.440], inside: [71373, 0.551, 0.558], doji: [62008, 0.558, 0.558] };
const recentPatterns = () => Array.from({ length: SEEN }, (_, i) => candles.length - SEEN + i).map(i => ({ i, found: E.candlePatterns(candles, i) })).filter(x => x.found.length);
let moving = 0;
function renderCandles() {
    const list = recentPatterns().slice(-4).reverse(), ago = i => candles.length - 1 - i;
    $("candle-list").replaceChildren(...(list.length ? list.map(({ i, found }) => { const [name, rule] = D.CANDLES[found[0].id], li = el("li"); li.append(el("b", name), el("span", ago(i) ? t`قبل ${ago(i)} شمعة` : t("آخر شمعة")), el("small", rule)); return li; }) : [el("li", t("لا نمط معروف في الشموع الأخيرة."))]));
    $("candle-study").replaceChildren(...Object.entries(STUDY).map(([id, [seen, after, usual]]) => { const tr = el("tr"); tr.append(el("td", D.CANDLES[id][0]), el("td", { "1": t("صعود"), "-1": t("هبوط"), "0": t("صعود") }[E.PATTERNS[id]]), el("td", num(seen)), el("td", pct(after)), el("td", pct(usual))); return tr; }));
}
function stopCandles() { if (!moving) return; cancelAnimationFrame(moving); moving = 0; $("candle-play").textContent = t("شغّل حركة الشموع"); $("candle-now").textContent = ""; }
function playCandles() {
    if (moving) { stopCandles(); return renderChart(); }
    const list = candles.slice(-SEEN), first = candles.length - SEEN, quick = matchMedia("(prefers-reduced-motion: reduce)").matches, FORM = quick ? 1 : 620, REST = quick ? 700 : 130, NAMED = 1300;
    let k = 0, began = performance.now(), painted = 0, marks = [];
    $("candle-play").textContent = t("أوقف الحركة"); $("candle-now").textContent = "";
    $("chart").scrollIntoView({ block: "nearest", behavior: quick ? "auto" : "smooth" });
    const paint = part => drawChart($("chart"), [...list.slice(0, k), part], { scale: list, slots: SEEN, marks });
    const frame = now => {
        const c = list[k], time = now - began, found = E.candlePatterns(candles, first + k)[0];
        if (time < FORM) {
            // Only four prices are known, so the route between them is an illustration: the near end first, then the far one, then the close.
            const route = c.close >= c.open ? [c.open, c.low, c.high, c.close] : [c.open, c.high, c.low, c.close], leg = Math.min(2, Math.floor(time / FORM * 3)), f = time / FORM * 3 - leg, close = route[leg] + (route[leg + 1] - route[leg]) * f, seen = [...route.slice(0, leg + 1), close];
            if (now - painted > 30) { painted = now; paint({ ...c, close, high: Math.max(...seen), low: Math.min(...seen) }); }
        } else if (marks.done !== k) {
            marks = marks.map(m => ({ at: m.at })); if (found) { marks.push({ at: k, name: D.CANDLES[found.id][0] }); $("candle-now").textContent = D.CANDLES[found.id].join(": "); }
            marks.done = k; paint(c);
        }
        if (time > FORM + (found ? NAMED : REST)) { k++; began = now; if (k === list.length) { moving = 0; stopCandles(); $("candle-play").textContent = t("أعد الحركة"); return; } }
        moving = requestAnimationFrame(frame);
    };
    moving = requestAnimationFrame(frame);
}
$("candle-play").onclick = playCandles;
let loading = 0;
async function load() {
    const symbol = $("symbol").value, current = ++loading;
    simulated = symbol === "training";
    $("interval-label").hidden = simulated; $("another").hidden = !simulated;
    if (simulated) { candles = E.simulate(420, seed); $("source").textContent = t("بيانات تدريب مولّدة بالحاسوب، وليست سعر أصل حقيقي."); return showReading(); }
    $("source").textContent = t("جارٍ جلب الشموع…");
    try {
        const data = await api(`market?symbol=${symbol}&interval=${$("interval").value}`);
        if (current !== loading) return;
        candles = data.candles; $("source").textContent = t`شموع مكتملة من بيانات OKX العامة، آخر إغلاق ${new Date(candles.at(-1).time).toLocaleDateString(locale)}. للتعليم فقط.`;
        showReading();
    } catch (error) { if (current === loading) { $("symbol").value = "training"; await load(); $("source").textContent = error.message + t(" هذه بيانات تدريب مولّدة."); } }
}
$("another").onclick = () => { seed = Math.floor(Math.random() * 1e9); void load(); };
$("symbol").onchange = $("interval").onchange = () => void load();

/* Training simulator */
const FEE = 0.1, START = 10000;
const sim = { balance: START, results: [], quality: [], trade: null, candles: [], at: 0, ended: false };
function newSeries() { sim.candles = E.simulate(520, Math.floor(Math.random() * 1e9)); sim.at = 200; sim.ended = false; }
const past = () => sim.candles.slice(0, sim.at);
const REASON = { risk: t("مبلغ المخاطرة"), stop: t("بُعد الوقف"), reward: t("الهدف مقابل المخاطرة"), trend: t("الاتفاق مع الاتجاه"), cost: t("أثر الرسوم") };
function simPlan() {
    const list = past(), atr = E.atr(list).at(-1), side = Number($("sim-form").elements.side.value), stopAtr = Number($("sim-stop").value), reward = Number($("sim-reward").value), riskPercent = Number($("sim-risk").value);
    const entry = sim.trade ? sim.trade.entry : list.at(-1).close, stop = entry - side * stopAtr * atr;
    return { side, stopAtr, reward, riskPercent, entry, stop, target: entry + side * stopAtr * atr * reward, atr };
}
function renderSim() {
    const busy = Boolean(sim.trade), plan = simPlan(), level = sim.trade ?? plan;
    $("sim-risk-out").textContent = num($("sim-risk").value) + t("٪"); $("sim-stop-out").textContent = num($("sim-stop").value) + "×"; $("sim-reward-out").textContent = num($("sim-reward").value) + t(" إلى 1");
    for (const field of $("sim-form").querySelectorAll("input")) field.disabled = busy;
    $("sim-open").disabled = busy;
    const view = innerWidth < 700 ? 45 : 80, list = past(), closes = list.map(c => c.close);
    drawChart($("sim-chart"), list.slice(-view), { ema20: E.ema(closes, 20).slice(-view), ema50: E.ema(closes, 50).slice(-view), levels: [
        { price: level.entry, name: t("الدخول"), color: "#f4e6cc" }, { price: level.stop, name: t("الوقف"), color: "#b8402f", dash: "6 4" }, { price: level.target, name: t("الهدف"), color: "#c4942b", dash: "2 4" }] });
    $("sim-balance").textContent = num(sim.balance, 0); $("sim-count").textContent = sim.results.length;
    $("sim-quality").textContent = sim.quality.length ? num(sim.quality.reduce((a, b) => a + b, 0) / sim.quality.length, 0) + "/100" : "—";
    $("sim-r").textContent = sim.results.length ? signed(sim.results.reduce((a, b) => a + b, 0)) : "—";
}
function report(title, text, items) {
    const list = el("ul");
    for (const item of items ?? []) { const li = el("li"); li.append(el("span", REASON[item.id]), el("b", `${item.points}/${item.max}`)); list.append(li); }
    $("sim-status").replaceChildren(el("h3", title), el("p", text), ...(items ? [list] : []));
}
$("sim-form").onsubmit = event => {
    event.preventDefault();
    if (sim.trade) return;
    if (sim.at >= sim.candles.length - 30) newSeries();
    const plan = simPlan(), entry = sim.candles[sim.at].open, distance = plan.stopAtr * plan.atr, stop = entry - plan.side * distance;
    if (stop <= 0 || sim.balance < 100) return report(t("لا يمكن فتح الصفقة"), t("انتهى الرصيد الوهمي. حدّث الصفحة لتبدأ من جديد."));
    const size = E.positionSize({ balance: sim.balance, riskPercent: plan.riskPercent, entry, stop, feePercent: FEE });
    const list = past(), closes = list.map(c => c.close), a = E.ema(closes, 20).at(-1), b = E.ema(closes, 50).at(-1);
    const trend = Math.abs(a - b) < plan.atr * 0.5 ? "flat" : a > b ? "up" : "down";
    const grade = E.gradePlan({ side: plan.side, riskPercent: plan.riskPercent, stopAtr: plan.stopAtr, reward: plan.reward, trend, feeShare: size.feeShare });
    sim.trade = { ...plan, entry, stop, target: entry + plan.side * distance * plan.reward, units: size.units, riskMoney: size.riskMoney, feePercent: FEE, bars: 0 };
    sim.quality.push(grade.total);
    const weakest = grade.items.filter(i => i.points < i.max).sort((x, y) => (y.max - y.points) - (x.max - x.points))[0];
    report(t`جودة القرار ${grade.total} من 100`, t`المبلغ المعرّض للخسارة ${num(size.riskMoney, 0)}. ` + (size.capped ? t("قلّصت الحجم لأن الخطة تتجاوز الرصيد. ") : "") + (weakest ? t`أول ما تراجعه: ${REASON[weakest.id]}.` : t("خطة منضبطة. النتيجة الآن مسألة احتمال.")), grade.items);
    renderSim();
};
const VERDICT = { even: t("قريبة من التعادل"), lean_target: t("تميل إلى الهدف"), strong_target: t("تميل بقوة إلى الهدف"), lean_stop: t("تميل إلى الوقف"), strong_stop: t("تميل بقوة إلى الوقف") };
$("sim-replay").onclick = () => {
    const plan = simPlan(); let r;
    try { r = E.timeMachine(past(), sim.trade ? { side: sim.trade.side, entry: past().at(-1).close, stop: sim.trade.stop, target: sim.trade.target } : plan); }
    catch { return report(t("لا يمكن إعادة الخطة"), t("الوقف أو الهدف خارج نطاق السعر الحالي.")); }
    report(t("آلة الزمن: ") + VERDICT[r.verdict], t`الهدف أولًا ${pct(r.target, 0)}، والوقف أولًا ${pct(r.stop, 0)}، ولا هذا ولا ذاك خلال ${r.horizon} شمعة ${pct(r.neither, 0)}. من الحالات المحسومة وصل الهدف أولًا في ${pct(r.share, 0)}، والتعادل قبل الرسوم عند ${pct(r.breakeven, 0)}. متوسط النتيجة ${inR(r.averageR)}.`);
    const bar = el("div", null, "odds"); bar.setAttribute("aria-hidden", "true"); for (const [k, cls] of [["target", "t"], ["neither", "n"], ["stop", "s"]]) { const part = el("i", null, cls); part.style.width = r[k] * 100 + "%"; bar.append(part); }
    $("sim-status").append(bar, el("p", t`محاكاة من ${r.sample} شمعة سابقة لهذا الشارت، البذرة ${r.seed}. ليست توقعًا.`, "note"), el("p", t("اختبرناها على 64,050 خطة لأسهم أمريكية: قالت إن الهدف يصل أولًا في 37٪، وحدث ذلك في 32٪. ولم تكن الخطط التي فضّلتها أفضل من غيرها. استخدمها لفهم المخاطرة، لا لاختيار الصفقة."), "note"));
};
function advance(steps) {
    for (let i = 0; i < steps; i++) {
        if (sim.at >= sim.candles.length) { if (sim.trade) finish(E.closeTrade(sim.trade, sim.candles.at(-1).close, "end")); newSeries(); break; }
        const candle = sim.candles[sim.at++];
        if (sim.trade) { sim.trade.bars++; const done = E.stepTrade(sim.trade, candle); if (done) { finish(done); break; } }
    }
    renderSim();
}
function finish(done) {
    const quality = sim.quality.at(-1);
    sim.balance += done.pnl; sim.results.push(done.r); sim.trade = null;
    const win = done.pnl > 0;
    report(`${done.reason === "stop" ? t("وصل السعر إلى الوقف") : done.reason === "target" ? t("وصل السعر إلى الهدف") : t("انتهت البيانات")}: ${inR(done.r)}`,
        quality >= 75 ? (win ? t("قرار منضبط ونتيجة جيدة. كرّر القرار ولا تتعلق بالنتيجة.") : t("قرار منضبط خسر، وهذا طبيعي. الخسارة بقيت ضمن ما خططت له.")) : (win ? t("ربحت بقرار ضعيف. الحظ يعلّم عادات مكلفة، فراجع الخطة.") : t("القرار نفسه يحتاج تحسينًا. راجع البند الأقل درجة قبل الصفقة التالية.")));
}
$("sim-next").onclick = () => advance(1); $("sim-skip").onclick = () => advance(10);
for (const field of $("sim-form").querySelectorAll("input")) field.addEventListener("input", renderSim);

/* Lessons */
let lessonId = null, passed = new Set((store.get("academy-passed") ?? "").split(",").filter(Boolean));
const open = lesson => lesson.free || overview.session;
function renderLessons() {
    $("lesson-list").replaceChildren(...overview.lessons.map(l => {
        const li = el("li"), b = el("button"); b.type = "button"; b.setAttribute("aria-current", String(l.id === lessonId));
        b.append(el("span", l.title), el("small", passed.has(l.id) ? t("✓ اجتزته") : open(l) ? l.minutes + t(" دقائق") : t("باشتراك"))); b.onclick = () => void showLesson(l.id, true); li.append(b); return li;
    }));
}
async function showLesson(id, focus) {
    lessonId = id; renderLessons();
    const box = $("lesson"), meta = overview.lessons.find(l => l.id === id);
    const head = [el("h3", meta.title), el("p", meta.summary, "lead")];
    const link = (text, href) => { const a = el("a", text, "link"); a.href = href; return a; };
    if (!open(meta)) box.replaceChildren(...head, el("p", t("هذا الدرس ضمن الاشتراك. الدروس الثلاثة الأولى مجانية.")), link(t("شاهد الاشتراكات"), "#plans"));
    else try {
        const l = await api("lessons/" + id + "?lang=" + window.AcademyText.lang + "&from=" + from);
        if (lessonId !== id) return;
        const options = el("div", null, "options"), why = el("p"); why.setAttribute("role", "status");
        l.quiz.options.forEach((text, i) => { const b = el("button", text); b.type = "button"; b.onclick = () => {
            [...options.children].forEach((o, j) => { o.disabled = true; if (j === l.quiz.answer) o.className = "right"; else if (j === i) o.className = "wrong"; });
            why.textContent = (i === l.quiz.answer ? t("صحيح. ") : t("ليست هذه. ")) + l.quiz.why;
            if (i === l.quiz.answer) { passed.add(id); store.set("academy-passed", [...passed].join(",")); renderLessons(); }
            const next = overview.lessons[overview.lessons.findIndex(x => x.id === id) + 1];
            if (next) { const b2 = el("button", t("الدرس التالي: ") + next.title); b2.type = "button"; b2.onclick = () => void showLesson(next.id, true); why.after(b2); }
        }; options.append(b); });
        box.replaceChildren(...head, ...l.body.map(p => el("p", p)), el("h4", l.quiz.question), options, why);
    } catch (error) { if (lessonId === id) box.replaceChildren(...head, el("p", error.message)); }
    if (focus) { box.focus({ preventScroll: true }); if (innerWidth < 900) box.scrollIntoView(); }
}

/* Risk calculator (accepts Arabic digits) */
const parse = id => Number($(id).value.replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace("٫", ".").replace(/[,٬\s]/g, "") || NaN);
function renderRisk() {
    try {
        const r = E.positionSize({ balance: parse("r-balance"), riskPercent: parse("r-risk"), entry: parse("r-entry"), stop: parse("r-stop"), feePercent: parse("r-fee") });
        $("r-units").textContent = num(r.units, r.units < 1 ? 6 : 2);
        $("r-text").textContent = t`قيمة الصفقة ${num(r.value, 0)}، وأقصى خسارة مخططة ${num(r.riskMoney, 2)} مع الرسوم. الوقف على بعد ${num(r.stopPercent)}٪.` + (r.capped ? t(" قُلّص الحجم حتى لا يتجاوز رصيدك.") : "") + t(" قد تتجاوز الخسارة هذا المبلغ إن قفز السعر فوق الوقف.");
        const row = el("div", null, "streak"); row.setAttribute("aria-hidden", "true"); for (let i = 0; i < Math.min(140, r.lossesToHalf); i++) row.append(el("i"));
        $("r-streak").replaceChildren(el("p", t`خسارات متتالية حتى يصل الرصيد إلى النصف: ${r.lossesToHalf}`), row);
    } catch { $("r-units").textContent = "—"; $("r-text").textContent = t("أدخل أرقامًا موجبة، واجعل الوقف مختلفًا عن سعر الدخول."); $("r-streak").replaceChildren(); }
}
$("risk-form").oninput = renderRisk; $("risk-form").onsubmit = event => event.preventDefault();

/* Access and questions */
function renderAccess() {
    const s = overview.session;
    $("session-link").textContent = s ? t("اشتراكي فعّال") : t("لدي رمز");
    $("access-status").textContent = s ? t`اشتراكك فعّال حتى ${new Date(s.expiresAt).toLocaleDateString(locale, { dateStyle: "long" })}.` : "";
    $("ask").hidden = !s; $("transfer").hidden = !overview.payments.length; transferOptions();
    try { const saved = JSON.parse(store.get("academy-transfer")); if (saved && overview.payments.length) showTransfer(saved); } catch { /* nothing saved */ }
    $("plan-list").replaceChildren(...overview.plans.map(p => {
        const box = el("article", null, "plan" + (p.id === "trial" ? " main" : "")), list = el("ul"); p.features.forEach(f => list.append(el("li", t(f))));
        const price = el("p"); price.append(el("strong", p.price ? money(p.price) : t("مجاني")), p.price ? " " + t(p.period) : "");
        box.append(el("h3", t(p.name)), price, list);
        if (p.price && overview.storeUrl) { const a = el("a", t("اشترك من المتجر"), "link"); a.href = overview.storeUrl; a.style.color = "inherit"; box.append(a); } else if (p.price && overview.payments.length) {
            const b = el("button", t("اشترك الآن")); b.type = "button"; b.onclick = () => { $("transfer-plan").value = p.id; $("transfer").scrollIntoView({ block: "center" }); $("transfer-payer").focus({ preventScroll: true }); }; box.append(b);
        } else if (p.price) box.append(el("p", t("البيع عبر المتجر قريبًا.")));
        return box;
    }));
}
$("access").onsubmit = async event => {
    event.preventDefault();
    const button = event.target.querySelector("button"); button.disabled = true;
    try { const result = await api("redeem", { code: $("code").value }); token = result.token; store.set("academy-token", token); $("code").value = ""; await refresh(); void showLesson(lessonId); }
    catch (error) { $("access-status").textContent = error.message; } finally { button.disabled = false; }
};
$("ask-form").onsubmit = async event => {
    event.preventDefault();
    const button = event.target.querySelector("button"), out = $("reply"); button.disabled = true; out.textContent = t("البروفيسور يفكّر…"); professor?.speak(true);
    try {
        const { id, remaining } = await api("questions", { question: $("question").value });
        for (let i = 0; ; i++) {
            await new Promise(done => setTimeout(done, 6000));
            const answer = await api("questions/" + id);
            if (answer.status === "done") { out.textContent = answer.text + t`\n\nإجابة آلية للتعليم وقد تخطئ. بقي لك اليوم ${remaining} أسئلة.`; break; }
            if (answer.status === "failed" || i > 25) throw new Error(t("لم تصل الإجابة. حاول بعد قليل."));
        }
    } catch (error) { out.textContent = error.message; } finally { button.disabled = false; professor?.speak(false); }
};
/* Bank transfer: details appear only for a request, and the code only after the owner confirms the money */
const money = (v, method) => (method === "usdt" ? num(v) + " USDT" : t`${num(v)} ريالًا`), METHODS = { bank: t("تحويل بنكي بالريال"), usdt: "USDT · Tron (TRC20)" };
function transferOptions() {
    const method = $("transfer-method"), chosen = method.value, plan = $("transfer-plan").value;
    method.replaceChildren(...overview.payments.map(id => new Option(METHODS[id], id))); if (overview.payments.includes(chosen)) method.value = chosen;
    $("transfer-plan").replaceChildren(...overview.plans.filter(p => p.price).map(p => new Option(`${t(p.name)} · ${money(method.value === "usdt" ? Math.ceil(p.price / 3.75 * 100) / 100 : p.price, method.value)}`, p.id))); if (plan) $("transfer-plan").value = plan;
}
$("transfer-method").onchange = transferOptions;
function qrImage(src) { const img = el("img"); img.src = /^data:image\//.test(src) ? src : ""; img.alt = t("رمز QR لعنوان المحفظة"); img.className = "qr"; return img; }
function showTransfer(info) {
    $("transfer-fields").hidden = Boolean(info);
    if (!info) return $("transfer-details").replaceChildren();
    const crypto = info.method === "usdt", rows = crypto ? [["المبلغ بالضبط", money(info.amount, "usdt")], ["الشبكة", info.network], ["عنوان المحفظة", info.address], ["الرقم المرجعي", info.reference]] : [["المبلغ", money(info.amount)], ["المستفيد", info.beneficiary], ["البنك", info.bank], ["الآيبان", info.iban], ["الرقم المرجعي (اكتبه في الغرض)", info.reference]];
    const copy = el("button", crypto ? t("انسخ العنوان") : t("انسخ الآيبان"), "quiet"), check = el("button", t("تحقق من وصول التحويل")); copy.type = check.type = "button";
    copy.onclick = async () => { try { await navigator.clipboard.writeText(crypto ? info.address : info.iban); copy.textContent = t("نُسخ"); } catch { /* the number is on screen */ } };
    check.onclick = async () => {
        check.disabled = true;
        try {
            const { status } = await api("transfers/" + info.id);
            if (status === "pending") $("transfer-status").textContent = t("لم نؤكد وصول المبلغ بعد. عُد إلى هذه الصفحة من المتصفح نفسه.");
            else if (status === "rejected") { $("transfer-status").textContent = t("لم نجد التحويل. راسل المتجر ومعك الرقم المرجعي."); store.set("academy-transfer", null); }
            else {
                const result = await api(`transfers/${info.id}/claim`, {}); token = result.token; store.set("academy-token", token); store.set("academy-transfer", null);
                await refresh(); void showLesson(lessonId); showTransfer(null); $("transfer-status").textContent = t`وصل المبلغ واشتراكك فعّال. احفظ رمزك لاستخدامه على أجهزتك الأخرى: ${result.code}`;
            }
        } catch (error) { $("transfer-status").textContent = error.message; } finally { check.disabled = false; }
    };
    $("transfer-details").replaceChildren(...rows.filter(([, v]) => v).map(([k, v]) => { const row = el("div"), dd = el("dd"); dd.append(el("bdi", v)); row.append(el("dt", t(k)), dd); return row; }), ...(crypto ? [qrImage(info.qr), el("p", t("أرسل USDT على شبكة TRC20 فقط. أي شبكة أو عملة أخرى قد تضيع نهائيًا. يجب أن يصل المبلغ نفسه كاملًا بعد رسوم الشبكة، لأن كسوره هي ما يميّز دفعتك. لا يمكن التراجع عن التحويل."), "warn")] : []), copy, " ", check);
}
$("transfer").onsubmit = async event => {
    event.preventDefault();
    const button = event.target.querySelector("button"); button.disabled = true;
    try { const info = await api("transfers", { plan: $("transfer-plan").value, payer: $("transfer-payer").value, method: $("transfer-method").value }); store.set("academy-transfer", JSON.stringify(info)); $("transfer-status").textContent = ""; showTransfer(info); }
    catch (error) { $("transfer-status").textContent = error.message; } finally { button.disabled = false; }
};
$("lang").textContent = window.AcademyText.lang === "ar" ? "English" : "العربية"; $("lang").lang = window.AcademyText.lang === "ar" ? "en" : "ar";
$("lang").onclick = () => window.AcademyText.switchTo(window.AcademyText.lang === "ar" ? "en" : "ar");
async function refresh() {
    overview = await api("overview?lang=" + window.AcademyText.lang + "&from=" + from + firstVisit());
    if (token && !overview.session) { token = null; store.set("academy-token", null); }
    renderAccess(); renderLessons();
}

const SETUPS = { breakout_20: t("إغلاق فوق أعلى 20 شمعة"), bull_flag: t("علم صاعد"), reclaim_ma20: t("عودة فوق متوسط 20"), oversold: t("تشبع بيعي"), oversold_bounce: t("ارتداد من التشبع") };
function renderSetups() {
    const hits = E.scanSetups(candles).filter(s => s.hit);
    $("setups").textContent = t("الماسح: ") + (hits.length ? hits.map(s => SETUPS[s.id]).join(t("، ")) : t("لا إعداد من الإعدادات الخمسة ينطبق على آخر شمعة")) + t(". الإعداد شارت يطابق قاعدة، وليس دعوة للشراء.");
}

/* Trading room: the desk engine decides, the 3D floor plays it */
const SKILLS = {
    MARKET_SCREENER: [t("المنقّب"), "screener", t("يفحص كل الأسواق بالقواعد نفسها، ولا يخفف قاعدة لأجل مرشح.")],
    TRADE_ANALYST: [t("المحلّل"), "analyst", t("يطلب ثلاث قراءات متفقة من أربع قبل أي خطة.")],
    ENTRY_TIMER: [t("المؤقّت"), "entry", t("لا يعتمد إلا شمعة مكتملة أغلقت فوق أعلى إغلاق في 20 شمعة.")],
    MARKET_WATCHER: [t("الراصد"), t("exit و alerts"), t("يحدد الوقف والهدف قبل الدخول، وكل تنبيه يعمل مرة واحدة.")],
    TIME_MACHINE: [t("آلة الزمن"), "timemachine", t("تعيد الخطة عشرة آلاف مرة على شموع السوق نفسه وتقارنها بنقطة التعادل.")],
    BUDGET_PLANNER: [t("المخطّط"), t("budget و rebalance"), t("يخاطر بـ 1٪ من الحساب، ولا يضع أكثر من ربعه في سوق واحد.")],
    RISK_GATEKEEPER: [t("الحارس"), "risk", t("أحد عشر بندًا، منها ذاكرة الأخطاء وحد الخسارة. فشل بند واحد يمنع الأمر.")],
    PAPER_BROKER: [t("المنفّذ"), "broker", t("يكتب التذكرة وينفذها ورقيًا فقط، عند افتتاح الشمعة التالية.")],
    HONEST_AUDITOR: [t("المراجع"), null, t("يقارن الغرفة بالاحتفاظ وبالدخول في أي وقت، ويوقف الصفقات التجريبية الجديدة إذا ثبت الضرر.")]
};
for (const [name, skill, rule] of Object.values(SKILLS)) { const tr = el("tr"); tr.append(el("td", name), el("td", skill ? "Trader " + skill : "MIRACLE"), el("td", rule)); $("skills").append(tr); }
const css = c => "#" + c.toString(16).padStart(6, "0");
let desk, script = null, step = -1, phase = "work", elapsed = 0, playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
function renderCrew(id) {
    $("crew").replaceChildren(...AGENTS.map(a => {
        const b = el("button"), line = script?.steps.findIndex(s => s.agent === a.id) ?? -1; b.type = "button"; b.style.setProperty("--tone", css(a.color)); b.setAttribute("aria-pressed", String(a.id === id));
        b.append(el("b", a.name), el("span", a.id === id ? (phase === "work" ? t("يعمل على مكتبه") : phase === "deliver" ? t("يحمل النتيجة إلى الطاولة") : t("يعرض النتيجة")) : line >= 0 && line < step ? t("أنهى دوره") : t("ينتظر دوره")));
        b.onclick = () => jump(a.id); return b;
    }));
}
function renderRoom() {
    const v = desk.view(); renderCity();
    $("hud-equity").textContent = num(v.equity, 0); $("hud-open").textContent = v.positions;
    const box = $("room-chart"), W = box.clientWidth, H = box.clientHeight, c = desk.curve; box.replaceChildren();
    if (W > 50) {
        const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": t("قيمة حساب الغرفة الوهمي مقارنة بالشراء والاحتفاظ") }, box), all = c.flatMap(p => [p.equity, p.benchmark]), pad = Math.max(500, (Math.max(...all) - Math.min(...all)) * 0.12);
        const hi = Math.max(...all) + pad, lo = Math.min(...all) - pad, plot = W - 74, y = q => 10 + (hi - q) / (hi - lo) * (H - 40), x = i => (c.length < 2 ? 4 : 4 + i / (c.length - 1) * (plot - 10));
        for (let i = 0; i < 5; i++) { const q = lo + (hi - lo) * i / 4; svg("line", { x1: 0, x2: plot, y1: y(q), y2: y(q), stroke: "#cdbca3", "stroke-width": 0.8 }, root); svg("text", { x: plot + 8, y: y(q) + 4 }, root).textContent = num(q, 0); }
        for (const [k, attrs] of [["benchmark", { stroke: "#6a533d", "stroke-dasharray": "6 4" }], ["equity", { stroke: "#b8402f" }]]) { svg("path", { d: c.map((p, i) => (i ? "L" : "M") + x(i) + "," + y(p[k])).join(""), fill: "none", "stroke-width": 2.5, ...attrs }, root); svg("circle", { cx: x(c.length - 1), cy: y(c.at(-1)[k]), r: 4, fill: attrs.stroke }, root); }
        svg("text", { x: 0, y: H - 6 }, root).textContent = t("البداية"); svg("text", { x: plot, y: H - 6, "text-anchor": "end" }, root).textContent = t("الدورة ") + v.cycle;
        const tip = el("div", null, "tip"); tip.hidden = true; tip.dir = "rtl"; box.append(tip);
        root.onpointermove = event => { const i = Math.round((event.clientX - root.getBoundingClientRect().left - 4) / (plot - 10) * (c.length - 1)); tip.hidden = !c[i]; if (c[i]) tip.textContent = t`الدورة ${i}: الغرفة ${num(c[i].equity, 0)} · الاحتفاظ ${num(c[i].benchmark, 0)}`; };
        root.onpointerleave = () => { tip.hidden = true; };
    }
    const p = desk.proof(), range = t`${inR(p.low)} إلى ${inR(p.high)}`;
    $("proof").textContent = p.state === "collecting" ? t`لا، ليس بعد. أغلقت ${p.trades} صفقة من ${p.needed} يحتاجها الحكم.` : p.state === "proven" ? t`نعم في هذه الجلسة: متوسط الصفقة ${inR(p.average)}، ومداه المرجّح ${range}. تابعوا، فالأسواق تتغير.` : t`لا. بعد ${p.trades} صفقة، المدى المرجّح للمتوسط ${range}، وما زال يشمل الصفر.`;
    $("proof-bar").style.width = Math.min(100, p.trades / p.needed * 100) + "%";
    const crew = Object.fromEntries(AGENTS.map(a => [a.id, a.name]));
    $("learned-count").textContent = t`${num(desk.memory.trades)} تجربة ورقية مغلقة، منها أفكار رفضها الفريق وتابع نتيجتها.` + " " + (desk.memory.trusted() ? t("أثبتت الذاكرة نفعها، فصار الحارس يمنع بها.") : t("لا يمنع الحارس بها قبل أن تثبت نفعها على 200 فكرة على الأقل."));
    $("learned").replaceChildren(...(desk.memory.trades < D.RULES.mature ? [el("li", t`ما زالت الذاكرة تجمع التجارب. تبدأ بالتحذير بعد ${D.RULES.mature}.`)] : desk.memory.lessons().slice(0, 5).map(l => { const li = el("li"); li.append(el("span", `${crew[l.agent]}: ${l.situation}`), Object.assign(el("b", inR(l.effect)), { dir: "ltr" })); return li; })));
    const audit = desk.audit(), report = window.AcademyAuditor.report(audit), RULE = { collecting: t("يجمع الدليل"), unproven: t("بلا أثر مثبت"), useful: t("نافع"), harmful: t("ضار") };
    $("audit").dataset.state = audit.state; $("audit-verdict").textContent = report.verdict;
    for (const part of ["worked", "failed", "stop"]) $("audit-" + part).replaceChildren(...(report[part].length ? report[part] : [t("لا شيء حتى الآن.")]).map(text => el("li", text)));
    $("audit-rules").replaceChildren(...audit.rules.map(rule => { const tr = el("tr"); tr.append(el("td", rule.name), ...[["acceptedAverage", "accepted"], ["refusedAverage", "refused"]].map(([mean, count]) => el("td", rule[count] ? `${inR(rule[mean])} (${num(rule[count])})` : "—")), el("td", RULE[rule.state])); return tr; }));
    const word = { PASS: t("صفقة ورقية"), BLOCK: t("منعها الحارس"), WAIT: t("انتظار") };
    $("room-log").replaceChildren(...(desk.log.length ? desk.log.slice(0, 7).map(l => { const li = el("li"); li.append(el("span", t`الدورة ${l.cycle}: ${l.name}`), el("b", word[l.verdict]), ...(l.detail || l.exits.length ? [el("small", [l.detail && t("البند: ") + l.detail, ...l.exits.map(x => t`أُغلق ${x.name} ${inR(x.r, 1)}`)].filter(Boolean).join(" · "))] : [])); return li; }) : [el("li", t("تبدأ الدورة الأولى الآن."))]));
}
const isReal = () => $("room-markets").value === "real";
const clockTime = time => new Date(time).toLocaleString(locale, { weekday: "long", hour: "2-digit", minute: "2-digit" });
const RECENT = 6;
let session = null, recent = [], replay = 0, opening = 0;
function roomNote(problem = "") {
    $("hud-kind").textContent = isReal() ? t("أسعار حقيقية") : t("أسعار مولّدة");
    $("journal-note").textContent = problem + (isReal() ? t`تعمل الغرفة 24 ساعة على شموع الساعة المكتملة من بيانات OKX العامة، بحساب وهمي بدأ ${clockTime(session.opened)} ورسوم 0.1٪. ` :
        t("تعمل الغرفة 24 ساعة، وتبدأ جلسة جديدة كل منتصف ليل بتوقيت الرياض. الأسواق خيالية وأسعارها مولّدة، واتجاهاتها أوضح من الواقع، فلا تقس عليها أي ربح. ")) + t("لا يتصل الوكلاء بأي وسيط ولا ينفذون أوامر حقيقية.");
}
// Bring the desk to this moment, keeping the latest passes for the show.
function catchUp(limit = Infinity) {
    const due = session.due?.() ?? Infinity;
    let fresh = 0;
    while (fresh < limit && desk.view().cycle < due) { const pass = desk.runCycle(); if (!pass) break; recent.push(pass); fresh++; if (recent.length > RECENT) recent.shift(); }
    return fresh;
}
async function openRoom() {
    const current = ++opening; let problem = "";
    if (isReal()) try {
        const live = await api("room");
        if (current !== opening) return;
        session = { ...live, loaded: Date.now() };
        desk = D.createDesk({ markets: live.markets.map(m => ({ ...m, name: t(m.name) })), start: live.start, bars: live.bars }); recent = [];
        // A long season is replayed in slices, so the page stays responsive.
        let passes = 0;
        for (let n; (n = catchUp(20)); passes += n) { await new Promise(done => setTimeout(done)); if (current !== opening) return; }
        if (!passes) throw new Error(t("بدأت الغرفة الحية للتو، وأول قرار بعد إغلاق الساعة الحالية."));
    } catch (error) { if (current !== opening) return; $("room-markets").value = "training"; problem = error.message + t(" نعرض الجلسة التدريبية الآن. "); }
    if (!isReal()) {
        const today = D.trainingSession(Date.now());
        session = { day: today.day, due: () => D.trainingSession(Date.now()).due };
        desk = D.createDesk({ markets: today.markets }); recent = []; catchUp();
    }
    roomNote(problem); renderRoom(); chooseStyle(store.get("academy-city") === "gulf" ? "gulf" : "north"); play(recent.length - 1);
}
function play(index) {
    replay = index; script = recent[index]; step = -1;
    floor?.setMarkets(desk.markets, script.before);
    const list = script.market.candles.slice(0, script.before), planned = script.steps.some(s => s.agent === "RISK_GATEKEEPER" && s.checks), last = list.at(-1).close, atr = script.reading.atr;
    floor?.setHologram(list, planned ? [last - atr * D.RULES.stopAtr, last + atr * D.RULES.stopAtr * D.RULES.reward] : null);
    $("hud-cycle").textContent = script.cycle; $("hud-when").textContent = index === recent.length - 1 ? t("الآن") : t("إعادة");
    stageStep();
}
function stageStep() {
    step++; phase = "work"; elapsed = 0;
    if (step < script.steps.length) return showScene();
    if (!isReal() && D.trainingSession(Date.now()).day !== session.day) return void openRoom();
    if (isReal() && Date.now() - session.loaded > 5 * 60_000) return void openRoom();
    // A new pass plays at once; until then the latest decisions repeat, oldest first, and say so.
    if (catchUp()) { renderRoom(); return play(recent.length - 1); }
    play((replay + 1) % recent.length);
}
let firstScene = true;
function showScene() {
    const s = script.steps[step], agent = AGENTS.find(a => a.id === s.agent);
    $("line-name").textContent = agent?.name ?? t("البروفيسور"); $("line-text").textContent = s.text; $("line-name").parentElement.parentElement.style.setProperty("--tone", agent ? css(agent.color) : "#e6bd6c");
    $("line-checks").replaceChildren(...(phase === "work" ? [] : s.checks ?? []).map(c => el("li", (c.pass ? "✓ " : "✕ ") + c.name, c.pass ? "" : "no")));
    $("stage").dataset.shot = firstScene ? "open" : "close"; firstScene = false;
    renderCrew(s.agent); signalCity(); floor?.act(s.agent, phase, phase === "table" ? s.verdict : null);
}
const LENGTH = { work: 5.2, deliver: 4.4, table: 3.4 };
function progress() {
    const agent = script.steps[step].agent;
    if (agent === "TRADING_PROFESSOR") { if (elapsed > 6.5) stageStep(); return; }
    if (elapsed < LENGTH[phase]) return;
    if (phase === "table") return stageStep();
    phase = phase === "work" ? "deliver" : "table"; elapsed = 0; showScene();
}
function jump(id) { step = script.steps.findIndex(s => s.agent === id); phase = "work"; elapsed = 0; showScene(); }
let stageVisible = true;
new IntersectionObserver(([entry]) => { stageVisible = entry.isIntersecting; }).observe($("stage"));
let beat = performance.now();
setInterval(() => {
    const now = performance.now(), passedTime = Math.min(1, (now - beat) / 1000); beat = now;
    if (playing && stageVisible && !document.hidden && script?.steps[step] && $("stage").dataset.mode !== "professor") { elapsed += passedTime; progress(); }
}, 100);
function setPlaying(on) { playing = on; $("play").textContent = on ? t("إيقاف العرض") : t("تشغيل العرض"); floor?.setRunning(on || $("stage").dataset.mode !== "cinema"); }
$("play").onclick = () => setPlaying(!playing);
$("next").onclick = () => { stageStep(); floor?.redraw(); };
$("room-markets").onchange = () => void openRoom();
$("full").hidden = !document.fullscreenEnabled;
$("full").onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : $("stage").requestFullscreen()).catch(() => { $("full").hidden = true; }); };
document.addEventListener("fullscreenchange", () => { $("full").textContent = document.fullscreenElement ? t("خروج") : t("ملء الشاشة"); });
function setMode(mode) {
    $("stage").dataset.mode = mode;
    for (const m of ["cinema", "professor", "city"]) $("mode-" + m).setAttribute("aria-pressed", String(m === mode));
    floor?.setMode(mode); floor?.setRunning(playing || mode !== "cinema");
    if (mode === "professor") choose(chosen); else if (mode === "city") { window.speechSynthesis?.cancel(); showScene(); } else { window.speechSynthesis?.cancel(); showScene(); }
}
$("mode-cinema").onclick = () => setMode("cinema"); $("mode-professor").onclick = () => setMode("professor"); $("mode-city").onclick = () => setMode("city");
/* Agent city: one tower for each agent. The light repeats the decision the desk engine made in this pass. */
function renderCity() { floor?.city.setWork(desk.work, desk.view().equity / desk.curve[0].equity - 1); }
function signalOf(s) {
    if (s.verdict === "BLOCK") return "stop";
    if (s.verdict === "PASS") return "go";
    if (!s.checks?.length) return "calm";
    return s.checks.every(c => c.pass) ? "go" : "part";
}
function signalCity() {
    if (!floor || !script) return;
    const { city } = floor;
    script.steps.forEach((s, i) => city.signal(s.agent === "TRADING_PROFESSOR" ? "room" : s.agent, i < step || (i === step && phase !== "work") ? signalOf(s) : i === step ? "work" : "idle", i === step));
}
$("signals").replaceChildren(...["go", "part", "stop", "calm"].map(id => { const li = el("li", SIGNALS[id][1]); li.style.setProperty("--tone", css(SIGNALS[id][0])); return li; }));
function chooseStyle(id) {
    floor?.city.setStyle(id); store.set("academy-city", id);
    for (const s of ["gulf", "north"]) $("style-" + s).setAttribute("aria-pressed", String(s === id));
    signalCity(); floor?.redraw();
}
for (const s of ["gulf", "north"]) $("style-" + s).onclick = () => chooseStyle(s);

/* Start: everything that needs no server works first */
floor = createTradingFloor($("professor")); professor = floor?.professor ?? null; window.academyFloor = floor;
$("professor").addEventListener("region", event => { setMode("professor"); choose(event.detail); });
$("professor").addEventListener("tower", event => jump(event.detail === "room" ? "TRADING_PROFESSOR" : event.detail));
$("professor").addEventListener("agent", event => jump(event.detail));
if (!floor) $("professor").hidden = true;
$("symbol").replaceChildren(new Option(t("شارت تدريبي"), "training"));
newSeries(); renderRisk(); offerVoice(); await load(); renderSim(); await openRoom(); setPlaying(playing);
report(t("جاهز للتدريب"), t("حدد الجهة والمخاطرة والوقف، ثم افتح الصفقة وتقدّم شمعة شمعة. المدخل هو افتتاح الشمعة التالية، والرسوم 0.1٪ لكل تنفيذ."));
let size = innerWidth;
addEventListener("resize", () => { if (size !== innerWidth) { size = innerWidth; stopCandles(); renderChart(); renderSim(); renderRoom(); } });
try {
    await refresh();
    for (const [id, name] of Object.entries(overview.market?.symbols ?? {})) $("symbol").append(new Option(t(name), id));
    if (overview.market) $("room-markets").append(new Option(t("سوق حقيقي · 24 ساعة"), "real"));
    await showLesson(overview.lessons[0].id);
} catch (error) { $("lesson").replaceChildren(el("h3", t("تعذّر تحميل الدروس")), el("p", error.message)); }
