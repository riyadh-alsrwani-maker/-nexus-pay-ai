"use strict";

// The honest auditor. Every rule of the room is judged by the ideas it accepted against the ideas it refused, and the room by
// two simple rivals: buying at any time with the same exits, and buying to hold. Ideas opened close together share the same
// market, so the error is measured between blocks of candles, not between ideas.
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./i18n").t);
    else root.AcademyAuditor = factory(root.AcademyText.t);
})(typeof self !== "undefined" ? self : this, t => {
    const BLOCK = 60, BLOCKS = 10, SIDE = 100, STRICT = 3.5;
    const NAMES = { trend: t("شرط الاتجاه الصاعد"), votes: t("شرط اتفاق ثلاث قراءات"), close: t("شرط الإغلاق فوق المستوى"), calm: t("شرط التقلب المحدود"), time: t("شرط آلة الزمن"), candle: t("شرط ألا تكون الشمعة هابطة النمط"), memory: t("رأي الذاكرة") };
    const num = (v, d = 2) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(v);
    const inR = v => "\u2066" + (v > 0 ? "+" : "") + num(v) + "R\u2069";
    const range = list => {
        const n = list.length, mean = n ? list.reduce((a, b) => a + b, 0) / n : 0;
        const spread = n > 1 ? STRICT * Math.sqrt(list.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) / n) : Infinity;
        return { mean, low: mean - spread, high: mean + spread };
    };
    // The deepest fall from an earlier peak, as a negative share.
    const drop = values => { let peak = -Infinity, worst = 0; for (const v of values) { peak = Math.max(peak, v); worst = Math.min(worst, v / peak - 1); } return worst; };

    function createAuditor() {
        const blocks = new Map(), all = { n: 0, sum: 0 };
        // `marks` says which rules the idea met when it opened; undefined means the rule had no opinion yet.
        function add(marks, r, opened) {
            all.n++; all.sum += r;
            const key = Math.floor(opened / BLOCK);
            if (!blocks.has(key)) blocks.set(key, {});
            const block = blocks.get(key);
            for (const id of Object.keys(NAMES)) {
                if (typeof marks[id] !== "boolean") continue;
                const side = (block[id] ??= { yes: { n: 0, sum: 0 }, no: { n: 0, sum: 0 } })[marks[id] ? "yes" : "no"];
                side.n++; side.sum += r;
            }
        }
        function judgeRule(id) {
            const rows = [...blocks.values()].map(b => b[id]).filter(Boolean), total = k => rows.reduce((s, row) => ({ n: s.n + row[k].n, sum: s.sum + row[k].sum }), { n: 0, sum: 0 });
            const yes = total("yes"), no = total("no"), n = yes.n + no.n, share = yes.n / n, own = { yes: yes.sum / yes.n, no: no.sum / no.n };
            // Clustered error of the difference. Comparing inside each block instead would accuse every trend rule: a rising
            // block makes its early ideas, the ones a trend rule refuses, look good.
            const pull = rows.map(row => (1 - share) * (row.yes.sum - row.yes.n * own.yes) - share * (row.no.sum - row.no.n * own.no));
            const error = Math.sqrt(rows.length / (rows.length - 1) * pull.reduce((s, v) => s + v * v, 0)) / (n * share * (1 - share));
            const enough = yes.n >= SIDE && no.n >= SIDE && rows.length >= BLOCKS, gap = { low: own.yes - own.no - STRICT * error, high: own.yes - own.no + STRICT * error };
            return { id, name: NAMES[id], accepted: yes.n, refused: no.n, acceptedAverage: yes.n ? yes.sum / yes.n : 0, refusedAverage: no.n ? no.sum / no.n : 0,
                state: !enough ? "collecting" : gap.high < 0 ? "harmful" : gap.low > 0 ? "useful" : "unproven" };
        }
        function verdict(results, curve) {
            const rules = Object.keys(NAMES).map(judgeRule), room = range(results), trades = results.length, anytime = all.n ? all.sum / all.n : 0;
            const first = curve[0], last = curve[curve.length - 1], gain = last.equity / first.equity - 1, hold = last.benchmark / first.benchmark - 1;
            const enough = trades >= SIDE, harmed = enough && room.high < Math.max(0, anytime);
            return { state: harmed || rules.some(r => r.state === "harmful") ? "harmful" : !enough ? "collecting" : room.low > Math.max(0, anytime) && gain > hold ? "proven" : "unproven",
                harmed, trades, needed: SIDE, average: room.mean, anytime, ideas: all.n, gain, hold, drop: drop(curve.map(c => c.equity)), holdDrop: drop(curve.map(c => c.benchmark)), rules };
        }
        return { add, verdict };
    }

    // The same facts in words: what worked, what did not, and what must stop. Nothing here is written by a model.
    function report(a) {
        const p = v => "\u2066" + num(v * 100 || 0, 1) + "%\u2069", worked = [], failed = [], stop = [];
        const pair = r => t`${r.name}: ما قبله انتهى بمتوسط ${inR(r.acceptedAverage)}، وما رفضه ${inR(r.refusedAverage)}.`;
        for (const r of a.rules) if (r.state === "useful") worked.push(pair(r)); else if (r.state === "harmful") { failed.push(pair(r)); stop.push(t`أوقفوا الصفقات التجريبية الجديدة: ${r.name} يضر أكثر مما ينفع.`); }
        (a.gain > a.hold ? worked : failed).push(t`عائد الغرفة ${p(a.gain)} مقابل ${p(a.hold)} للشراء والاحتفاظ.`);
        (a.drop > a.holdDrop ? worked : failed).push(t`أعمق تراجع للغرفة ${p(-a.drop)} مقابل ${p(-a.holdDrop)} للاحتفاظ.`);
        if (a.trades && a.ideas) (a.average > a.anytime ? worked : failed).push(t`متوسط صفقات الغرفة ${inR(a.average)}، والدخول في أي وقت بالخروج نفسه ${inR(a.anytime)}.`);
        if (a.harmed) stop.push(t("أوقفوا الصفقات التجريبية الجديدة: نتائج الغرفة أسوأ من الصدفة بدليل واضح."));
        if (a.state !== "proven") stop.push(t("لا تعِدوا أحدًا بربح من هذه الغرفة، ولا تربطوها بمال حقيقي."));
        const verdict = a.state === "harmful" ? t("الدليل ضدنا. لا صفقات تجريبية جديدة قبل المراجعة.") : a.state === "proven" ? t("تفوقت الغرفة في هذه الفترة بدليل واضح. الفترة القادمة قد تختلف.") :
            a.state === "unproven" ? t`بعد ${a.trades} صفقة، لا دليل على أن الغرفة تتفوق.` : t`لا حكم بعد: أُغلقت ${a.trades} صفقة من ${a.needed}.`;
        return { state: a.state, verdict, worked, failed, stop };
    }
    // One short line for the end of every pass in the room.
    const line = a => (a.state === "collecting" ? t`${a.trades} صفقة من ${a.needed} لا تكفي للحكم. حتى الآن: الغرفة ${"\u2066" + num(a.gain * 100, 1) + "%\u2069"} والاحتفاظ ${"\u2066" + num(a.hold * 100, 1) + "%\u2069"}.` : report(a).verdict);
    return { createAuditor, report, line, NAMES };
});
