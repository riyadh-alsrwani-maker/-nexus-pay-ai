"use strict";

// The trading desk: specialist "professor" agents read the same candles and each
// publishes a structured signal. A consensus combines them, optionally weighted
// by their recorded track record. Research only: nothing here places an order.

const { analyzeCandles } = require("./quantAnalysis");
const { validateTimeline } = require("./marketLab");
const indicators = require("./indicators");

const timeframes = new Set(["1m", "5m", "15m", "1h", "4h", "1d", "1w"]);
const minimumClose = 1e-8;
const chartLength = 120;
const stanceThreshold = 0.25;
const direction = { bullish: 1, bearish: -1, neutral: 0 };

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const round = (value, places = 2) => Number(value.toFixed(places));
const text = (ar, en) => ({ ar, en });

function stanceFromScore(score) {
    return score >= stanceThreshold ? "bullish" : score <= -stanceThreshold ? "bearish" : "neutral";
}

// A clear score gives confidence equal to its strength; a weak one gives a
// confidence in a neutral view that shrinks as the score approaches a threshold.
function confidenceFromScore(score) {
    const strength = Math.abs(score);
    return round(strength >= stanceThreshold ? clamp(strength, 0, 1) : 0.5 * (1 - strength / stanceThreshold));
}

function prepare(candles) {
    const closes = candles.map(candle => candle.close);
    return {
        candles, closes, price: closes.at(-1),
        ema12: indicators.ema(closes, 12), ema26: indicators.ema(closes, 26), ema50: indicators.ema(closes, 50),
        macd: indicators.macd(closes), rsi: indicators.rsi(closes, 14), bands: indicators.bollinger(closes, 20, 2),
        atr: indicators.atr(candles, 14), stochastic: indicators.stochastic(candles, 14, 3)
    };
}

function trend(context) {
    const { price, candles } = context;
    const fast = context.ema12.at(-1);
    const slow = context.ema26.at(-1);
    const long = context.ema50.at(-1);
    // Floating-point noise around zero must not read as a real MACD signal.
    const tolerance = price * 1e-9;
    const rawHistogram = context.macd.histogram.at(-1);
    const histogram = Math.abs(rawHistogram) <= tolerance ? 0 : rawHistogram;
    const rising = rawHistogram - context.macd.histogram.at(-2) > tolerance;
    const crossover = clamp((fast - slow) / price / 0.02, -1, 1);
    const position = clamp((price - long) / price / 0.04, -1, 1);
    const momentum = histogram === 0 ? 0 : Math.sign(histogram) * ((histogram > 0) === rising ? 1 : 0.4);
    const score = 0.4 * crossover + 0.3 * position + 0.3 * momentum;
    const stance = stanceFromScore(score);
    return {
        stance, confidence: confidenceFromScore(score), horizonBars: 10,
        invalidation: stance === "bullish" ? indicators.lowest(candles, 10) : stance === "bearish" ? indicators.highest(candles, 10) : null,
        rationale: [
            fast > slow ? text("المتوسط السريع (EMA12) أعلى من البطيء (EMA26).", "The fast average (EMA12) is above the slow one (EMA26).")
                : fast < slow ? text("المتوسط السريع (EMA12) أدنى من البطيء (EMA26).", "The fast average (EMA12) is below the slow one (EMA26).")
                    : text("المتوسطان EMA12 وEMA26 متساويان.", "EMA12 and EMA26 are equal."),
            price > long ? text("السعر أعلى من المتوسط EMA50.", "Price is above the 50-period EMA.")
                : price < long ? text("السعر أدنى من المتوسط EMA50.", "Price is below the 50-period EMA.")
                    : text("السعر عند المتوسط EMA50.", "Price is at the 50-period EMA."),
            histogram > 0 ? (rising ? text("هيستوغرام MACD موجب ويتقوّى.", "The MACD histogram is positive and strengthening.")
                : text("هيستوغرام MACD موجب لكنه يضعف.", "The MACD histogram is positive but fading."))
                : histogram < 0 ? (rising ? text("هيستوغرام MACD سالب لكنه يتحسن.", "The MACD histogram is negative but improving.")
                    : text("هيستوغرام MACD سالب ويزداد ضعفًا.", "The MACD histogram is negative and deepening."))
                    : text("هيستوغرام MACD عند الصفر.", "The MACD histogram is at zero.")
        ],
        evidence: { ema12: fast, ema26: slow, ema50: long, macdHistogram: histogram, score: round(score, 3) }
    };
}

function momentum(context) {
    const { candles } = context;
    const rsi = context.rsi.at(-1);
    const { k: kSeries, d: dSeries } = context.stochastic;
    const k = kSeries.at(-1);
    const d = dSeries.at(-1);
    const crossedUp = kSeries.at(-2) <= dSeries.at(-2) && k > d;
    const crossedDown = kSeries.at(-2) >= dSeries.at(-2) && k < d;
    // Extremes are a warning, not a reversal call: a reversal needs the stochastic cross below to confirm it.
    const rsiScore = rsi >= 70 ? 0.2 : rsi <= 30 ? -0.2 : rsi > 55 ? 0.4 : rsi < 45 ? -0.4 : 0;
    const stochasticScore = crossedUp && k < 30 ? 0.8 : crossedDown && k > 70 ? -0.8 : crossedUp ? 0.5 : crossedDown ? -0.5
        : k > d ? 0.2 : k < d ? -0.2 : 0;
    const score = 0.6 * rsiScore + 0.4 * stochasticScore;
    const stance = stanceFromScore(score);
    return {
        stance, confidence: confidenceFromScore(score), horizonBars: 5,
        invalidation: stance === "bullish" ? indicators.lowest(candles, 5) : stance === "bearish" ? indicators.highest(candles, 5) : null,
        rationale: [
            rsi <= 30 ? text("RSI دون 30: الهبوط قوي لكنه مُجهد، والارتداد يحتاج تأكيدًا.", "RSI is below 30: the fall is strong but stretched, and a rebound needs confirmation.")
                : rsi >= 70 ? text("RSI فوق 70: الصعود قوي لكنه مُجهد، والانعكاس يحتاج تأكيدًا.", "RSI is above 70: the rise is strong but stretched, and a reversal needs confirmation.")
                    : rsi > 55 ? text("RSI فوق 55 ويدعم الزخم الصاعد.", "RSI is above 55, supporting upward momentum.")
                        : rsi < 45 ? text("RSI دون 45 ويدعم الزخم الهابط.", "RSI is below 45, supporting downward momentum.")
                            : text("RSI في المنطقة المحايدة.", "RSI is in the neutral zone."),
            crossedUp ? text("خط K عبر خط D صعودًا في المؤشر العشوائي.", "Stochastic %K crossed above %D.")
                : crossedDown ? text("خط K عبر خط D هبوطًا في المؤشر العشوائي.", "Stochastic %K crossed below %D.")
                    : k > d ? text("خط K فوق خط D في المؤشر العشوائي.", "Stochastic %K is above %D.")
                        : k < d ? text("خط K دون خط D في المؤشر العشوائي.", "Stochastic %K is below %D.")
                            : text("خط K يساوي خط D في المؤشر العشوائي.", "Stochastic %K equals %D.")
        ],
        evidence: { rsi14: rsi, stochasticK: k, stochasticD: d, score: round(score, 3) }
    };
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function volatilityAndRisk(context) {
    const { price, closes } = context;
    const atr = context.atr.at(-1);
    const atrFraction = atr / price;
    const fractions = context.atr.map((value, index) => value === null ? null : value / closes[index]).filter(value => value !== null);
    const typical = median(fractions);
    const ratio = typical === 0 ? (atrFraction === 0 ? 0 : Infinity) : atrFraction / typical;
    const riskLevel = ratio < 0.8 ? "low" : ratio < 1.3 ? "medium" : "high";
    const percentB = context.bands.percentB.at(-1);
    const bandwidth = context.bands.bandwidth.at(-1);
    const bandwidthHistory = context.bands.bandwidth.filter(value => value !== null);
    const squeeze = bandwidthHistory.filter(value => value <= bandwidth).length / bandwidthHistory.length <= 0.2;
    // Only a close outside the bands is a directional view; inside them the score stays below the stance threshold.
    let score = percentB >= 1 ? -(0.3 + Math.min(0.7, percentB - 1)) : percentB <= 0 ? 0.3 + Math.min(0.7, -percentB) : (0.5 - percentB) * 0.3;
    if (squeeze) score *= 0.5;
    const stance = stanceFromScore(score);
    const levels = { low: text("منخفض", "low"), medium: text("متوسط", "medium"), high: text("مرتفع", "high") };
    return {
        stance, confidence: Math.min(0.6, confidenceFromScore(score)), horizonBars: 5,
        invalidation: stance === "bullish" ? price - 2 * atr : stance === "bearish" ? price + 2 * atr : null,
        rationale: [
            text("مستوى التقلب " + levels[riskLevel].ar + " مقارنة بتاريخ السلسلة نفسها.", "Volatility is " + levels[riskLevel].en + " compared with this series' own history."),
            percentB >= 1 ? text("السعر خارج النطاق العلوي لبولنجر؛ احتمال إرهاق صعودي.", "Price is above the upper Bollinger band, so the rise may be stretched.")
                : percentB <= 0 ? text("السعر خارج النطاق السفلي لبولنجر؛ احتمال إرهاق هبوطي.", "Price is below the lower Bollinger band, so the fall may be stretched.")
                    : text("السعر داخل نطاق بولنجر.", "Price is inside the Bollinger bands."),
            ...(squeeze ? [text("نطاق بولنجر ضيق تاريخيًا؛ قد تقترب حركة قوية دون اتجاه معروف.", "The bands are historically narrow; a sharp move may come in an unknown direction.")] : [])
        ],
        evidence: {
            riskLevel, atr14: atr, atrFraction, atrVersusTypical: Number.isFinite(ratio) ? round(ratio, 3) : null, percentB, bandwidth, squeeze,
            maxDrawdown: indicators.maxDrawdown(closes), suggestedStopDistance: 2 * atr
        }
    };
}

function suppliedView(label) {
    return (_context, { score, note }) => {
        const stance = stanceFromScore(score);
        return {
            stance, confidence: Math.min(0.8, confidenceFromScore(score)), horizonBars: 10, invalidation: null,
            rationale: [text("الدرجة المُدخلة لـ" + label.ar + ": " + score + (note ? " — " + note : ""),
                "Supplied " + label.en + " score: " + score + (note ? " — " + note : ""))],
            evidence: { suppliedScore: score }
        };
    };
}

const professors = [
    { id: "trend", name: text("بروفيسور الاتجاه", "Professor of Trend"),
        specialty: text("المتوسطات المتحركة وMACD", "Moving averages and MACD"), evaluate: trend },
    { id: "momentum", name: text("بروفيسور الزخم", "Professor of Momentum"),
        specialty: text("RSI والمؤشر العشوائي", "RSI and the stochastic oscillator"), evaluate: momentum },
    { id: "risk", name: text("بروفيسور التقلب والمخاطر", "Professor of Volatility and Risk"),
        specialty: text("ATR وبولنجر وأقصى تراجع", "ATR, Bollinger bands and maximum drawdown"), evaluate: volatilityAndRisk },
    { id: "macro", name: text("بروفيسور الاقتصاد الكلي", "Professor of Macroeconomics"),
        specialty: text("درجة اقتصادية تُدخلها أنت من -1 إلى 1", "A macro score you supply, from -1 to 1"),
        requiresContext: true, evaluate: suppliedView(text("الاقتصاد الكلي", "macro conditions")) },
    { id: "sentiment", name: text("بروفيسور المعنويات والأخبار", "Professor of Sentiment and News"),
        specialty: text("درجة معنويات تُدخلها أنت من -1 إلى 1", "A sentiment score you supply, from -1 to 1"),
        requiresContext: true, evaluate: suppliedView(text("المعنويات والأخبار", "sentiment and news")) }
];

function listProfessors() {
    return professors.map(({ id, name, specialty, requiresContext = false }) => ({ id, name, specialty, requiresContext }));
}

function validateContext(context) {
    if (context === undefined) return {};
    const isObject = value => value && typeof value === "object" && !Array.isArray(value);
    if (!isObject(context) || Object.keys(context).some(key => !["macro", "sentiment"].includes(key))) {
        throw new RangeError("Invalid context fields");
    }
    for (const [name, value] of Object.entries(context)) {
        if (!isObject(value) || Object.keys(value).some(key => !["score", "note"].includes(key)) ||
            !Number.isFinite(value.score) || value.score < -1 || value.score > 1 ||
            (value.note !== undefined && (typeof value.note !== "string" || value.note.length > 200))) {
            throw new RangeError("Invalid " + name + " context: use a score from -1 to 1 and an optional note of at most 200 characters");
        }
    }
    return context;
}

function buildConsensus(signals, weights = {}) {
    let weighted = 0;
    let total = 0;
    const used = {};
    for (const signal of signals) {
        const weight = Number.isFinite(weights[signal.id]) && weights[signal.id] > 0 ? weights[signal.id] : 1;
        used[signal.id] = weight;
        weighted += weight * signal.confidence * direction[signal.stance];
        total += weight;
    }
    const score = total === 0 ? 0 : weighted / total;
    const stance = score >= 0.15 ? "bullish" : score <= -0.15 ? "bearish" : "neutral";
    const active = signals.filter(signal => signal.stance !== "neutral");
    const strong = side => signals.some(signal => signal.stance === side && signal.confidence >= 0.5);
    return {
        stance, score: round(score, 3), strength: round(Math.abs(score), 3),
        agreement: stance === "neutral" || active.length === 0 ? null : round(active.filter(signal => signal.stance === stance).length / active.length, 2),
        conflict: strong("bullish") && strong("bearish"), signalCount: signals.length, weightsUsed: used
    };
}

function normalizeSymbol(value) {
    const symbol = typeof value === "string" ? value.trim().toUpperCase() : "";
    if (!/^[A-Z0-9][A-Z0-9._/-]{0,15}$/.test(symbol)) throw new RangeError("Use a market symbol of at most 16 letters, digits or separators");
    return symbol;
}

function validateTimeframe(value) {
    if (!timeframes.has(value)) throw new RangeError("Use one of these timeframes: " + [...timeframes].join(", "));
    return value;
}

function series(values, count) {
    return values.slice(-count);
}

function analyzeMarket(input, { weights = {} } = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some(key => !["symbol", "timeframe", "candles", "context"].includes(key))) {
        throw new RangeError("Invalid trading analysis fields");
    }
    const { timeframe = "1d", candles, context } = input;
    const symbol = normalizeSymbol(input.symbol);
    validateTimeframe(timeframe);
    analyzeCandles(candles);
    const timeline = validateTimeline(candles);
    if (candles.some(candle => candle.close < minimumClose)) throw new RangeError("Closing prices below 0.00000001 are outside this desk's supported range");
    const supplied = validateContext(context);

    const prepared = prepare(candles);
    const signals = [];
    const skipped = [];
    for (const professor of professors) {
        const value = supplied[professor.id];
        if (professor.requiresContext && !value) {
            skipped.push({ id: professor.id, name: professor.name,
                reason: text("لم تُدخل درجة لهذا التخصص.", "No score was supplied for this specialty.") });
            continue;
        }
        const view = professor.evaluate(prepared, value);
        signals.push({ id: professor.id, name: professor.name, specialty: professor.specialty,
            source: professor.requiresContext ? "supplied_context" : "computed_from_candles", ...view });
    }

    const { price } = prepared;
    const atr = prepared.atr.at(-1);
    const last = values => values.at(-1);
    return {
        mode: "research_only", basis: "submitted_historical_candles", symbol, timeframe, timeline,
        asOf: timeline === "explicit_utc" ? candles.at(-1).time : null, price, samples: candles.length,
        indicators: {
            ema12: last(prepared.ema12), ema26: last(prepared.ema26), ema50: last(prepared.ema50), rsi14: last(prepared.rsi),
            macd: { line: last(prepared.macd.line), signal: last(prepared.macd.signal), histogram: last(prepared.macd.histogram) },
            stochastic: { k: last(prepared.stochastic.k), d: last(prepared.stochastic.d) },
            bollinger: { upper: last(prepared.bands.upper), middle: last(prepared.bands.middle), lower: last(prepared.bands.lower),
                percentB: last(prepared.bands.percentB), bandwidth: last(prepared.bands.bandwidth) },
            atr14: atr, atrFraction: atr / price, maxDrawdown: indicators.maxDrawdown(prepared.closes)
        },
        signals, skipped, consensus: buildConsensus(signals, weights),
        riskPlan: { atr14: atr, stopDistance: 2 * atr, longStop: price - 2 * atr, shortStop: price + 2 * atr,
            stopDistanceFraction: 2 * atr / price },
        chart: {
            close: series(prepared.closes, chartLength), ema12: series(prepared.ema12, chartLength), ema26: series(prepared.ema26, chartLength),
            upper: series(prepared.bands.upper, chartLength), lower: series(prepared.bands.lower, chartLength)
        },
        notice: text("تحليل بحثي من بيانات أدخلتها؛ ليس توصية ولا يضمن نتيجة، والتنفيذ ورقي فقط.",
            "Research from the data you supplied. It is not advice, guarantees no result, and execution is paper only.")
    };
}

module.exports = { analyzeMarket, buildConsensus, listProfessors, validateContext, normalizeSymbol, validateTimeframe };
