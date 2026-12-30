"use strict";

// Puts the bot's last decision into words for the owner. The server's reasons are fixed English sentences
// (mt5DemoDesk.js and mt5DemoAgent.js); a test checks that each one has its Arabic here.
window.tradingBotDecision = (() => {
    const REASONS = {
        "no momentum": "لا توجد فرصة دخول الآن.",
        "waiting for the day's break of the Asia range": "ينتظر كسر نطاق جلسة آسيا، وله صفقة واحدة في اليوم.",
        "the account fell 15% from its highest, so it waits for the owner": "نزل رصيد الحساب 15% عن أعلى مستوى، فتوقفت الصفقات الجديدة. راجع النتائج، ثم أوقف البوت وشغّله ليبدأ من جديد.",
        "late candle": "وصلت الأسعار متأخرة، فانتظر الشمعة التالية.",
        "a trade is already open": "توجد صفقة أو أمر لم ينته بعد، فلا يفتح غيره.",
        "a trade the other way is open": "توجد صفقة مفتوحة بالاتجاه المعاكس، فلا يفتح ضدها.",
        "resting after the last trade": "ظهرت فرصة، لكنه في استراحة قصيرة بعد آخر صفقة أو قرار.",
        "this kind of trade lost twice in a row, so it rests": "ظهرت فرصة من نوع خسر مرتين ورا بعض، فيرتاح منه نصف ساعة.",
        "no fresh price": "ظهرت فرصة، لكن لم يصل سعر حديث من MT5.",
        "spread too high for this move, or the move has failed": "ظهرت فرصة، لكن فرق السعر مرتفع أو الحركة فشلت.",
        "outside the spread or drift limit": "ظهرت فرصة، لكن السعر خارج الحدود المسموحة.",
        "the balance is too small for this stop": "ظهرت فرصة، لكن خسارة أصغر لوت عند الوقف أكبر من المسموح لرصيدك.",
        "stopped, or the daily loss limit was reached": "ظهرت فرصة، لكن البوت متوقف أو بلغ حد الخسارة اليومي.",
        "the AI agent is not available": "ظهرت فرصة، لكن الذكاء الاصطناعي غير متاح أو انتهت أسئلة اليوم.",
        "waiting for the AI agent": "ظهرت فرصة، وينتظر رد الذكاء الاصطناعي.",
        "the AI agent did not answer in time": "لم يرد الذكاء الاصطناعي خلال دقيقة، فلم تُفتح صفقة.",
        "the AI agent's model failed": "تعطّل الذكاء الاصطناعي، فلم تُفتح صفقة.",
        "the AI agent's answer was not usable": "رد الذكاء الاصطناعي غير صالح، فلم تُفتح صفقة.",
        "today's loss is already past the agent's risk level": "خسارة اليوم تجاوزت الحد الذي اختاره الذكاء الاصطناعي.",
        "the price moved away while the AI agent was deciding": "ابتعد السعر قبل وصول الرد، فلم تُفتح صفقة.",
        "practice reached its daily loss": "بلغ التدريب حد خسارة اليوم 5%، ويكمل غدًا.",
        "paced buy order queued": "الدخول كل بضع دقائق: جهّز أمر شراء لإرساله إلى MT5.",
    "paced sell order queued": "الدخول كل بضع دقائق: جهّز أمر بيع لإرساله إلى MT5.",
    "practice buy order queued": "وضع التدريب: جهّز أمر شراء لإرساله إلى MT5.",
        "practice sell order queued": "وضع التدريب: جهّز أمر بيع لإرساله إلى MT5.",
        "the owner switched this market off": "هذا السوق متوقف من الصفحة.",
        "the real account is locked, or the owner has not switched to it": "الحساب الحقيقي مقفل، أو لم تبدّل إليه."
    };
    // Sentences that end with the agent's own words, which are already Arabic.
    const SPOKEN = [
        [/^the AI agent chose to wait: (.+)$/, "اختار الانتظار: "],
        [/^the AI agent would have waited: (.+)$/, "كان سينتظر: "],
        [/^the AI agent agreed with the practice trade: (.+)$/, "وافق على صفقة التدريب: "],
        [/^the AI agent chose to enter: (.+)$/, "وافق على الدخول، ولا تُعرف النتيجة بعد إعادة تشغيل الخادم: "],
        [/^buy order queued by the AI agent, daily loss up to \d+%: (.+)$/, "جهّز أمر شراء لإرساله إلى MT5: "],
        [/^sell order queued by the AI agent, daily loss up to \d+%: (.+)$/, "جهّز أمر بيع لإرساله إلى MT5: "]
    ];
    const SIDES = { buy: "شراء", sell: "بيع" };
    const RIYADH = { timeZone: "Asia/Riyadh" }, LOCALE = "ar-u-nu-latn-ca-gregory";

    function explain(decision) {
        if (Object.hasOwn(REASONS, decision)) return REASONS[decision];
        for (const [pattern, words] of SPOKEN) {
            const match = pattern.exec(decision);
            if (match) return words + match[1];
        }
        return "سبب غير معرّف في الصفحة (" + decision + ")";
    }
    // The time in Riyadh, with the date when it was not today.
    function when(at, now) {
        const day = value => new Date(value).toLocaleDateString(LOCALE, { ...RIYADH, day: "numeric", month: "long" });
        const time = new Date(at).toLocaleTimeString(LOCALE, { ...RIYADH, hour: "numeric", minute: "2-digit" });
        return day(at) === day(now) ? time : day(at) + "، " + time;
    }
    function describe({ at, decision, status }) {
        const connected = status === "connected";
        if (!at) return connected ? "لم يصل قرار بعد. انتظر دقيقة." : "لا تصل أسعار من MT5. تأكد من أنه مفتوح.";
        return (connected ? "" : "انقطع الاتصال بـ MT5. آخر قرار قبل الانقطاع: ") + explain(decision);
    }
    function reply({ at, decision, answer }, now) {
        if (!answer || (answer.at === at && answer.decision === decision)) return null;
        return `آخر رد ${answer.saved ? "محفوظ " : ""}من الذكاء الاصطناعي ${when(answer.at, now)}، على فرصة ${SIDES[answer.side]}: ${explain(answer.decision)}`;
    }

    // The lines for each market that is switched on: one for each account that has a decision, or a single one when none has.
    // accounts: the accounts in use; names: { gold: { label, owns(symbol) } }.
    function rows(accounts, switches, names, now = Date.now()) {
        return Object.entries(names).filter(([name]) => switches?.[name]).flatMap(([, { label, owns }]) => {
            const all = accounts.flatMap(({ server, markets }) => markets.filter(market => owns(market.symbol)).map(market => ({ server, market })));
            const decided = all.filter(({ market }) => market.at);
            const shown = decided.length ? decided : [all.find(({ market }) => market.status === "connected") ?? all[0]].filter(Boolean);
            return shown.map(({ server, market }) => ({
                market: shown.length > 1 ? `${label}، ${server}` : label,
                at: market.at ? when(market.at, now) : "", text: describe(market), answer: reply(market, now)
            }));
        });
    }
    return { explain, rows };
})();
