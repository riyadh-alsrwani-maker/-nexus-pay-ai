"use strict";

// Demo account: replays history with paper money per trading agent and renders a P&L report.
window.demoAccountUI = (() => {
    const $ = id => document.getElementById(id);
    const NAMES = {
        TRADING_CHIEF_STRATEGIST: "كبير الاستراتيجيين (الفريق)", REGIME_SWITCHING_STRATEGIST: "استراتيجي الحالات (HMM)", TECHNICAL_ANALYST: "المحلل الفني",
        MOMENTUM_ANALYST: "محلل الزخم", VOLATILITY_REGIME_ANALYST: "محلل التقلب وحالة السوق",
        VOLUME_LIQUIDITY_ANALYST: "محلل السيولة والحجم", BUY_AND_HOLD: "الشراء والاحتفاظ (مرجع)"
    };
    const VERDICTS = { promising: ["واعد", "good"], marginal: ["هامشي", "warn"], losing: ["خاسر", "bad"],
        insufficient_sample: ["عينة غير كافية", "muted"], baseline: ["مرجع", "muted"] };
    const EXITS = { stop: "وقف خسارة", trail: "وقف متحرك (ربح محفوظ)", target: "هدف", time: "انتهاء المدة", signal_change: "تغيّر الإشارة", end_of_test: "نهاية الاختبار" };
    const COLORS = { TRADING_CHIEF_STRATEGIST: "#4cc9ff", REGIME_SWITCHING_STRATEGIST: "#ffffff", TECHNICAL_ANALYST: "#22e39b", MOMENTUM_ANALYST: "#ffd166",
        VOLATILITY_REGIME_ANALYST: "#b38cff", VOLUME_LIQUIDITY_ANALYST: "#ff8fab", BUY_AND_HOLD: "#8aa4c8" };
    const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
    const pct = new Intl.NumberFormat("ar", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
    const plain = new Intl.NumberFormat("ar", { maximumFractionDigits: 2 });
    const price = p => new Intl.NumberFormat("ar", { maximumFractionDigits: p >= 1000 ? 2 : p >= 1 ? 4 : 8 }).format(p);
    const signed = v => (v > 0 ? "+" : "") + money.format(v);
    let lastReport = null;

    // Gold-like synthetic path (~$2,650) that switches between trend, chop and squeeze regimes.
    function demoCandles(kind, length = 300) {
        let seed = { regimes: 5, up: 7, down: 11, range: 23 }[kind] ?? 3;
        const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
        const regimes = { up: [0.0012, 0.004], down: [-0.0012, 0.004], chop: [0, 0.008], squeeze: [0, 0.0015] };
        const order = Object.keys(regimes);
        let price = 2650, left = 0, current = kind === "down" ? "down" : kind === "range" ? "chop" : "up";
        return Array.from({ length }, (_, i) => {
            if (kind === "regimes" && left-- <= 0) { current = order[Math.floor(rand() * order.length)]; left = 40 + Math.floor(rand() * 60); }
            const [mu, sd] = regimes[current];
            const open = price;
            price = price * Math.exp(mu + sd * gauss());
            const wick = sd * (0.5 + rand());
            return { time: new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString(), open,
                high: Math.max(open, price) * (1 + wick / 2), low: Math.min(open, price) * (1 - wick / 2),
                close: price, volume: Math.round(500 + rand() * 1500) };
        });
    }

    function cell(text, className) {
        const td = document.createElement("td");
        td.textContent = text;
        if (className) td.className = className;
        return td;
    }
    const tone = v => (v > 0 ? "pos" : v < 0 ? "neg" : "");

    function drawChart(curves) {
        const svg = $("demo-chart");
        const w = svg.clientWidth || 800, h = svg.clientHeight || 280, pad = { l: 64, r: 16, t: 12, b: 24 };
        svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
        const all = Object.values(curves).flat().map(p => p.equity);
        const lo = Math.min(...all), hi = Math.max(...all);
        const n = Math.max(...Object.values(curves).map(c => c.length));
        const x = i => pad.l + (i / (n - 1)) * (w - pad.l - pad.r);
        const y = v => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (h - pad.t - pad.b);
        const ns = "http://www.w3.org/2000/svg";
        const el = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
        const nodes = [];
        for (let t = 0; t <= 4; t++) {
            const v = lo + (hi - lo) * t / 4;
            nodes.push(el("line", { x1: pad.l, x2: w - pad.r, y1: y(v), y2: y(v), class: "grid" }));
            const label = el("text", { x: pad.l - 8, y: y(v) + 4, "text-anchor": "end", class: "axis" });
            label.textContent = plain.format(Math.round(v));
            nodes.push(label);
        }
        nodes.push(el("line", { x1: pad.l, x2: w - pad.r, y1: y(lastReport.options.startingBalance), y2: y(lastReport.options.startingBalance), class: "start" }));
        const order = [...Object.keys(curves).filter(name => name !== "TRADING_CHIEF_STRATEGIST"), "TRADING_CHIEF_STRATEGIST"];
        for (const name of order) {
            const pts = curves[name].map((p, i) => `${x(i * (n - 1) / (curves[name].length - 1)).toFixed(1)},${y(p.equity).toFixed(1)}`).join(" ");
            const focus = name === "TRADING_CHIEF_STRATEGIST" || name === "BUY_AND_HOLD";
            nodes.push(el("polyline", { points: pts, fill: "none", stroke: COLORS[name], "stroke-width": focus ? 2.6 : 1.4,
                "stroke-dasharray": name === "BUY_AND_HOLD" ? "6 5" : "none", opacity: focus ? 1 : 0.55 }));
        }
        svg.replaceChildren(...nodes);
        $("demo-legend").replaceChildren(...order.reverse().map(name => {
            const item = document.createElement("span");
            item.style.setProperty("--c", COLORS[name]);
            item.textContent = NAMES[name];
            return item;
        }));
    }

    function render(report, label) {
        lastReport = report;
        document.dispatchEvent(new CustomEvent("nexus:demo-report", { detail: { report, label } }));
        const team = report.team, base = report.baseline;
        $("demo-report").hidden = false;
        $("demo-period").textContent = label + " · " + plain.format(report.period.bars) + " شمعة · من " +
            new Date(report.period.from).toLocaleDateString("ar") + " إلى " + new Date(report.period.to).toLocaleDateString("ar");
        $("demo-final").textContent = money.format(team.finalBalance);
        const pnl = $("demo-pnl");
        pnl.textContent = signed(team.netPnl) + " (" + pct.format(team.returnPct) + ")";
        pnl.className = "demo-pnl " + tone(team.netPnl);
        $("demo-vs").textContent = "الشراء والاحتفاظ: " + signed(base.netPnl) + " (" + pct.format(base.returnPct) + ")، أقصى تراجع " + pct.format(base.maxDrawdown);
        const verdict = VERDICTS[team.verdict];
        const badge = $("demo-verdict");
        badge.textContent = verdict[0] + (team.beatsBaseline ? " · تفوّق على المرجع بعد احتساب المخاطرة" : " · لم يتفوّق على المرجع");
        badge.dataset.tone = verdict[1];
        const stats = [
            ["الصفقات", plain.format(team.trades)], ["نسبة الربح", team.winRate === null ? "—" : pct.format(team.winRate).replace("+", "")],
            ["معامل الربح", team.profitFactor === null ? "∞" : plain.format(team.profitFactor)], ["أقصى تراجع", pct.format(team.maxDrawdown)],
            ["متوسط R للصفقة", team.averageR === null ? "—" : plain.format(team.averageR)], ["الرسوم المدفوعة", money.format(team.feesPaid)],
            ["رفض مدير المخاطر", plain.format(team.riskVetoes)], ["الوقت في السوق", pct.format(team.exposure).replace("+", "")]
        ];
        $("demo-stats").replaceChildren(...stats.map(([k, v]) => {
            const box = document.createElement("div");
            const dt = document.createElement("dt"); dt.textContent = k;
            const dd = document.createElement("dd"); dd.textContent = v;
            box.append(dt, dd);
            return box;
        }));
        drawChart(report.equityCurves);
        $("demo-ranking").replaceChildren(...[...report.ranking, base].map((r, i) => {
            const tr = document.createElement("tr");
            if (r.agent === "BUY_AND_HOLD") tr.className = "baseline";
            const v = VERDICTS[r.verdict];
            const badgeCell = cell(v[0]);
            badgeCell.dataset.tone = v[1];
            badgeCell.className = "verdict";
            tr.append(
                cell(r.agent === "BUY_AND_HOLD" ? "—" : plain.format(i + 1)), cell(NAMES[r.agent]), badgeCell,
                cell(signed(r.netPnl), tone(r.netPnl)), cell(pct.format(r.returnPct), tone(r.returnPct)),
                cell(plain.format(r.trades)), cell(r.winRate === null ? "—" : pct.format(r.winRate).replace("+", "")),
                cell(r.profitFactor === null ? "∞" : plain.format(r.profitFactor)), cell(pct.format(r.maxDrawdown), "neg"),
                cell(r.agent === "BUY_AND_HOLD" ? "—" : r.beatsBaseline ? "✓" : "✗", r.beatsBaseline ? "pos" : ""));
            return tr;
        }));
        $("demo-trades").replaceChildren(...report.recentTrades.map(t => {
            const tr = document.createElement("tr");
            tr.append(cell(new Date(t.exitTime).toLocaleString("ar", { dateStyle: "short", timeStyle: "short" })),
                cell(t.side === "long" ? "شراء" : "بيع", t.side === "long" ? "pos" : "neg"),
                cell(price(t.entry)), cell(price(t.exit)), cell(EXITS[t.reason] ?? t.reason),
                cell(signed(t.pnl), tone(t.pnl)), cell(plain.format(t.returnOnRisk) + "R", tone(t.returnOnRisk)));
            return tr;
        }));
        $("demo-trades-empty").hidden = report.recentTrades.length > 0;
        const desk = report.ranking.find(r => r.agent === "REGIME_SWITCHING_STRATEGIST");
        const current = report.regimeDesk?.current;
        $("demo-hmm-summary").textContent = desk ? "صافي " + signed(desk.netPnl) + " · " + plain.format(desk.trades) + " صفقة · تخطّى " +
            plain.format(desk.lowConfidenceSkips) + " شمعة لأن الثقة أقل من " + pct.format(report.regimeDesk.confidenceThreshold).replace("+", "") : "";
        const HMM = { TREND_UP: "اتجاه صاعد", TREND_DOWN: "اتجاه هابط", CHOP: "تذبذب", SQUEEZE: "انضغاط" };
        $("demo-hmm-bars").replaceChildren(...(current ? Object.entries(current.probabilities) : []).map(([k, v]) => {
            const row = document.createElement("div");
            row.className = "demo-hmm-row" + (k === current.regime ? " is-top" : "");
            const name = document.createElement("span"); name.textContent = HMM[k];
            const bar = document.createElement("i"); bar.style.setProperty("--w", (v * 100).toFixed(1) + "%");
            const val = document.createElement("b"); val.textContent = pct.format(v).replace("+", "");
            row.append(name, bar, val);
            return row;
        }));
    }

    function toCsv() {
        if (!lastReport) return;
        const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const rows = [["agent", "verdict", "start", "final", "net_pnl", "return_pct", "trades", "win_rate", "profit_factor", "max_drawdown", "fees", "risk_vetoes", "beats_baseline"]];
        for (const r of [...lastReport.ranking, lastReport.baseline]) {
            rows.push([r.agent, r.verdict, r.startingBalance, r.finalBalance.toFixed(2), r.netPnl.toFixed(2), r.returnPct.toFixed(4), r.trades,
                r.winRate ?? "", r.profitFactor ?? "", r.maxDrawdown.toFixed(4), r.feesPaid.toFixed(2), r.riskVetoes, r.beatsBaseline ?? ""]);
        }
        rows.push([]);
        rows.push(["team_trade_exit_time", "side", "entry", "exit", "qty", "pnl", "r_multiple", "reason"]);
        for (const t of lastReport.recentTrades) rows.push([t.exitTime, t.side, t.entry, t.exit, t.qty, t.pnl.toFixed(2), t.returnOnRisk.toFixed(2), t.reason]);
        const blob = new Blob(["\ufeff" + rows.map(r => r.map(q).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "nexus-demo-account-report.csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    let busy = false;
    async function run(event) {
        event?.preventDefault();
        if (busy) return;
        busy = true;
        const status = $("demo-status");
        const button = $("demo-form").querySelector("button[type=submit]");
        button.disabled = true;
        status.textContent = "الوكلاء يتداولون على الحساب التجريبي…";
        const source = $("demo-source").value;
        const options = { startingBalance: Number($("demo-balance").value), riskPerTrade: Number($("demo-risk").value), allowShort: !$("demo-long-only").checked };
        try {
            if (source.startsWith("demo:")) {
                const report = await request("agents/control/agent-backtest", { body: { candles: demoCandles(source.slice(5), 999), options } });
                render(report, "بيانات ذهب تجريبية مولّدة (ليست سوقاً حقيقياً)");
            } else {
                const query = new URLSearchParams({ symbol: source, interval: $("demo-interval").value,
                    startingBalance: String(options.startingBalance), riskPerTrade: String(options.riskPerTrade), allowShort: String(options.allowShort) });
                const report = await request("agents/control/agent-backtest?" + query);
                render(report, report.symbol + " · " + report.interval + " · Binance");
            }
            status.textContent = "";
        } catch (error) {
            status.textContent = error.message;
        } finally {
            busy = false;
            button.disabled = false;
        }
    }

    const SKILL_NAMES = {
        "desk-standards": "معايير تقارير المكتب", "gold-market-structure": "هيكل سوق الذهب والمستويات",
        "gold-momentum": "قراءة الزخم", "gold-regime-analysis": "تصنيف حالة السوق والاستراتيجية المناسبة",
        "gold-volume-liquidity": "الحجم والسيولة والتنفيذ", "gold-macro-drivers": "محركات الذهب الاقتصادية",
        "gold-news-event-risk": "الأخبار ومخاطر الأحداث", "backtest-audit": "تدقيق الإعداد والاختبار التاريخي",
        "risk-and-sizing": "إدارة المخاطر وحجم الصفقة", "trade-plan-exits": "خطة الصفقة وقواعد الخروج",
        "journal-review": "مراجعة سجل التداول",
        "trader-risk-gate": "Trader · بوابة فحص المخاطر قبل الصفقة", "trader-budget-sizing": "Trader · الميزانية وحجم المراكز",
        "trader-broker-approval": "Trader · تذاكر أوامر بالموافقة فقط", "trader-alerts-levels": "Trader · تنبيهات الأسعار والجلسات",
        "trader-news-monitor": "Trader · مراقبة الأخبار", "trader-disclosure-tracker": "Trader · تتبع الإفصاحات العامة",
        "trader-earnings-analyst": "Trader · تحليل النتائج المالية", "trader-screener-rules": "Trader · الفرز بالقواعد",
        "trader-rebalance-bands": "Trader · إعادة التوازن", "trader-tax-lots": "Trader · تكلفة الشراء والأرباح المحققة",
        "trader-copycat-13f": "Trader · ملكيات المؤسسات (13F)"
    };
    let skillsLoaded = false;
    $("demo-skills").addEventListener("toggle", async event => {
        if (!event.target.open || skillsLoaded) return;
        try {
            const { skills } = await request("agents/control/trading-skills");
            skillsLoaded = true;
            $("demo-skills-list").replaceChildren(...skills.map(skill => {
                const li = document.createElement("li");
                const title = document.createElement("strong");
                title.textContent = SKILL_NAMES[skill.id] ?? skill.title;
                const who = document.createElement("span");
                who.textContent = " — " + skill.agents.length + " وكلاء";
                li.title = skill.agents.join(", ");
                li.append(title, who);
                return li;
            }));
        } catch (error) {
            $("demo-skills-list").textContent = error.message;
        }
    });

    $("demo-form").addEventListener("submit", run);
    $("demo-source").addEventListener("change", e => { $("demo-interval").disabled = e.target.value.startsWith("demo:"); });
    $("demo-csv").addEventListener("click", toCsv);
    new ResizeObserver(() => { if (lastReport) drawChart(lastReport.equityCurves); }).observe($("demo-chart"));

    return {
        run,
        clear() { lastReport = null; skillsLoaded = false; $("demo-skills").open = false; $("demo-skills-list").replaceChildren(); $("demo-report").hidden = true; $("demo-status").textContent = ""; }
    };
})();
