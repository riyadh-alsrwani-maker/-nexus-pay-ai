"use strict";

// The trading room: eight agents pass one paper idea along a fixed line of rules, on candles the page supplies, and an auditor judges the record.
// Rules follow the Trader skill pack and the Day Trader method (entry timer, exit plan, time machine, day limits). Paper money only.
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./engine"), require("./i18n").t, require("./memory"), require("./auditor"));
    else root.AcademyDesk = factory(root.AcademyEngine, root.AcademyText.t, root.AcademyMemory, root.AcademyAuditor);
})(typeof self !== "undefined" ? self : this, (E, t, M, A) => {
    const RULES = Object.freeze({ riskPercent: 1, stopAtr: 2, reward: 2, buffer: 0.1, cap: 0.25, minOrder: 100, maxOpen: 4, maxAtr: 0.035, maxRank: 0.95, votes: 3, fee: 0.1, bars: 5, span: 20, day: 20, dayLoss: 0.03, dayTrades: 3, mature: 200 });
    const WINDOW = 260;
    const CANDLES = {
        hammer: [t("مطرقة"), t("بعد هبوط: جسم صغير في الأعلى، وفتيل سفلي طوله ضعف الجسم على الأقل. نزل السعر ثم عاد.")],
        shooting_star: [t("شهاب"), t("بعد صعود: جسم صغير في الأسفل، وفتيل علوي طوله ضعف الجسم على الأقل. صعد السعر ثم تراجع.")],
        bullish_engulfing: [t("ابتلاع صاعد"), t("بعد هبوط: شمعة صاعدة يغطي جسمها كامل جسم الشمعة الهابطة قبلها.")],
        bearish_engulfing: [t("ابتلاع هابط"), t("بعد صعود: شمعة هابطة يغطي جسمها كامل جسم الشمعة الصاعدة قبلها.")],
        morning_star: [t("نجمة الصباح"), t("هبوط قوي، ثم شمعة صغيرة، ثم شمعة صاعدة تغلق فوق منتصف الأولى.")],
        evening_star: [t("نجمة المساء"), t("صعود قوي، ثم شمعة صغيرة، ثم شمعة هابطة تغلق تحت منتصف الأولى.")],
        strong_up: [t("شمعة صاعدة قوية"), t("جسم كبير بلا فتائل تقريبًا، أكبر من المعتاد بمرة ونصف.")],
        strong_down: [t("شمعة هابطة قوية"), t("جسم كبير هابط بلا فتائل تقريبًا، أكبر من المعتاد بمرة ونصف.")],
        inside: [t("شمعة داخلية"), t("تحركت كلها داخل مدى الشمعة السابقة. السوق يضيق.")],
        doji: [t("دوجي"), t("أغلقت قرب سعر افتتاحها. لم تغلب جهة أخرى.")]
    };
    const inR = v => "\u2066" + (v > 0 ? "+" : "") + fmt(v, 1) + "R\u2069";
    const fmt = (v, d = 2) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(v);

    function trainingMarkets(seed) {
        return [t("مؤشر الواحة"), t("معدن السراب"), t("سهم النخلة"), t("عملة المنارة"), t("سلعة العنبر"), t("صندوق المرجان")]
            .map((name, i) => ({ id: "m" + i, name, candles: E.simulate(900, seed + i * 7919, 60 + i * 45) }));
    }

    function createDesk({ markets, start = WINDOW, balance = 100_000, bars = RULES.bars, maxAtr = RULES.maxAtr, memory = M.createMemory(), tools = {} }) {
        const read = tools.read ?? ((market, i) => E.readMarket(market.candles.slice(i - WINDOW, i)));
        const test = tools.test ?? ((market, i, plan) => E.timeMachine(market.candles.slice(0, i), plan));
        // Read on every pass: a live room keeps appending candles to the same arrays.
        const length = () => Math.min(...markets.map(m => m.candles.length));
        let at = start, cash = balance, cycle = 0;
        const open = [], closed = [], log = [];
        const auditor = A.createAuditor(), work = {}; // how many ideas reached each agent
        let practice = []; // imaginary trades on every market, so the team also learns from ideas it refused
        const price = m => m.candles[at - 1].close;
        const equity = () => cash + open.reduce((sum, p) => sum + p.units * price(p.market), 0);
        const base = markets.map(price);
        const benchmark = () => balance * markets.reduce((sum, m, i) => sum + price(m) / base[i], 0) / markets.length;
        const curve = [{ at, equity: balance, benchmark: balance }];

        function screen() {
            return markets.map(market => {
                const reading = read(market, at);
                const trend = reading.lobes[0], rules = [
                    { name: t("اتجاه صاعد"), pass: trend.state === "up" },
                    { name: t("تقلب ضمن الحد"), pass: reading.atrPercent <= maxAtr },
                    { name: t("ليس في المحفظة"), pass: !open.some(p => p.market === market) }];
                const signal = E.entrySignal(market.candles.slice(0, at), RULES.span);
                const note = memory?.note({ reading, setups: E.scanSetups(market.candles.slice(at - 60, at)) });
                const candle = E.candlePatterns(market.candles, at - 1);
                return { market, reading, rules, signal, note, candle, pass: rules.every(r => r.pass), rank: (signal.triggered ? 150 : 0) + reading.lobes.slice(0, 4).reduce((s, l) => s + l.score, 0) };
            }).sort((a, b) => b.pass - a.pass || b.rank - a.rank);
        }

        function gate(order) {
            const total = equity(), held = open.length;
            const peak = Math.max(...curve.filter(c => c.at > at - RULES.day - bars).map(c => c.equity), total);
            const opened = [...open, ...closed].filter(p => p.opened > at - RULES.day).length;
            return [
                { name: t("الأمر مكتمل"), pass: order.units > 0 && order.stop > 0 && order.stop < order.entry && order.target > order.entry },
                { name: t("أكبر من أدنى حجم"), pass: order.value >= RULES.minOrder },
                { name: t`لا يتجاوز ${RULES.cap * 100}٪ من الحساب`, pass: order.value <= total * RULES.cap + 0.01 },
                { name: t`يبقى ${RULES.buffer * 100}٪ نقدًا`, pass: cash - order.value * (1 + RULES.fee / 100) >= total * RULES.buffer - 0.01 },
                { name: t("بلا رافعة ولا تكرار"), pass: order.value <= cash && !open.some(p => p.market === order.market) },
                { name: t`أقل من ${RULES.maxOpen} مراكز`, pass: held < RULES.maxOpen },
                { name: t("التقلب ليس استثنائيًا"), pass: order.rank < RULES.maxRank },
                { name: t("آلة الزمن لا تميل إلى الوقف"), pass: !order.replay.verdict.endsWith("stop") },
                { name: t("الذاكرة لا تحذّر من هذه الحالة"), pass: !memory?.trusted() || memory.likes(order.note) },
                { name: t`تراجع آخر ${RULES.day} شمعة دون ${RULES.dayLoss * 100}٪`, pass: total >= peak * (1 - RULES.dayLoss) },
                { name: t`أقل من ${RULES.dayTrades} صفقات في ${RULES.day} شمعة`, pass: opened < RULES.dayTrades }];
        }

        // One full pass. Decisions use closed candles only; a passed order fills at the next candle's open.
        function runCycle() {
            if (at + bars > length()) return null;
            const before = at;
            cycle++;
            const steps = [], say = (agent, text, extra = {}) => steps.push({ agent, text, ...extra });
            const board = screen(), top = board[0], passed = board.filter(b => b.pass).length;
            const { reading, market } = top, lobe = id => reading.lobes.find(l => l.id === id);
            say("MARKET_SCREENER", passed ? t`فحصت ${markets.length} أسواق بالقواعد نفسها. اجتاز ${passed}، وأقواها ${market.name}.` : t`فحصت ${markets.length} أسواق ولم يجتز أي منها القواعد. لن أخفف قاعدة لأجل مرشح.`, { checks: top.rules });
            const ups = reading.lobes.slice(0, 4).filter(l => l.state === "up").length, agreed = top.pass && ups >= RULES.votes;
            say("TRADE_ANALYST", t`${market.name}: ${ups} من 4 قراءات صاعدة، وRSI عند ${fmt(reading.rsi, 0)}. ` + (agreed ? t("الدليل متفق، ويبقى التوقيت.") : t("الدليل ناقص، ورأيي أن ننتظر.")) + (top.candle.length ? t` آخر شمعة: ${t(CANDLES[top.candle[0].id][0])}.` : ""), { checks: reading.lobes.slice(0, 4).map(l => ({ name: { trend: t("الاتجاه"), momentum: t("الزخم"), structure: t("البنية"), volume: t("الحجم") }[l.id], pass: l.state === "up" })) });
            const { signal } = top, timed = agreed && signal.triggered;
            say("ENTRY_TIMER", !agreed ? t("لا أبدأ العدّ قبل أن يكتمل الدليل.") : timed ? t`الآن. أغلقت شمعة مكتملة عند ${fmt(signal.price)}، فوق أعلى إغلاق في ${RULES.span} شمعة.` : t`ننتظر. الإغلاق أدنى من المستوى ${fmt(signal.level)} بنسبة ${fmt(-signal.distance * 100)}٪، ولمس المستوى لا يكفي.`,
                agreed ? { checks: [{ name: t("إغلاق فوق المستوى"), pass: timed }] } : {});
            const entry = reading.price, stop = entry - RULES.stopAtr * reading.atr, target = entry + RULES.stopAtr * RULES.reward * reading.atr;
            let order = null, checks = [], verdict = "WAIT";
            if (timed && stop > 0) {
                say("MARKET_WATCHER", t`ضبطت تنبيهين: وقف عند ${fmt(stop)} وهدف عند ${fmt(target)}. كل تنبيه يعمل مرة واحدة.`);
                const replay = test(market, at, { entry, stop, target });
                say("TIME_MACHINE", t`أعدت الخطة ${fmt(replay.replays)} مرة على شموع هذا السوق: الهدف أولًا ${fmt(replay.target * 100, 0)}٪، والوقف أولًا ${fmt(replay.stop * 100, 0)}٪. ` + (replay.verdict === "even" ? t("قريبة من التعادل، فلا ميزة مؤكدة.") : replay.verdict.endsWith("target") ? t("تميل إلى الهدف، وهذه محاكاة وليست وعدًا.") : t("تميل إلى الوقف.")),
                    { checks: [{ name: t`التعادل عند ${fmt(replay.breakeven * 100, 0)}٪ من المحسوم`, pass: replay.share >= replay.breakeven }] });
                const total = equity(), size = E.positionSize({ balance: total, riskPercent: RULES.riskPercent, entry, stop, feePercent: RULES.fee });
                const units = Math.min(size.units, total * RULES.cap / entry);
                order = { market, units, entry, stop, target, value: units * entry, rank: reading.volatilityRank, replay, note: top.note };
                say("BUDGET_PLANNER", t`${fmt(order.value, 0)} من حساب ${fmt(total, 0)}. إن وصلنا إلى الوقف نخسر نحو ${fmt(units * (entry - stop + (entry + stop) * RULES.fee / 100), 0)}، أي في حدود 1٪.`);
                checks = gate(order);
                const failed = checks.filter(c => !c.pass);
                verdict = failed.length ? "BLOCK" : "PASS";
                say("RISK_GATEKEEPER", failed.length ? t`ممنوع. البند الذي أوقفه: ${failed.map(f => f.name).join(t("، "))}.` : t`اجتاز كل البنود. مسموح في الحساب الوهمي فقط.`, { checks, verdict });
            } else {
                say("MARKET_WATCHER", t("لا خطة جديدة، فلا تنبيهات جديدة. أتابع المراكز المفتوحة فقط."));
                say("TIME_MACHINE", t("لا خطة لأعيدها. لن أخترع احتمالات."));
                say("BUDGET_PLANNER", t`النقد المتاح ${fmt(cash, 0)}. البقاء نقدًا قرار أيضًا.`);
                say("RISK_GATEKEEPER", t("لا أمر لأفحصه. الانتظار لا يكسر أي قاعدة."), { verdict });
            }
            let filled = null;
            if (verdict === "PASS") {
                const fill = market.candles[at].open, shift = fill - entry;
                // The plan keeps its distances from the real fill, and never spends more than the approved value.
                const units = Math.min(order.units, order.value / fill);
                filled = { market, units, entry: fill, stop: stop + shift, target: target + shift, side: 1, feePercent: RULES.fee, opened: at };
                filled.note = order.note;
                filled.riskMoney = units * (fill - filled.stop + (fill + filled.stop) * RULES.fee / 100);
                cash -= units * fill;
                open.push(filled);
            }
            const exits = [];
            for (const b of board) {
                const fill = b.market.candles[at].open, risk = RULES.stopAtr * b.reading.atr, idea = { market: b.market, note: b.note, side: 1, entry: fill, stop: fill - risk, target: fill + RULES.reward * risk, units: 1, feePercent: RULES.fee, liked: memory?.trades >= RULES.mature ? memory.likes(b.note) : undefined, opened: at };
                // A shorter replay than the desk's own, for every market, so the auditor can also judge the time machine.
                const plan = { entry: b.reading.price, stop: b.reading.price - risk, target: b.reading.price + RULES.reward * risk, replays: 1000 };
                idea.marks = { trend: b.rules[0].pass, votes: b.reading.lobes.slice(0, 4).filter(l => l.state === "up").length >= RULES.votes, close: b.signal.triggered, calm: b.rules[1].pass, time: plan.stop > 0 ? !test(b.market, at, plan).verdict.endsWith("stop") : undefined, candle: !b.candle.some(c => c.side < 0), memory: idea.liked };
                idea.riskMoney = risk + (fill + idea.stop) * RULES.fee / 100;
                if (idea.stop > 0) practice.push(idea);
            }
            for (let i = 0; i < bars; i++) {
                practice = practice.filter(idea => {
                    const done = E.stepTrade(idea, idea.market.candles[at]);
                    if (done) { memory?.learn(idea.note, done.r, idea.liked); auditor.add(idea.marks, done.r, idea.opened); }
                    return !done;
                });
                for (const p of [...open]) {
                    const done = E.stepTrade(p, p.market.candles[at]);
                    if (!done) continue;
                    cash += p.units * p.entry + done.pnl;
                    open.splice(open.indexOf(p), 1);
                    const row = { name: p.market.name, reason: done.reason, pnl: done.pnl, r: done.r, opened: p.opened, note: p.note };
                    closed.push(row); exits.push(row);
                }
                at++;
            }
            curve.push({ at, equity: equity(), benchmark: benchmark() });
            const news = exits.length ? t` أُغلق ${exits.map(x => `${x.name} (${inR(x.r)})`).join(t("، "))}.` : "";
            say("PAPER_BROKER", (filled ? t`كتبت التذكرة ونفذتها ورقيًا: ${market.name} عند ${fmt(filled.entry)}.` : verdict === "BLOCK" ? t("لن أنفذ أمرًا رفضه الحارس.") : t("لا تذكرة في هذه الدورة.")) + news, { verdict });
            const lost = exits.find(x => x.r < 0), cause = lost && memory && memory.trades >= RULES.mature ? memory.worst(lost.note) : null;
            say("TRADING_PROFESSOR", cause?.effect < -0.02 ? t`نتعلم من هذه الخسارة: «${cause.situation}» خفّضت نتائجنا ${"\u2066" + fmt(-cause.effect) + "R\u2069"} في المتوسط. سجّلناها في الذاكرة.` : exits.some(x => x.r < 0) ? t("خسارة ضمن الخطة ليست فشلًا. اسألوا: هل اتبعنا القاعدة؟") : verdict === "BLOCK" ? t("المنع أهم لحظة في هذه القاعة. القاعدة تُكتب قبل أن نرغب في كسرها.") : verdict === "WAIT" ? t("لاحظوا أننا لم نتداول. الانتظار حين يغيب الدليل مهارة.") : t("رأيتم كيف مرّت الفكرة على ثمانية عقول؟ النتيجة احتمال، والانضباط قرار."));
            const audited = audit();
            say("HONEST_AUDITOR", A.line(audited), { verdict: audited.state === "harmful" ? "BLOCK" : undefined });
            const reached = ["MARKET_SCREENER", "TRADE_ANALYST", "HONEST_AUDITOR", ...(agreed ? ["ENTRY_TIMER"] : []), ...(order ? ["MARKET_WATCHER", "TIME_MACHINE", "BUDGET_PLANNER", "RISK_GATEKEEPER"] : []), ...(filled || exits.length ? ["PAPER_BROKER"] : [])];
            for (const agent of reached) work[agent] = (work[agent] ?? 0) + 1;
            log.unshift({ cycle, name: market.name, verdict, detail: checks.find(c => !c.pass)?.name ?? null, exits });
            return { cycle, before, time: market.candles[before - 1].time, steps, market, reading, verdict, exits };
        }
        const audit = () => auditor.verdict(closed.map(c => c.r), curve);
        return { memory, work, audit, proof: () => M.proof(closed.map(c => c.r)), markets, runCycle, log, closed, open, curve, view: () => ({ at, cycle, cash, equity: equity(), benchmark: benchmark(), positions: open.length, trades: closed.length, wins: closed.filter(c => c.pnl > 0).length }) };
    }
    // The training room runs around the clock: the date picks the markets and the time of day picks the cycle,
    // so every visitor sees the same session at the same moment without anything being stored.
    const DAY = 86_400_000, RIYADH = 3 * 3_600_000, CYCLES = 128;
    function trainingSession(now) {
        const day = Math.floor((now + RIYADH) / DAY), start = day * DAY - RIYADH;
        return { day, markets: trainingMarkets(day * 1009), due: Math.min(CYCLES, 1 + Math.floor((now - start) / (DAY / CYCLES))) };
    }
    return { CANDLES, trainingSession, CYCLES, createDesk, trainingMarkets, RULES, WINDOW };
});
