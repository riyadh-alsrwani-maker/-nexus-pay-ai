"use strict";

// The trading room: six agents pass one paper idea along a fixed line of rules, on candles the page supplies.
// Rules follow the Trader skill pack (screener, analyst, alerts, budget, risk, broker). Paper money only.
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./engine"));
    else root.AcademyDesk = factory(root.AcademyEngine);
})(typeof self !== "undefined" ? self : this, E => {
    const RULES = Object.freeze({ riskPercent: 1, stopAtr: 2, reward: 2, buffer: 0.1, cap: 0.25, minOrder: 100, maxOpen: 4, maxAtr: 0.035, maxRank: 0.95, votes: 3, fee: 0.1, bars: 5 });
    const WINDOW = 260;
    const fmt = (v, d = 2) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(v);

    function trainingMarkets(seed) {
        return ["مؤشر الواحة", "معدن السراب", "سهم النخلة", "عملة المنارة", "سلعة العنبر", "صندوق المرجان"]
            .map((name, i) => ({ id: "m" + i, name, candles: E.simulate(900, seed + i * 7919, 60 + i * 45) }));
    }

    function createDesk({ markets, start = WINDOW, balance = 100_000 }) {
        const length = Math.min(...markets.map(m => m.candles.length));
        let at = start, cash = balance, cycle = 0;
        const open = [], closed = [], log = [];
        const price = m => m.candles[at - 1].close;
        const equity = () => cash + open.reduce((sum, p) => sum + p.units * price(p.market), 0);
        const base = markets.map(price);
        const benchmark = () => balance * markets.reduce((sum, m, i) => sum + price(m) / base[i], 0) / markets.length;
        const curve = [{ at, equity: balance, benchmark: balance }];

        function screen() {
            return markets.map(market => {
                const reading = E.readMarket(market.candles.slice(at - WINDOW, at));
                const trend = reading.lobes[0], rules = [
                    { name: "اتجاه صاعد", pass: trend.state === "up" },
                    { name: "تقلب ضمن الحد", pass: reading.atrPercent <= RULES.maxAtr },
                    { name: "ليس في المحفظة", pass: !open.some(p => p.market === market) }];
                return { market, reading, rules, pass: rules.every(r => r.pass), rank: reading.lobes.slice(0, 4).reduce((s, l) => s + l.score, 0) };
            }).sort((a, b) => b.pass - a.pass || b.rank - a.rank);
        }

        function gate(order) {
            const total = equity(), held = open.length;
            return [
                { name: "الأمر مكتمل", pass: order.units > 0 && order.stop > 0 && order.stop < order.entry && order.target > order.entry },
                { name: "أكبر من أدنى حجم", pass: order.value >= RULES.minOrder },
                { name: `لا يتجاوز ${RULES.cap * 100}٪ من الحساب`, pass: order.value <= total * RULES.cap + 0.01 },
                { name: `يبقى ${RULES.buffer * 100}٪ نقدًا`, pass: cash - order.value * (1 + RULES.fee / 100) >= total * RULES.buffer - 0.01 },
                { name: "بلا رافعة ولا تكرار", pass: order.value <= cash && !open.some(p => p.market === order.market) },
                { name: `أقل من ${RULES.maxOpen} مراكز`, pass: held < RULES.maxOpen },
                { name: "التقلب ليس استثنائيًا", pass: order.rank < RULES.maxRank }];
        }

        // One full pass. Decisions use closed candles only; a passed order fills at the next candle's open.
        function runCycle() {
            if (at + RULES.bars >= length) return null;
            cycle++;
            const steps = [], say = (agent, text, extra = {}) => steps.push({ agent, text, ...extra });
            const board = screen(), top = board[0], passed = board.filter(b => b.pass).length;
            const { reading, market } = top, lobe = id => reading.lobes.find(l => l.id === id);
            say("MARKET_SCREENER", passed ? `فحصت ${markets.length} أسواق بالقواعد نفسها. اجتاز ${passed}، وأقواها ${market.name}.` : `فحصت ${markets.length} أسواق ولم يجتز أي منها القواعد. لن أخفف قاعدة لأجل مرشح.`, { checks: top.rules });
            const ups = reading.lobes.slice(0, 4).filter(l => l.state === "up").length, agreed = top.pass && ups >= RULES.votes;
            say("TRADE_ANALYST", `${market.name}: ${ups} من 4 قراءات صاعدة، وRSI عند ${fmt(reading.rsi, 0)}. ` + (agreed ? "الدليل متفق بما يكفي لخطة ورقية." : "الدليل ناقص، ورأيي أن ننتظر."), { checks: reading.lobes.slice(0, 4).map(l => ({ name: { trend: "الاتجاه", momentum: "الزخم", structure: "البنية", volume: "الحجم" }[l.id], pass: l.state === "up" })) });
            const entry = reading.price, stop = entry - RULES.stopAtr * reading.atr, target = entry + RULES.stopAtr * RULES.reward * reading.atr;
            let order = null, checks = [], verdict = "WAIT";
            if (agreed && stop > 0) {
                say("MARKET_WATCHER", `ضبطت تنبيهين: وقف عند ${fmt(stop)} وهدف عند ${fmt(target)}. كل تنبيه يعمل مرة واحدة.`);
                const total = equity(), size = E.positionSize({ balance: total, riskPercent: RULES.riskPercent, entry, stop, feePercent: RULES.fee });
                const units = Math.min(size.units, total * RULES.cap / entry);
                order = { market, units, entry, stop, target, value: units * entry, rank: reading.volatilityRank };
                say("BUDGET_PLANNER", `${fmt(order.value, 0)} من حساب ${fmt(total, 0)}. إن وصلنا إلى الوقف نخسر نحو ${fmt(units * (entry - stop + (entry + stop) * RULES.fee / 100), 0)}، أي في حدود 1٪.`);
                checks = gate(order);
                const failed = checks.filter(c => !c.pass);
                verdict = failed.length ? "BLOCK" : "PASS";
                say("RISK_GATEKEEPER", failed.length ? `ممنوع. البند الذي أوقفه: ${failed.map(f => f.name).join("، ")}.` : `اجتاز البنود السبعة. مسموح في الحساب الوهمي فقط.`, { checks, verdict });
            } else {
                say("MARKET_WATCHER", "لا خطة جديدة، فلا تنبيهات جديدة. أتابع المراكز المفتوحة فقط.");
                say("BUDGET_PLANNER", `النقد المتاح ${fmt(cash, 0)}. البقاء نقدًا قرار أيضًا.`);
                say("RISK_GATEKEEPER", "لا أمر لأفحصه. الانتظار لا يكسر أي قاعدة.", { verdict });
            }
            let filled = null;
            if (verdict === "PASS") {
                const fill = market.candles[at].open, shift = fill - entry;
                // The plan keeps its distances from the real fill, and never spends more than the approved value.
                const units = Math.min(order.units, order.value / fill);
                filled = { market, units, entry: fill, stop: stop + shift, target: target + shift, side: 1, feePercent: RULES.fee, opened: at };
                filled.riskMoney = units * (fill - filled.stop + (fill + filled.stop) * RULES.fee / 100);
                cash -= units * fill;
                open.push(filled);
            }
            const exits = [];
            for (let i = 0; i < RULES.bars; i++) {
                for (const p of [...open]) {
                    const done = E.stepTrade(p, p.market.candles[at]);
                    if (!done) continue;
                    cash += p.units * p.entry + done.pnl;
                    open.splice(open.indexOf(p), 1);
                    const row = { name: p.market.name, reason: done.reason, pnl: done.pnl, r: done.r };
                    closed.push(row); exits.push(row);
                }
                at++;
            }
            curve.push({ at, equity: equity(), benchmark: benchmark() });
            const news = exits.length ? ` أُغلق ${exits.map(x => `${x.name} (${x.r > 0 ? "+" : ""}${fmt(x.r, 1)}R)`).join("، ")}.` : "";
            say("PAPER_BROKER", (filled ? `كتبت التذكرة ونفذتها ورقيًا: ${market.name} عند ${fmt(filled.entry)}.` : verdict === "BLOCK" ? "لن أنفذ أمرًا رفضه الحارس." : "لا تذكرة في هذه الدورة.") + news, { verdict });
            say("TRADING_PROFESSOR", exits.some(x => x.r < 0) ? "خسارة ضمن الخطة ليست فشلًا. اسألوا: هل اتبعنا القاعدة؟" : verdict === "BLOCK" ? "المنع أهم لحظة في هذه القاعة. القاعدة تُكتب قبل أن نرغب في كسرها." : verdict === "WAIT" ? "لاحظوا أننا لم نتداول. الانتظار حين يغيب الدليل مهارة." : "رأيتم كيف مرّت الفكرة على ستة عقول؟ النتيجة احتمال، والانضباط قرار.");
            log.unshift({ cycle, name: market.name, verdict, detail: checks.find(c => !c.pass)?.name ?? null, exits });
            return { cycle, steps, market, reading, verdict, exits };
        }
        return { markets, runCycle, log, closed, open, curve, view: () => ({ at, cycle, cash, equity: equity(), benchmark: benchmark(), positions: open.length, trades: closed.length, wins: closed.filter(c => c.pnl > 0).length }) };
    }
    return { createDesk, trainingMarkets, RULES, WINDOW };
});
