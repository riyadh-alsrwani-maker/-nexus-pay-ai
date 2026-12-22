import { createTradingFloor, AGENTS } from "./floor3d.js";

const E = window.AcademyEngine, D = window.AcademyDesk;
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
const num = (v, d = 2) => (v == null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(v));
const pct = (v, d = 1) => (v == null ? "—" : num(v * 100, d) + "٪");
const signed = (v, d = 2) => "\u2066" + (v > 0 ? "+" : "") + num(v, d) + "\u2069";
// Browser storage is a convenience: the page works without it.
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } } };

let token = store.get("academy-token"), overview = null;
async function api(path, body) {
    if (window.ACADEMY_PREVIEW) return window.ACADEMY_PREVIEW(path, body);
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch("/api/academy/" + path, { method: body ? "POST" : "GET", headers, cache: "no-store", body: body && JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.message && /[\u0600-\u06ff]/.test(data.message) ? data.message : "تعذّر الاتصال الآن. حاول بعد قليل."), { status: response.status });
    return data;
}

/* The brain's readings, in words */
const NAMES = { trend: "الاتجاه", momentum: "الزخم", structure: "البنية", volume: "الحجم", volatility: "التقلب", risk: "المخاطرة" };
const DIRECTION = { up: "صاعد", down: "هابط", flat: "غير محسوم" }, LEVEL = { high: "مرتفع", normal: "معتاد", low: "منخفض" };
const stateName = l => (l.id === "structure" && l.state !== "flat" ? (l.state === "up" ? "صاعدة" : "هابطة") : l.id === "structure" ? "مختلطة" : l.id === "risk" ? { high: "مرتفعة", normal: "معتادة", low: "منخفضة" }[l.state] : l.kind === "level" ? LEVEL[l.state] : l.id === "volume" ? { up: "مع الصعود", down: "مع الهبوط", flat: "متوازن" }[l.state] : DIRECTION[l.state]);
const EXPLAIN = {
    trend: { up: "متوسط 20 شمعة فوق متوسط 50، والسعر قريب منهما أو أعلى. الأسعار الأخيرة أعلى من الأقدم. تذكّر أن المتوسط يصف الماضي ويتأخر دائمًا.", down: "متوسط 20 شمعة تحت متوسط 50. الأسعار الأخيرة أدنى من الأقدم. هذا وصف لما حدث، وليس حكمًا على الشمعة التالية.", flat: "المتوسطان متقاربان. السوق بلا اتجاه واضح، وهنا تكثر الإشارات الكاذبة." },
    momentum: { up: "المكاسب الأخيرة تغلب الخسائر. الزخم القوي قد يستمر، فلا تفسّر ارتفاع RSI وحده بأنه انعكاس.", down: "الخسائر الأخيرة تغلب المكاسب. انخفاض RSI يصف ضغطًا سابقًا، ولا يعني أن السعر صار رخيصًا.", flat: "القوتان متقاربتان. لا يضيف الزخم دليلًا واضحًا في أي جهة." },
    structure: { up: "آخر قمة وآخر قاع مؤكدين أعلى مما قبلهما. هذا تعريف البنية الصاعدة.", down: "آخر قمة وآخر قاع مؤكدين أدنى مما قبلهما. هذا تعريف البنية الهابطة.", flat: "القمم والقيعان لا تتفق على جهة. عدم الوضوح معلومة أيضًا، وقد يكون الانتظار أصدق قراءة." },
    volume: { up: "أغلب حجم آخر 20 شمعة كان في شموع أغلقت على ارتفاع. الحجم يدعم الحركة السابقة ولا يضمن استمرارها.", down: "أغلب حجم آخر 20 شمعة كان في شموع أغلقت على انخفاض.", flat: "الحجم موزّع بين الصعود والهبوط، فلا يرجّح جهة." },
    volatility: { high: "الشموع أوسع من معظم تاريخ هذه السلسلة. إن بقيت المخاطرة ثابتة فحجم الصفقة يجب أن يصغر.", normal: "مدى الحركة ضمن المعتاد. استخدم ATR لتعرف أي حركة هي ضجيج عادي.", low: "السوق أهدأ من معتاده. الهدوء لا يدوم، فلا تكبّر الحجم لمجرد أن الشموع صغيرة." },
    risk: { high: "التقلب مرتفع أو السعر بعيد عن قمته الأخيرة. ابدأ بسؤال: كم أخسر إن أخطأت؟", normal: "المخاطرة ضمن المعتاد، ويبقى تحديد مبلغ الخسارة قبل الدخول أول خطوة.", low: "التقلب منخفض والسعر قريب من قمته الأخيرة. المخاطرة المنخفضة اليوم قد ترتفع غدًا." }
};
const FACTS = {
    trend: (f, r) => [["متوسط 20", num(f.ema20)], ["متوسط 50", num(f.ema50)], ["آخر إغلاق", num(r.price)]],
    momentum: f => [["RSI (14)", num(f.rsi, 1)], ["مدرج MACD", signed(f.macd)]],
    structure: f => [["أقرب قمة فوق السعر", num(f.resistance)], ["أقرب قاع تحت السعر", num(f.support)]],
    volume: f => [["حصة الشموع الصاعدة من الحجم", pct(f.upShare, 0)]],
    volatility: f => [["ATR من السعر", pct(f.atrPercent)], ["أعلى من", pct(f.rank, 0) + " من الشموع السابقة"]],
    risk: f => [["البعد عن أعلى إغلاق في 120 شمعة", pct(f.drawdown)]]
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
function voice() { return window.speechSynthesis?.getVoices().find(v => v.lang.startsWith("ar")); }
function offerVoice() { $("listen").hidden = !voice(); }
window.speechSynthesis?.addEventListener?.("voiceschanged", offerVoice);
$("listen").onclick = () => {
    const speech = new SpeechSynthesisUtterance($("speech").textContent);
    speech.voice = voice(); speech.lang = speech.voice?.lang ?? "ar-SA"; speech.rate = 0.95;
    speech.onstart = () => { clearTimeout(typing); professor?.speak(true); };
    speech.onend = speech.onerror = () => professor?.speak(false);
    speechSynthesis.cancel(); speechSynthesis.speak(speech);
};

/* Charts (SVG, left to right) */
const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs, parent) => { const node = document.createElementNS(NS, tag); for (const k in attrs) node.setAttribute(k, attrs[k]); parent?.append(node); return node; };
function drawChart(box, list, { ema20, ema50, levels = [], label = c => (typeof c.time === "string" ? c.time.slice(0, 10) : "شمعة " + (c.time + 1)) } = {}) {
    box.replaceChildren();
    const W = box.clientWidth, H = box.clientHeight || 400;
    if (W < 50) return;
    const style = getComputedStyle(box), w = W - parseFloat(style.paddingLeft) * 2, h = H - parseFloat(style.paddingTop) * 2;
    const root = svg("svg", { viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": "رسم شموع" }, box);
    const right = 62, top = 8, bottom = 24, plot = w - right;
    const values = [...list.flatMap(c => [c.high, c.low]), ...levels.map(l => l.price)];
    const hi = Math.max(...values), lo = Math.min(...values), y = v => top + (hi - v) / (hi - lo || 1) * (h - top - bottom), step = plot / list.length, x = i => (i + 0.5) * step;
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
    for (const l of levels) { svg("line", { x1: 0, x2: plot, y1: y(l.price), y2: y(l.price), stroke: l.color, "stroke-width": 1.5, "stroke-dasharray": l.dash ?? "none" }, root); const t = svg("text", { x: 6, y: y(l.price) - 5, style: "fill:#f8efe1;font-size:13px" }, root); t.textContent = l.name; }
    svg("text", { x: 0, y: h - 5 }, root).textContent = label(list[0]);
    svg("text", { x: plot, y: h - 5, "text-anchor": "end" }, root).textContent = label(list.at(-1));
    const cross = svg("line", { y1: top, y2: h - bottom, stroke: "#f8efe1", "stroke-width": 0.8, visibility: "hidden" }, root), tip = el("div", null, "tip"); tip.hidden = true; box.append(tip);
    root.onpointermove = event => {
        const i = Math.floor((event.clientX - root.getBoundingClientRect().left) / step), c = list[i];
        tip.hidden = !c; cross.setAttribute("visibility", c ? "visible" : "hidden"); if (!c) return;
        cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); tip.dir = "rtl";
        tip.textContent = `${label(c)} · افتتاح ${num(c.open)} · أعلى ${num(c.high)} · أدنى ${num(c.low)} · إغلاق ${num(c.close)}`;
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
    renderChart();
    const { similar, baseline, horizon } = reading.history;
    $("past").replaceChildren(...[["حالات مشابهة", similar, "bar now"], ["كل الفترات", baseline, "bar"]].map(([name, data, cls]) => {
        const row = el("div", null, cls), head = el("div"), track = el("div", null, "track"), fill = el("i");
        head.append(el("span", `${name} (${data.samples})`), el("span", data.samples ? `ارتفع في ${pct(data.up, 0)}` : "لا توجد عينات"));
        fill.style.width = (data.up ?? 0) * 100 + "%"; track.style.display = "block"; track.append(fill); row.append(head, track); return row;
    }));
    $("past-note").textContent = `بعد ${horizon} شموع، لحالات لها نفس ترتيب المتوسطين وإشارة MACD. ` + (similar.samples < 30 ? "العينة أصغر من أن تثبت نمطًا. " : "") + "قارن العمودين: إن تقاربا فالحالة لا تضيف معلومة.";
    const table = $("candle-table"), head = el("tr");
    for (const t of ["الشمعة", "افتتاح", "أعلى", "أدنى", "إغلاق"]) head.append(el("th", t));
    table.replaceChildren(head, ...candles.slice(-10).reverse().map(c => { const tr = el("tr"); for (const v of [typeof c.time === "string" ? c.time.slice(0, 10) : c.time + 1, num(c.open), num(c.high), num(c.low), num(c.close)]) tr.append(el("td", v)); return tr; }));
    const { lead, votes, of } = reading.agreement;
    choose(chosen, false);
    say(lead === "flat" ? "قراءاتي الأربع لا تتفق على جهة في هذا الشارت. عدم الوضوح معلومة مهمة. اضغط أي منطقة من عقلي لأشرح دليلها."
        : `${votes === of ? "قراءاتي الأربع كلها تصف" : `${votes} من ${of} قراءات تصف`} حركة ${lead === "up" ? "صاعدة" : "هابطة"} سابقة. هذا وصف لما حدث، وليس توقعًا. اضغط أي منطقة من عقلي لأشرح دليلها.`);
}
let loading = 0;
async function load() {
    const symbol = $("symbol").value, current = ++loading;
    simulated = symbol === "training";
    $("interval-label").hidden = simulated; $("another").hidden = !simulated;
    if (simulated) { candles = E.simulate(420, seed); $("source").textContent = "بيانات تدريب مولّدة بالحاسوب، وليست سعر أصل حقيقي."; return showReading(); }
    $("source").textContent = "جارٍ جلب الشموع…";
    try {
        const data = await api(`market?symbol=${symbol}&interval=${$("interval").value}`);
        if (current !== loading) return;
        candles = data.candles; $("source").textContent = `شموع مكتملة من بيانات Binance العامة، آخر إغلاق ${new Date(candles.at(-1).time).toLocaleDateString("ar-u-nu-latn-ca-gregory")}. للتعليم فقط.`;
        showReading();
    } catch (error) { if (current === loading) { $("symbol").value = "training"; await load(); $("source").textContent = error.message + " هذه بيانات تدريب مولّدة."; } }
}
$("another").onclick = () => { seed = Math.floor(Math.random() * 1e9); void load(); };
$("symbol").onchange = $("interval").onchange = () => void load();

/* Training simulator */
const FEE = 0.1, START = 10000;
const sim = { balance: START, results: [], quality: [], trade: null, candles: [], at: 0, ended: false };
function newSeries() { sim.candles = E.simulate(520, Math.floor(Math.random() * 1e9)); sim.at = 200; sim.ended = false; }
const past = () => sim.candles.slice(0, sim.at);
const REASON = { risk: "مبلغ المخاطرة", stop: "بُعد الوقف", reward: "الهدف مقابل المخاطرة", trend: "الاتفاق مع الاتجاه", cost: "أثر الرسوم" };
function simPlan() {
    const list = past(), atr = E.atr(list).at(-1), side = Number($("sim-form").elements.side.value), stopAtr = Number($("sim-stop").value), reward = Number($("sim-reward").value), riskPercent = Number($("sim-risk").value);
    const entry = sim.trade ? sim.trade.entry : list.at(-1).close, stop = entry - side * stopAtr * atr;
    return { side, stopAtr, reward, riskPercent, entry, stop, target: entry + side * stopAtr * atr * reward, atr };
}
function renderSim() {
    const busy = Boolean(sim.trade), plan = simPlan(), t = sim.trade ?? plan;
    $("sim-risk-out").textContent = num($("sim-risk").value) + "٪"; $("sim-stop-out").textContent = num($("sim-stop").value) + "×"; $("sim-reward-out").textContent = num($("sim-reward").value) + " إلى 1";
    for (const field of $("sim-form").querySelectorAll("input")) field.disabled = busy;
    $("sim-open").disabled = busy;
    const view = innerWidth < 700 ? 45 : 80, list = past(), closes = list.map(c => c.close);
    drawChart($("sim-chart"), list.slice(-view), { ema20: E.ema(closes, 20).slice(-view), ema50: E.ema(closes, 50).slice(-view), levels: [
        { price: t.entry, name: "الدخول", color: "#f4e6cc" }, { price: t.stop, name: "الوقف", color: "#b8402f", dash: "6 4" }, { price: t.target, name: "الهدف", color: "#c4942b", dash: "2 4" }] });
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
    if (stop <= 0 || sim.balance < 100) return report("لا يمكن فتح الصفقة", "انتهى الرصيد الوهمي. حدّث الصفحة لتبدأ من جديد.");
    const size = E.positionSize({ balance: sim.balance, riskPercent: plan.riskPercent, entry, stop, feePercent: FEE });
    const list = past(), closes = list.map(c => c.close), a = E.ema(closes, 20).at(-1), b = E.ema(closes, 50).at(-1);
    const trend = Math.abs(a - b) < plan.atr * 0.5 ? "flat" : a > b ? "up" : "down";
    const grade = E.gradePlan({ side: plan.side, riskPercent: plan.riskPercent, stopAtr: plan.stopAtr, reward: plan.reward, trend, feeShare: size.feeShare });
    sim.trade = { ...plan, entry, stop, target: entry + plan.side * distance * plan.reward, units: size.units, riskMoney: size.riskMoney, feePercent: FEE, bars: 0 };
    sim.quality.push(grade.total);
    const weakest = grade.items.filter(i => i.points < i.max).sort((x, y) => (y.max - y.points) - (x.max - x.points))[0];
    report(`جودة القرار ${grade.total} من 100`, `المبلغ المعرّض للخسارة ${num(size.riskMoney, 0)}. ` + (size.capped ? "قلّصت الحجم لأن الخطة تتجاوز الرصيد. " : "") + (weakest ? `أول ما تراجعه: ${REASON[weakest.id]}.` : "خطة منضبطة. النتيجة الآن مسألة احتمال."), grade.items);
    renderSim();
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
    report(`${done.reason === "stop" ? "وصل السعر إلى الوقف" : done.reason === "target" ? "وصل السعر إلى الهدف" : "انتهت البيانات"}: ${signed(done.r)}R`,
        quality >= 75 ? (win ? "قرار منضبط ونتيجة جيدة. كرّر القرار ولا تتعلق بالنتيجة." : "قرار منضبط خسر، وهذا طبيعي. الخسارة بقيت ضمن ما خططت له.") : (win ? "ربحت بقرار ضعيف. الحظ يعلّم عادات مكلفة، فراجع الخطة." : "القرار نفسه يحتاج تحسينًا. راجع البند الأقل درجة قبل الصفقة التالية."));
}
$("sim-next").onclick = () => advance(1); $("sim-skip").onclick = () => advance(10);
for (const field of $("sim-form").querySelectorAll("input")) field.addEventListener("input", renderSim);

/* Lessons */
let lessonId = null, passed = new Set((store.get("academy-passed") ?? "").split(",").filter(Boolean));
const open = lesson => lesson.free || overview.session;
function renderLessons() {
    $("lesson-list").replaceChildren(...overview.lessons.map(l => {
        const li = el("li"), b = el("button"); b.type = "button"; b.setAttribute("aria-current", String(l.id === lessonId));
        b.append(el("span", l.title), el("small", passed.has(l.id) ? "✓ اجتزته" : open(l) ? l.minutes + " دقائق" : "باشتراك")); b.onclick = () => void showLesson(l.id, true); li.append(b); return li;
    }));
}
async function showLesson(id, focus) {
    lessonId = id; renderLessons();
    const box = $("lesson"), meta = overview.lessons.find(l => l.id === id);
    const head = [el("h3", meta.title), el("p", meta.summary, "lead")];
    const link = (text, href) => { const a = el("a", text, "link"); a.href = href; return a; };
    if (!open(meta)) box.replaceChildren(...head, el("p", "هذا الدرس ضمن الاشتراك. الدروس الثلاثة الأولى مجانية."), link("شاهد الاشتراكات", "#plans"));
    else try {
        const l = await api("lessons/" + id);
        if (lessonId !== id) return;
        const options = el("div", null, "options"), why = el("p"); why.setAttribute("role", "status");
        l.quiz.options.forEach((text, i) => { const b = el("button", text); b.type = "button"; b.onclick = () => {
            [...options.children].forEach((o, j) => { o.disabled = true; if (j === l.quiz.answer) o.className = "right"; else if (j === i) o.className = "wrong"; });
            why.textContent = (i === l.quiz.answer ? "صحيح. " : "ليست هذه. ") + l.quiz.why;
            if (i === l.quiz.answer) { passed.add(id); store.set("academy-passed", [...passed].join(",")); renderLessons(); }
            const next = overview.lessons[overview.lessons.findIndex(x => x.id === id) + 1];
            if (next) { const b2 = el("button", "الدرس التالي: " + next.title); b2.type = "button"; b2.onclick = () => void showLesson(next.id, true); why.after(b2); }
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
        $("r-text").textContent = `قيمة الصفقة ${num(r.value, 0)}، وأقصى خسارة مخططة ${num(r.riskMoney, 2)} مع الرسوم. الوقف على بعد ${num(r.stopPercent)}٪.` + (r.capped ? " قُلّص الحجم حتى لا يتجاوز رصيدك." : "") + " قد تتجاوز الخسارة هذا المبلغ إن قفز السعر فوق الوقف.";
        const row = el("div", null, "streak"); row.setAttribute("aria-hidden", "true"); for (let i = 0; i < Math.min(140, r.lossesToHalf); i++) row.append(el("i"));
        $("r-streak").replaceChildren(el("p", `خسارات متتالية حتى يصل الرصيد إلى النصف: ${r.lossesToHalf}`), row);
    } catch { $("r-units").textContent = "—"; $("r-text").textContent = "أدخل أرقامًا موجبة، واجعل الوقف مختلفًا عن سعر الدخول."; $("r-streak").replaceChildren(); }
}
$("risk-form").oninput = renderRisk; $("risk-form").onsubmit = event => event.preventDefault();

/* Access and questions */
function renderAccess() {
    const s = overview.session;
    $("session-link").textContent = s ? "اشتراكي فعّال" : "لدي رمز";
    $("access-status").textContent = s ? `اشتراكك فعّال حتى ${new Date(s.expiresAt).toLocaleDateString("ar-u-nu-latn-ca-gregory", { dateStyle: "long" })}.` : "";
    $("ask").hidden = !s;
    $("plan-list").replaceChildren(...overview.plans.map(p => {
        const box = el("article", null, "plan" + (p.id === "trial" ? " main" : "")), list = el("ul"); p.features.forEach(f => list.append(el("li", f)));
        const price = el("p"); price.append(el("strong", p.price ? "$" + p.price : "مجاني"), p.price ? " " + p.period : "");
        box.append(el("h3", p.name), price, list);
        if (p.price && overview.storeUrl) { const a = el("a", "اشترك من المتجر", "link"); a.href = overview.storeUrl; a.style.color = "inherit"; box.append(a); } else if (p.price) box.append(el("p", "البيع عبر المتجر قريبًا."));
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
    const button = event.target.querySelector("button"), out = $("reply"); button.disabled = true; out.textContent = "البروفيسور يفكّر…"; professor?.speak(true);
    try {
        const { id, remaining } = await api("questions", { question: $("question").value });
        for (let i = 0; ; i++) {
            await new Promise(done => setTimeout(done, 6000));
            const answer = await api("questions/" + id);
            if (answer.status === "done") { out.textContent = answer.text + `\n\nإجابة آلية للتعليم وقد تخطئ. بقي لك اليوم ${remaining} أسئلة.`; break; }
            if (answer.status === "failed" || i > 25) throw new Error("لم تصل الإجابة. حاول بعد قليل.");
        }
    } catch (error) { out.textContent = error.message; } finally { button.disabled = false; professor?.speak(false); }
};
async function refresh() {
    overview = await api("overview");
    if (token && !overview.session) { token = null; store.set("academy-token", null); }
    renderAccess(); renderLessons();
}

/* Trading room: the desk engine decides, the 3D floor plays it */
const SKILLS = {
    MARKET_SCREENER: ["المنقّب", "screener", "يفحص كل الأسواق بالقواعد نفسها، ولا يخفف قاعدة لأجل مرشح."],
    TRADE_ANALYST: ["المحلّل", "analyst", "يطلب ثلاث قراءات متفقة من أربع قبل أي خطة."],
    MARKET_WATCHER: ["الراصد", "alerts و news", "يحوّل الخطة إلى مستويات واضحة، وكل تنبيه يعمل مرة واحدة."],
    BUDGET_PLANNER: ["المخطّط", "budget و rebalance", "يخاطر بـ 1٪ من الحساب، ولا يضع أكثر من ربعه في سوق واحد."],
    RISK_GATEKEEPER: ["الحارس", "risk", "سبعة بنود. فشل بند واحد يمنع الأمر."],
    PAPER_BROKER: ["المنفّذ", "broker", "يكتب التذكرة وينفذها ورقيًا فقط، عند افتتاح الشمعة التالية."]
};
for (const [name, skill, rule] of Object.values(SKILLS)) { const tr = el("tr"); tr.append(el("td", name), el("td", "Trader " + skill), el("td", rule)); $("skills").append(tr); }
const css = c => "#" + c.toString(16).padStart(6, "0");
let desk, script = null, step = -1, phase = "work", elapsed = 0, playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
function renderCrew(id) {
    $("crew").replaceChildren(...AGENTS.map(a => {
        const b = el("button"), line = script?.steps.findIndex(s => s.agent === a.id) ?? -1; b.type = "button"; b.style.setProperty("--tone", css(a.color)); b.setAttribute("aria-pressed", String(a.id === id));
        b.append(el("b", a.name), el("span", a.id === id ? (phase === "work" ? "يعمل على مكتبه" : phase === "deliver" ? "يحمل النتيجة إلى الطاولة" : "يعرض النتيجة") : line >= 0 && line < step ? "أنهى دوره" : "ينتظر دوره"));
        b.onclick = () => jump(a.id); return b;
    }));
}
function renderRoom() {
    const v = desk.view();
    $("hud-equity").textContent = num(v.equity, 0); $("hud-cycle").textContent = v.cycle; $("hud-open").textContent = v.positions;
    const box = $("room-chart"), W = box.clientWidth, H = box.clientHeight, c = desk.curve; box.replaceChildren();
    if (W > 50) {
        const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "قيمة حساب الغرفة الوهمي مقارنة بالشراء والاحتفاظ" }, box), all = c.flatMap(p => [p.equity, p.benchmark]), pad = Math.max(500, (Math.max(...all) - Math.min(...all)) * 0.12);
        const hi = Math.max(...all) + pad, lo = Math.min(...all) - pad, plot = W - 74, y = q => 10 + (hi - q) / (hi - lo) * (H - 40), x = i => (c.length < 2 ? 4 : 4 + i / (c.length - 1) * (plot - 10));
        for (let i = 0; i < 5; i++) { const q = lo + (hi - lo) * i / 4; svg("line", { x1: 0, x2: plot, y1: y(q), y2: y(q), stroke: "#cdbca3", "stroke-width": 0.8 }, root); svg("text", { x: plot + 8, y: y(q) + 4 }, root).textContent = num(q, 0); }
        for (const [k, attrs] of [["benchmark", { stroke: "#6a533d", "stroke-dasharray": "6 4" }], ["equity", { stroke: "#b8402f" }]]) { svg("path", { d: c.map((p, i) => (i ? "L" : "M") + x(i) + "," + y(p[k])).join(""), fill: "none", "stroke-width": 2.5, ...attrs }, root); svg("circle", { cx: x(c.length - 1), cy: y(c.at(-1)[k]), r: 4, fill: attrs.stroke }, root); }
        svg("text", { x: 0, y: H - 6 }, root).textContent = "البداية"; svg("text", { x: plot, y: H - 6, "text-anchor": "end" }, root).textContent = "الدورة " + v.cycle;
        const tip = el("div", null, "tip"); tip.hidden = true; tip.dir = "rtl"; box.append(tip);
        root.onpointermove = event => { const i = Math.round((event.clientX - root.getBoundingClientRect().left - 4) / (plot - 10) * (c.length - 1)); tip.hidden = !c[i]; if (c[i]) tip.textContent = `الدورة ${i}: الغرفة ${num(c[i].equity, 0)} · الاحتفاظ ${num(c[i].benchmark, 0)}`; };
        root.onpointerleave = () => { tip.hidden = true; };
    }
    const word = { PASS: "صفقة ورقية", BLOCK: "منعها الحارس", WAIT: "انتظار" };
    $("room-log").replaceChildren(...(desk.log.length ? desk.log.slice(0, 7).map(l => { const li = el("li"); li.append(el("span", `الدورة ${l.cycle}: ${l.name}`), el("b", word[l.verdict]), ...(l.detail || l.exits.length ? [el("small", [l.detail && "البند: " + l.detail, ...l.exits.map(x => `أُغلق ${x.name} ${signed(x.r, 1)}R`)].filter(Boolean).join(" · "))] : [])); return li; }) : [el("li", "تبدأ الدورة الأولى الآن.")]));
}
const isReal = () => $("room-markets").value === "real";
function roomNote() { $("journal-note").textContent = (isReal() ? "إعادة تشغيل لشموع يومية سابقة من بيانات Binance العامة، بحساب وهمي ورسوم 0.1٪. " : "أسواق بأسماء خيالية وأسعار مولّدة، وحساب وهمي برسوم 0.1٪. الاتجاهات المولّدة أوضح من الواقع، فلا تقس عليها أي ربح. ") + "لا يتصل الوكلاء بأي وسيط ولا ينفذون أوامر حقيقية."; }
async function openRoom() {
    let markets = D.trainingMarkets(Math.floor(Math.random() * 1e6)), start;
    if (isReal()) try {
        const names = Object.entries(overview.market.symbols), data = await Promise.all(names.map(([id]) => api(`market?symbol=${id}&interval=1d`)));
        markets = data.map((d, i) => ({ id: names[i][0], name: names[i][1], candles: d.candles }));
    } catch (error) { $("room-markets").value = "training"; roomNote(); $("journal-note").textContent = error.message + " " + $("journal-note").textContent; }
    desk = D.createDesk({ markets, start }); script = null; step = -1; elapsed = 0; roomNote(); stageStep();
}
function showScene() {
    const s = script.steps[step], agent = AGENTS.find(a => a.id === s.agent);
    $("line-name").textContent = agent?.name ?? "البروفيسور"; $("line-text").textContent = s.text; $("line-name").parentElement.parentElement.style.setProperty("--tone", agent ? css(agent.color) : "#e6bd6c");
    $("line-checks").replaceChildren(...(phase === "work" ? [] : s.checks ?? []).map(c => el("li", (c.pass ? "✓ " : "✕ ") + c.name, c.pass ? "" : "no")));
    $("stage").dataset.shot = desk.view().cycle === 1 && step === 0 && phase === "work" ? "open" : "close";
    renderCrew(s.agent); floor?.act(s.agent, phase, phase === "table" ? s.verdict : null);
}
function stageStep() {
    step++; phase = "work"; elapsed = 0;
    if (!script || step >= script.steps.length) {
        const before = desk.view().at; script = desk.runCycle(); step = 0;
        if (!script) return void openRoom();
        floor?.setMarkets(desk.markets, before); const list = script.market.candles.slice(0, before), plan = script.steps.find(s => s.verdict && s.checks);
        const last = list.at(-1).close, atr = script.reading.atr; floor?.setHologram(list, plan ? [last - atr * D.RULES.stopAtr, last + atr * D.RULES.stopAtr * D.RULES.reward] : null);
        renderRoom();
    }
    showScene();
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
    if (playing && stageVisible && !document.hidden && script && $("stage").dataset.mode === "cinema") { elapsed += passedTime; progress(); }
}, 100);
function setPlaying(on) { playing = on; $("play").textContent = on ? "إيقاف العرض" : "تشغيل العرض"; floor?.setRunning(on || $("stage").dataset.mode === "professor"); }
$("play").onclick = () => setPlaying(!playing);
$("next").onclick = () => { stageStep(); floor?.redraw(); };
$("room-markets").onchange = () => void openRoom();
$("full").hidden = !document.fullscreenEnabled;
$("full").onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : $("stage").requestFullscreen()).catch(() => { $("full").hidden = true; }); };
document.addEventListener("fullscreenchange", () => { $("full").textContent = document.fullscreenElement ? "خروج" : "ملء الشاشة"; });
function setMode(mode) {
    $("stage").dataset.mode = mode;
    for (const m of ["cinema", "professor"]) $("mode-" + m).setAttribute("aria-pressed", String(m === mode));
    floor?.setMode(mode); floor?.setRunning(playing || mode === "professor");
    if (mode === "professor") choose(chosen); else { window.speechSynthesis?.cancel(); showScene(); }
}
$("mode-cinema").onclick = () => setMode("cinema"); $("mode-professor").onclick = () => setMode("professor");

/* Start: everything that needs no server works first */
floor = createTradingFloor($("professor")); professor = floor?.professor ?? null; window.academyFloor = floor;
$("professor").addEventListener("region", event => { setMode("professor"); choose(event.detail); });
$("professor").addEventListener("agent", event => jump(event.detail));
if (!floor) $("professor").hidden = true;
$("symbol").replaceChildren(new Option("شارت تدريبي", "training"));
newSeries(); renderRisk(); offerVoice(); await load(); renderSim(); await openRoom(); setPlaying(playing);
report("جاهز للتدريب", "حدد الجهة والمخاطرة والوقف، ثم افتح الصفقة وتقدّم شمعة شمعة. المدخل هو افتتاح الشمعة التالية، والرسوم 0.1٪ لكل تنفيذ.");
let size = innerWidth;
addEventListener("resize", () => { if (size !== innerWidth) { size = innerWidth; renderChart(); renderSim(); renderRoom(); } });
try {
    await refresh();
    for (const [id, name] of Object.entries(overview.market?.symbols ?? {})) $("symbol").append(new Option(name, id));
    if (overview.market) $("room-markets").append(new Option("شموع حقيقية سابقة", "real"));
    await showLesson(overview.lessons[0].id);
} catch (error) { $("lesson").replaceChildren(el("h3", "تعذّر تحميل الدروس"), el("p", error.message)); }
