"use strict";

// The exam a demo account must pass before the owner even considers real money. The conditions are written before the trades,
// so a lucky month cannot rewrite them. Passing opens nothing: this program has no way to reach a live account.
const DAY = 86_400_000, WEEK = 7 * DAY, FEES = 0.002; // 0.1% each way
const RULES = { days: 180, trades: 200, weeks: 20, errors: 3, drop: 0.1, broken: 0.02 };

function readiness({ trades, budget, audits = [], clock = Date.now }) {
    const closed = trades.filter(t => t.status === "closed" && t.bought > 0 && t.sold > 0).sort((a, b) => Date.parse(a.closedAt) - Date.parse(b.closedAt));
    const ended = trades.filter(t => ["closed", "refused"].includes(t.status)).length, broken = ended - closed.length;
    const first = Math.min(...trades.map(t => Date.parse(t.openedAt))), days = trades.length ? Math.floor((clock() - first) / DAY) : 0;
    // Trades of one week move together, so the week is the unit of evidence, and a week without a trade counts as zero.
    const weeks = Array(Math.floor(days / 7)).fill(0); let sum = 0, peak = 0, drop = 0;
    for (const t of closed) {
        const gain = t.spend * (t.sold / t.bought * (1 - FEES) - 1), w = Math.floor((Date.parse(t.closedAt) - first) / WEEK);
        if (w < weeks.length) weeks[w] += gain;
        sum += gain; peak = Math.max(peak, sum); drop = Math.max(drop, (peak - sum) / (budget + peak));
    }
    const n = weeks.length, mean = n ? weeks.reduce((a, b) => a + b, 0) / n : 0, error = n > 1 ? Math.sqrt(weeks.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) / n) : Infinity;
    const percent = x => (x * 100).toFixed(1) + "٪", harmed = audits.slice(0, 8).some(a => a.stopped || a.state === "harmful");
    const checks = [
        { id: "days", name: "ستة أشهر من العمل", now: `${days} من ${RULES.days} يومًا`, pass: days >= RULES.days },
        { id: "trades", name: "مئتا صفقة مكتملة", now: `${closed.length} من ${RULES.trades}`, pass: closed.length >= RULES.trades },
        { id: "profit", name: "ربح بعد الرسوم أكبر من أن يكون حظًا", now: closed.length ? `النتيجة ${sum >= 0 ? "+" : "−"}${Math.abs(sum).toFixed(2)} USDT` : "لا صفقات بعد", pass: n >= RULES.weeks && error > 0 && mean > RULES.errors * error },
        { id: "drop", name: "أكبر هبوط لا يتجاوز 10٪", now: closed.length ? percent(drop) : "لا صفقات بعد", pass: closed.length > 0 && drop <= RULES.drop },
        { id: "auditor", name: "لا ضرر أثبته المراجع في آخر ثمانية تقارير", now: harmed ? "أثبت ضررًا" : `${Math.min(8, audits.length)} من 8 تقارير`, pass: audits.length >= 8 && !harmed },
        { id: "orders", name: "الأوامر تصل وتُنفَّذ", now: ended ? `${broken} متعثرة من ${ended}` : "لا صفقات بعد", pass: ended > 0 && broken / ended <= RULES.broken }
    ];
    const pass = id => checks.find(c => c.id === id).pass, state = checks.every(c => c.pass) ? "passed" : pass("days") && pass("trades") ? "failed" : "studying";
    return { state, checks };
}
module.exports = { readiness, RULES };
