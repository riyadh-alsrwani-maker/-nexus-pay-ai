"use strict";

// The opening chart: one invented trade, told in five steps. It teaches the method and shows no real price or result.
(() => {
    const $ = id => document.getElementById(id), SVG = "http://www.w3.org/2000/svg";
    const STEP_MS = 2600, NARROW = 700, PRICES = { low: 25, high: 82 };
    const QUIET = [40, 38, 41, 39, 36, 37, 34, 35, 32, 33, 31, 34, 33, 36, 34, 35, 33, 32, 34, 33, 35, 34, 33, 35];
    const PUSH = 44, TARGET = 76, FIRST_STOP = 32;
    // The stop only ever moves closer to the price, and each ending closes on the stop.
    const ENDINGS = {
        up: { closes: [48, 53, 51, 58, 63, 60, 53], stops: [32, 37, 42, 42, 48, 53, 53], exit: "رجع السعر إلى وقف الخسارة، فأُغلقت الصفقة. يرتاح البوت 5 دقائق، ثم يبحث عن التالية." },
        down: { closes: [46, 42, 43, 38, 32], stops: [32, 32, 32, 32, 32], exit: "انعكس السعر ولمس وقف الخسارة، فأُغلقت الصفقة بخسارة. الحجم لا يكبر بعدها." }
    };
    const STEPS = [
        ["يقرأ كل شمعة دقيقة", "يتابع سعر الذهب، وينتظر اندفاعًا واضحًا قبل أي خطوة."],
        ["يراجع الفرصة بالذكاء الاصطناعي", "يعرضها عليه، فيوافق على الدخول أو يتركها ويبحث عن غيرها."],
        ["يرسل الأمر ومعه وقف خسارة وهدف", "الحجم بعدد العقود الذي اخترته، والأمر يصل إلى MT5 عندك."],
        ["يقرّب وقف الخسارة", "كلما تحرك السعر مع الصفقة، لحق به وقف الخسارة. ولا يبتعد عنه أبدًا."],
        ["يخرج ويبحث عن التالية", ""]
    ];
    const buttons = [...document.querySelectorAll("#steps button")], svg = $("chart"), card = $("trade-card");
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    let step = 0, ending = "up", timer = null;

    function add(name, attributes, text) {
        const node = document.createElementNS(SVG, name);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        if (text) node.textContent = text;
        return node;
    }
    function candlesFor(narrow) {
        const { closes } = ENDINGS[ending], quiet = narrow ? QUIET.slice(-11) : QUIET;
        const shown = [0, 1, 2, closes.length - 1, closes.length][step];
        const all = [...quiet, PUSH, ...closes];
        const count = quiet.length + (step === 0 ? 0 : step === 1 ? 1 : 1 + (step === 2 ? 1 : shown));
        const candles = all.slice(0, count).map((close, i) => {
            const open = i ? all[i - 1] : close + 2, wick = 1 + (i * 7 % 4) * 0.7;
            return { open, close, high: Math.max(open, close) + wick, low: Math.max(Math.min(open, close) - (i * 5 % 3) * 0.8, i > quiet.length ? FIRST_STOP : 0) };
        });
        return { candles, entry: quiet.length + 1, slots: quiet.length + 1 + ENDINGS.up.closes.length };
    }
    function drawCandle(candle, x, y, width, kind, delay) {
        const top = y(Math.max(candle.open, candle.close)), height = Math.max(3, y(Math.min(candle.open, candle.close)) - top);
        const group = add("g", { class: `candle ${kind}`, style: `animation-delay:${delay}ms` });
        group.append(add("line", { x1: x, x2: x, y1: y(candle.high), y2: y(candle.low) }), add("rect", { x: x - width / 2, y: top, width, height }));
        return group;
    }
    function drawLevels(parts, { x, y, entry, last, right, pitch }) {
        const { stops } = ENDINGS[ending], start = x(entry) - pitch / 2;
        const level = (price, name, text) => parts.push(add("line", { class: `level ${name}`, x1: start, x2: right, y1: y(price), y2: y(price) }), add("text", { class: `tag ${name}`, x: right + 8, y: y(price) + 5 }, text));
        level(TARGET, "target", "الهدف");
        level(PUSH, "entry", "الدخول");
        const until = Math.max(0, last - entry);
        let path = `M${start} ${y(FIRST_STOP)}`;
        for (let i = 0; i <= until; i++) path += `V${y(stops[i])}H${start + pitch * (i + 1)}`;
        const stop = stops[until];
        parts.push(add("path", { class: "stop", d: path }));
        if (step < 4) parts.push(add("line", { class: "level stop-ahead", x1: start + pitch * (until + 1), x2: right, y1: y(stop), y2: y(stop) }));
        // On the way up the stop can pass close to the entry line; keep the two labels apart.
        const gap = y(PUSH) - y(stop), shift = Math.abs(gap) < 22 ? (gap > 0 ? -(22 - gap) : 22 + gap) : 0;
        parts.push(add("text", { class: "tag stop-tag", x: right + 8, y: y(stop) + 5 + shift }, "وقف الخسارة"));
    }
    function draw(animateFrom = Infinity) {
        const { width, height } = svg.getBoundingClientRect();
        if (!width || !height) return;
        const narrow = width < NARROW, right = width - (narrow ? 104 : 132);
        const { candles, entry, slots } = candlesFor(narrow), pitch = right / slots, last = candles.length - 1;
        const x = i => pitch * (i + 0.5), y = price => 12 + (PRICES.high - price) / (PRICES.high - PRICES.low) * (height - 24);
        const parts = [];
        for (let price = 30; price <= 80; price += 10) parts.push(add("line", { class: "grid", x1: 0, x2: width, y1: y(price), y2: y(price) }));
        if (step >= 2) drawLevels(parts, { x, y, entry, last, right, pitch });
        candles.forEach((candle, i) => {
            const kind = i === entry ? "lit" : candle.close >= candle.open ? "rise" : "fall", fresh = i >= animateFrom;
            parts.push(drawCandle(candle, x(i), y, pitch * 0.56, fresh ? `${kind} fresh` : kind, fresh ? (i - animateFrom) * 170 : 0));
        });
        const node = { x: x(last), y: y(candles[last].close) }, box = card.getBoundingClientRect(), frame = svg.getBoundingClientRect();
        if (!narrow) parts.push(add("path", { class: "wire", d: `M${box.right - frame.left} ${box.top + box.height / 2 - frame.top}H${node.x}V${node.y - 9}` }));
        parts.push(add("circle", { class: "node", cx: node.x, cy: node.y, r: 6 }));
        svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
        svg.replaceChildren(...parts);
        svg.dataset.count = String(candles.length);
    }
    function show(next) {
        const before = Number(svg.dataset.count ?? 0), forward = next > step;
        step = next;
        const [title, text] = STEPS[step];
        $("trade-title").textContent = title;
        $("trade-text").textContent = text || ENDINGS[ending].exit;
        buttons.forEach((button, i) => { if (i === step) button.setAttribute("aria-current", "step"); else button.removeAttribute("aria-current"); });
        $("endings").hidden = step < 3;
        draw(forward ? before : Infinity);
    }
    function pause() {
        clearInterval(timer);
        timer = null;
        $("play").textContent = "شغّل المثال";
        card.setAttribute("aria-live", "polite");
    }
    function play() {
        clearInterval(timer);
        card.removeAttribute("aria-live"); // a running example should not talk over the page
        $("play").textContent = "أوقف المثال";
        show(0);
        timer = setInterval(() => { show(step + 1); if (step === STEPS.length - 1) pause(); }, STEP_MS);
    }

    buttons.forEach((button, i) => { button.onclick = () => { pause(); show(i); }; });
    $("play").onclick = () => { if (timer) pause(); else play(); };
    $("endings").addEventListener("change", event => { pause(); ending = event.target.value; show(step); });
    new ResizeObserver(() => draw()).observe(svg);
    document.fonts?.ready.then(() => draw());

    if (calm.matches) show(STEPS.length - 1);
    else {
        show(0);
        const seen = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            seen.disconnect();
            if (step === 0) play();
        }, { threshold: 0.4 });
        seen.observe(svg);
    }
})();
