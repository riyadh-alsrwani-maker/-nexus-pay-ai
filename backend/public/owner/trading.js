"use strict";

window.tradingDeskUI = (() => {
    const form = element("trading-form");
    const status = element("trading-status");
    const results = element("trading-results");
    const ledger = element("trading-ledger");
    const ledgerStatus = element("trading-ledger-status");
    const scorecard = element("trading-scorecard");
    const number = new Intl.NumberFormat("ar", { maximumFractionDigits: 6 });
    const short = new Intl.NumberFormat("ar", { maximumFractionDigits: 2 });
    const percent = new Intl.NumberFormat("ar", { style: "percent", maximumFractionDigits: 1 });
    const stances = { bullish: "صاعد", bearish: "هابط", neutral: "محايد" };
    const levels = { low: "منخفض", medium: "متوسط", high: "مرتفع" };
    const svgNamespace = "http://www.w3.org/2000/svg";
    let directory;

    function make(tag, className, content) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (content !== undefined) node.textContent = content;
        return node;
    }

    // Accepts a JSON array, or one candle per line as high,low,close, time,high,low,close or time,open,high,low,close,volume.
    function parseCandles(source) {
        const trimmed = source.trim();
        if (trimmed.startsWith("[")) {
            try { return JSON.parse(trimmed); }
            catch { throw Error("أدخل شموعًا بصيغة JSON صالحة."); }
        }
        const rows = trimmed.split(/\r?\n/).map(row => row.trim()).filter(Boolean);
        if (rows.length && /[A-Za-z]{3,}/.test(rows[0].replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/, ""))) rows.shift();
        return rows.map((row, index) => {
            const cells = row.split(/[,;\t]/).map(cell => cell.trim());
            const layout = { 3: [undefined, cells], 4: [cells[0], cells.slice(1)], 6: [cells[0], cells.slice(2, 5)] }[cells.length];
            if (!layout) throw Error("السطر " + (index + 1) + ": استخدم high,low,close أو time,high,low,close.");
            const [time, values] = layout;
            const [high, low, close] = values.map(Number);
            if (![high, low, close].every(Number.isFinite)) throw Error("السطر " + (index + 1) + ": القيم يجب أن تكون أرقامًا.");
            return time === undefined ? { high, low, close } : { time, high, low, close };
        });
    }

    function suppliedContext() {
        const context = {};
        for (const [key, id] of [["macro", "trading-macro"], ["sentiment", "trading-sentiment"]]) {
            const raw = element(id).value.trim();
            if (raw !== "") context[key] = { score: Number(raw) };
        }
        return Object.keys(context).length ? context : undefined;
    }

    const exampleStart = Date.UTC(2026, 0, 1);
    function exampleCandles(from, count) {
        const round = value => Math.round(value * 100) / 100;
        return Array.from({ length: count }, (_, offset) => {
            const index = from + offset;
            const close = 100 + index * 0.15 + 4 * Math.sin(index / 6) + 1.5 * Math.sin(index / 2.3);
            return { time: new Date(exampleStart + index * 3600000).toISOString(),
                high: round(close + 0.8 + 0.3 * Math.abs(Math.sin(index))), low: round(close - 0.8 - 0.3 * Math.abs(Math.cos(index))), close: round(close) };
        });
    }

    function consensusCard(analysis) {
        const { stance, score, agreement, conflict, weightsUsed } = analysis.consensus;
        const nameOf = id => analysis.signals.find(signal => signal.id === id)?.name.ar ?? id;
        const weighted = Object.entries(weightsUsed).filter(([, weight]) => weight !== 1).map(([id, weight]) => nameOf(id) + " ×" + short.format(weight));
        const card = summaryCard("الإجماع · " + analysis.symbol, [
            ["درجة الإجماع", short.format(score)],
            ["اتفاق الإشارات الاتجاهية", agreement === null ? "غير متاح" : percent.format(agreement)],
            ["عدد الإشارات", String(analysis.consensus.signalCount)],
            ["تضارب قوي بين البروفيسورات", conflict ? "نعم، راجع الأسباب" : "لا"],
            ["الأوزان", weighted.length ? weighted.join("، ") : "متساوية"],
            ["آخر شمعة", analysis.asOf ?? "بلا وقت"]
        ]);
        const verdict = make("p", "trading-verdict", stances[stance]);
        verdict.dataset.stance = stance;
        const gauge = make("div", "trading-gauge");
        gauge.setAttribute("dir", "ltr");
        gauge.setAttribute("role", "img");
        gauge.setAttribute("aria-label", "درجة الإجماع " + short.format(score) + " على مقياس من -1 (هابط) إلى 1 (صاعد)");
        const track = make("div", "trading-track");
        const marker = make("i", "trading-marker");
        marker.style.setProperty("--position", ((score + 1) / 2 * 100).toFixed(1) + "%");
        track.append(marker);
        gauge.append(make("span", "", stances.bearish), track, make("span", "", stances.bullish));
        card.className += " trading-consensus";
        card.querySelector("h3").after(verdict, gauge);
        return card;
    }

    function chartCard(chart) {
        const card = make("article", "summary-card trading-chart");
        card.append(make("h3", "", "السعر والمتوسطات ونطاق بولنجر"));
        const width = 640;
        const height = 240;
        const margin = 8;
        const finite = [...chart.close, ...chart.upper, ...chart.lower].filter(Number.isFinite);
        const low = Math.min(...finite);
        const span = Math.max(...finite) - low || 1;
        const x = index => margin + index * (width - 2 * margin) / Math.max(1, chart.close.length - 1);
        const y = value => height - margin - (value - low) / span * (height - 2 * margin);
        const svg = document.createElementNS(svgNamespace, "svg");
        svg.setAttribute("viewBox", "0 0 " + width + " " + height);
        svg.setAttribute("class", "trading-svg");
        svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", "رسم خطي لآخر " + chart.close.length + " إغلاقًا مع EMA12 وEMA26 ونطاق بولنجر");
        for (const [series, className] of [[chart.upper, "band"], [chart.lower, "band"], [chart.ema26, "slow"], [chart.ema12, "fast"], [chart.close, "close"]]) {
            const points = series.flatMap((value, index) => Number.isFinite(value) ? [x(index).toFixed(1) + "," + y(value).toFixed(1)] : []);
            if (points.length < 2) continue;
            const line = document.createElementNS(svgNamespace, "polyline");
            line.setAttribute("points", points.join(" "));
            line.setAttribute("class", className);
            svg.append(line);
        }
        const wrapper = make("div", "trading-svg-wrap");
        wrapper.setAttribute("dir", "ltr");
        wrapper.append(svg);
        const legend = make("ul", "trading-legend");
        for (const [className, label] of [["close", "الإغلاق"], ["fast", "EMA12"], ["slow", "EMA26"], ["band", "نطاق بولنجر"]]) {
            const item = make("li", "", label);
            item.dataset.line = className;
            legend.append(item);
        }
        card.append(wrapper, legend);
        return card;
    }

    function signalCard(signal) {
        const card = make("article", "summary-card trading-signal");
        card.dataset.stance = signal.stance;
        const badge = make("span", "trading-badge", stances[signal.stance]);
        badge.dataset.stance = signal.stance;
        const heading = make("h3", "", signal.name.ar);
        heading.append(" ", badge);
        const confidence = make("progress");
        confidence.max = 1;
        confidence.value = signal.confidence;
        confidence.setAttribute("aria-label", "الثقة " + percent.format(signal.confidence));
        const reasons = make("ul");
        for (const line of signal.rationale) reasons.append(make("li", "", line.ar));
        const details = make("dl");
        const rows = [["مستوى الإلغاء", signal.invalidation === null ? "غير محدد" : number.format(signal.invalidation)],
            ["الأفق", signal.horizonBars + " شموع"]];
        if (signal.source === "supplied_context") rows.push(["المصدر", "درجة أدخلتها أنت"]);
        for (const [label, value] of rows) {
            const term = make("dt", "", label);
            const description = make("dd");
            description.append(make("bdi", "", value));
            details.append(term, description);
        }
        card.append(heading, make("p", "trading-specialty", signal.specialty.ar), make("p", "trading-confidence", "الثقة " + percent.format(signal.confidence)),
            confidence, reasons, details);
        return card;
    }

    function render(analysis) {
        const { indicators, riskPlan } = analysis;
        const risk = analysis.signals.find(signal => signal.id === "risk");
        const board = make("div", "trading-board");
        const top = make("div", "trading-top");
        top.append(consensusCard(analysis), chartCard(analysis.chart));
        const signals = make("div", "summary-grid");
        signals.append(...analysis.signals.map(signalCard));
        const numbers = make("div", "summary-grid");
        numbers.append(
            summaryCard("خطة المخاطر الورقية", [
                ["مستوى التقلب", risk ? levels[risk.evidence.riskLevel] : "غير متاح"],
                ["ATR14", number.format(riskPlan.atr14)],
                ["مسافة الوقف (2×ATR)", number.format(riskPlan.stopDistance) + " (" + percent.format(riskPlan.stopDistanceFraction) + ")"],
                ["وقف افتراضي للشراء", number.format(riskPlan.longStop)],
                ["وقف افتراضي للبيع", number.format(riskPlan.shortStop)],
                ["أقصى تراجع في النافذة", percent.format(indicators.maxDrawdown)]
            ]),
            summaryCard("المؤشرات الحالية", [
                ["الإغلاق الأخير", number.format(analysis.price)],
                ["EMA12 / EMA26 / EMA50", [indicators.ema12, indicators.ema26, indicators.ema50].map(value => short.format(value)).join(" / ")],
                ["RSI14", short.format(indicators.rsi14)],
                ["هيستوغرام MACD", number.format(indicators.macd.histogram)],
                ["المؤشر العشوائي K / D", short.format(indicators.stochastic.k) + " / " + short.format(indicators.stochastic.d)],
                ["موضع السعر في نطاق بولنجر / عرض النطاق", short.format(indicators.bollinger.percentB) + " / " + percent.format(indicators.bollinger.bandwidth)]
            ])
        );
        board.append(top, signals, numbers);
        if (analysis.skipped.length) {
            board.append(make("p", "trading-skipped", "لم تشارك: " + analysis.skipped.map(item => item.name.ar).join("، ") + " (أدخل درجتها لتنضم إلى الإجماع)."));
        }
        board.append(make("p", "trading-notice", analysis.notice.ar));
        results.replaceChildren(board);
    }

    async function professorNames() {
        directory ??= (await request("trading/professors")).professors;
        return new Map(directory.map(professor => [professor.id, professor.name.ar]));
    }

    async function loadScorecard() {
        const session = token;
        try {
            const [card, names] = await Promise.all([request("trading/scorecard"), professorNames()]);
            if (session !== token) return;
            if (!card.professors.length) {
                scorecard.replaceChildren(make("p", "", "لا توجد إشارات مسجّلة بعد. فعّل خيار التسجيل عند التحليل."));
                return;
            }
            const table = make("table", "trading-table");
            const head = make("tr");
            for (const label of ["البروفيسور", "مقيَّمة", "معلّقة", "نسبة الإصابة", "متوسط العائد", "الوزن في الإجماع"]) {
                const cell = make("th", "", label);
                cell.scope = "col";
                head.append(cell);
            }
            table.append(make("caption", "", "أداء كل بروفيسور على إشاراته المسجّلة"), make("thead"), make("tbody"));
            table.tHead.append(head);
            for (const item of card.professors) {
                const row = make("tr");
                row.append(...[names.get(item.id) ?? item.id, String(item.settled), String(item.pending),
                    item.hitRate === null ? "—" : percent.format(item.hitRate), item.averageReturn === null ? "—" : percent.format(item.averageReturn),
                    item.settled < card.minimumSettled ? "1 (يلزم " + card.minimumSettled + " إشارات مقيَّمة)" : short.format(item.weight)]
                    .map(value => make("td", "", value)));
                table.tBodies[0].append(row);
            }
            const wrapper = make("div", "trading-table-wrap");
            wrapper.append(table);
            scorecard.replaceChildren(wrapper);
        } catch (error) {
            if (session !== token) return;
            scorecard.replaceChildren();
            ledgerStatus.textContent = error.message === "Signal ledger is not configured"
                ? "سجل الأداء غير مفعّل على الخادم. حدّد المسار NEXUS_TRADING_LEDGER_PATH لتفعيله." : error.message;
        }
    }

    element("trading-example").onclick = () => {
        element("trading-symbol").value = "DEMO";
        element("trading-timeframe").value = "1h";
        element("trading-candles").value = JSON.stringify(exampleCandles(0, 120));
        element("trading-settle-candles").value = JSON.stringify(exampleCandles(120, 12));
        results.replaceChildren();
        status.textContent = "تم تحميل بيانات اصطناعية. اضغط حلّل السوق، وفعّل التسجيل لتجربة سجل الأداء.";
        element("trading-candles").focus();
    };

    action("trading-form", "submit", async () => {
        const session = token;
        const body = { symbol: element("trading-symbol").value, timeframe: element("trading-timeframe").value,
            candles: parseCandles(element("trading-candles").value) };
        const context = suppliedContext();
        if (context) body.context = context;
        if (element("trading-record").checked) body.record = true;
        results.replaceChildren();
        const analysis = await request("trading/analyze", { body });
        if (session !== token) return;
        render(analysis);
        status.textContent = body.record ? "اكتمل التحليل وسُجّلت " + analysis.ledger.recorded + " إشارة جديدة. التنفيذ ورقي." : "اكتمل التحليل من البيانات المدخلة. التنفيذ ورقي.";
        if (body.record && ledger.open) await loadScorecard();
    }, "trading-status", "جارٍ تحليل السوق…");

    action("trading-settle-form", "submit", async () => {
        const session = token;
        const result = await request("trading/settle", { body: { symbol: element("trading-symbol").value,
            timeframe: element("trading-timeframe").value, candles: parseCandles(element("trading-settle-candles").value) } });
        if (session !== token) return;
        await loadScorecard();
        if (session === token) ledgerStatus.textContent = "قُيِّمت " + result.settled + " إشارة، وبقيت " + result.waiting + " معلّقة تنتظر شموعًا إضافية.";
    }, "trading-ledger-status", "جارٍ تقييم الإشارات…");

    ledger.addEventListener("toggle", () => { if (ledger.open) loadScorecard(); });
    element("trading-scorecard-refresh").onclick = () => { ledgerStatus.replaceChildren(); loadScorecard(); };

    // Candles pushed by the MT5 Expert Advisor.
    const feedSelect = element("trading-feed-series");
    const feedStatus = element("trading-feed-status");
    let loadedFeed = null;

    async function refreshFeed() {
        const session = token;
        try {
            const { enabled, series } = await request("market/symbols");
            if (session !== token) return;
            if (!enabled) {
                feedSelect.replaceChildren(new Option("غير مفعّل على الخادم", ""));
                feedStatus.textContent = "مخزن الشموع غير مفعّل. حدّد NEXUS_EXECUTION_LEDGER_PATH أو NEXUS_MARKET_DATA_PATH.";
                return;
            }
            feedSelect.replaceChildren(...(series.length ? series.map(item => new Option(
                item.symbol + " · " + item.timeframe + " · " + item.count + " شمعة" + (item.stale ? " · متقادمة" : ""), item.symbol + "|" + item.timeframe))
                : [new Option("لا توجد سلاسل بعد: شغّل برنامج EA", "")]));
            feedStatus.textContent = series.length ? "" : "لم يصل أي شمعة من MT5 بعد.";
        } catch (error) {
            if (session === token) feedStatus.textContent = error.message;
        }
    }

    async function fetchFeed() {
        const [symbol, timeframe] = feedSelect.value.split("|");
        if (!symbol) throw Error("اختر سلسلة شموع أولاً.");
        const session = token;
        const feed = await request("market/candles?symbol=" + encodeURIComponent(symbol) + "&timeframe=" + encodeURIComponent(timeframe) + "&limit=250");
        if (session !== token) throw Error("انتهت الجلسة.");
        element("trading-symbol").value = symbol;
        element("trading-timeframe").value = timeframe;
        const state = feed.stale
            ? "تنبيه: الأسعار متقادمة (آخر شمعة مغلقة قبل " + feed.ageMinutes + " دقيقة). قد يكون السوق مغلقًا أو برنامج EA متوقفًا، فلا تعتمد أمرًا بناءً عليها."
            : "الأسعار حديثة (آخر شمعة مغلقة قبل " + feed.ageMinutes + " دقيقة).";
        feedStatus.textContent = "حُمّلت " + feed.count + " شمعة لـ" + symbol + ". " + state;
        return feed;
    }

    element("trading-feed-load").onclick = async () => {
        try {
            const feed = await fetchFeed();
            const target = element("trading-candles");
            target.value = JSON.stringify(feed.candles);
            loadedFeed = { stale: feed.stale, text: target.value };
            results.replaceChildren();
        } catch (error) {
            feedStatus.textContent = error.message;
        }
    };
    element("trading-feed-settle").onclick = async () => {
        try {
            const feed = await fetchFeed();
            element("trading-settle-candles").value = JSON.stringify(feed.candles);
        } catch (error) {
            ledgerStatus.textContent = error.message;
        }
    };
    element("trading-feed-refresh").onclick = refreshFeed;
    document.querySelector('.workspace-nav a[href="#workspace-trading"]').addEventListener("click", refreshFeed);

    // True while the form still holds MT5 candles that were stale when loaded.
    const feedIsStale = () => Boolean(loadedFeed?.stale) && element("trading-candles").value === loadedFeed.text;

    // The analysis request exactly as the form describes it, shared with the execution panel.
    function readAnalysisInput() {
        const body = { symbol: element("trading-symbol").value, timeframe: element("trading-timeframe").value,
            candles: parseCandles(element("trading-candles").value) };
        const context = suppliedContext();
        if (context) body.context = context;
        return body;
    }

    return { readAnalysisInput, feedIsStale, clear() {
        form.reset();
        element("trading-settle-form").reset();
        status.replaceChildren();
        results.replaceChildren();
        ledgerStatus.replaceChildren();
        scorecard.replaceChildren();
        ledger.open = false;
        directory = undefined;
        loadedFeed = null;
        feedStatus.replaceChildren();
        feedSelect.replaceChildren(new Option("لا توجد سلاسل بعد", ""));
    } };
})();
