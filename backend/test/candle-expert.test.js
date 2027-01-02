"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULT_CONFIG, CandleExpertAgent, ProfessorCouncil,
        TradingOrchestrator } = require("../services/tradingBrain/agents");

const expert = new CandleExpertAgent(DEFAULT_CONFIG);
const c = (open, high, low, close, volume = 100) =>
  ({ open, high, low, close, ...(volume == null ? {} : { volume }) });

// Flat base, ATR ~1: no trend, no prior move.
const flat = Array.from({ length: 40 }, (_, i) =>
  c(100, 100.5, 99.5, 100 + (i % 2 ? 0.1 : -0.1)));
// Steady decline 110 -> ~74 (ends at its lows = support zone).
const down = []; { let p = 110;
  for (let i = 0; i < 40; i++) { down.push(c(p, p + 0.3, p - 1.2, p - 0.9)); p -= 0.9; } }
const downEnd = down.at(-1).close; // 74
// Steady rise 90 -> ~126 (ends at its highs = resistance zone).
const up = []; { let p = 90;
  for (let i = 0; i < 40; i++) { up.push(c(p, p + 1.2, p - 0.3, p + 0.9)); p += 0.9; } }
const upEnd = up.at(-1).close; // 126
// Wide oscillation: support/resistance far from the middle (~100).
const wide = Array.from({ length: 42 }, (_, i) => {
  const m = 100 + 5 * Math.sin(i / 3); return c(m, m + 0.6, m - 0.6, m + 0.2);
});

test("bullish engulfing after a decline near support: strong reversal", () => {
  const r = expert.analyze([...down,
    c(downEnd + 0.9, downEnd + 1.1, downEnd - 0.2, downEnd),
    c(downEnd - 0.1, downEnd + 2.2, downEnd - 0.3, downEnd + 2.0, 180)]);
  assert.equal(r.pattern, "BULLISH_ENGULFING");
  assert.equal(r.mode, "REVERSAL");
  assert.equal(r.contextConfirmed, true);
  assert.ok(r.score > 0.55 && r.score <= 1, `score=${r.score}`);
  assert.ok(r.confidence > 0.5 && r.confidence <= 1);
  assert.match(r.reasonAr, /ابتلاع صاعد/);
  assert.match(r.reasonEn, /bullish engulfing/);
  assert.ok(r.relativeVolume > 1.5);
});

test("bearish engulfing after a rise near resistance: strong reversal", () => {
  const r = expert.analyze([...up,
    c(upEnd - 0.9, upEnd + 0.2, upEnd - 1.1, upEnd),
    c(upEnd + 0.1, upEnd + 0.3, upEnd - 2.2, upEnd - 2.0, 180)]);
  assert.equal(r.pattern, "BEARISH_ENGULFING");
  assert.equal(r.mode, "REVERSAL");
  assert.ok(r.score < -0.55 && r.score >= -1, `score=${r.score}`);
  assert.match(r.reasonAr, /ابتلاع هابط/);
});

test("hammer after decline / shooting star after rise", () => {
  const h = expert.analyze([...down, c(downEnd, downEnd + 0.4, downEnd - 2.5, downEnd + 0.25, 150)]);
  assert.equal(h.pattern, "HAMMER");
  assert.ok(h.score > 0.45, `score=${h.score}`);
  assert.match(h.reasonAr, /مطرقة/);
  const s = expert.analyze([...up, c(upEnd, upEnd + 2.5, upEnd - 0.4, upEnd - 0.25, 150)]);
  assert.equal(s.pattern, "SHOOTING_STAR");
  assert.ok(s.score < -0.45, `score=${s.score}`);
  assert.match(s.reasonAr, /شهاب/);
});

test("wick rejection both ways", () => {
  const bear = expert.analyze([...up, c(upEnd + 1, upEnd + 2.5, upEnd - 0.1, upEnd + 0.55, 130)]);
  assert.equal(bear.pattern, "BEARISH_WICK_REJECTION");
  assert.ok(bear.score < -0.3, `score=${bear.score}`);
  const bull = expert.analyze([...down, c(downEnd - 1, downEnd + 0.1, downEnd - 2.5, downEnd - 0.55, 130)]);
  assert.equal(bull.pattern, "BULLISH_WICK_REJECTION");
  assert.ok(bull.score > 0.3, `score=${bull.score}`);
});

test("strong body with EMA trend = continuation; isolated strong body is damped", () => {
  const cont = expert.analyze([...up, c(upEnd, upEnd + 2.1, upEnd - 0.1, upEnd + 2.0, 160)]);
  assert.equal(cont.pattern, "STRONG_BULLISH_BODY");
  assert.equal(cont.mode, "CONTINUATION");
  assert.equal(cont.trend, "UP");
  assert.ok(cont.score > 0.5, `score=${cont.score}`);
  const iso = expert.analyze([...wide, c(100, 102.1, 99.9, 102, 100)]);
  assert.equal(iso.pattern, "STRONG_BULLISH_BODY");
  assert.equal(iso.contextConfirmed, false);
  assert.ok(iso.score < 0.35, `isolated score=${iso.score}`);
});

test("no excessive signals: doji / weak / isolated pattern stay near zero", () => {
  const doji = expert.analyze([...flat, c(100, 101, 99, 100.05)]);
  assert.equal(doji.pattern, "DOJI");
  assert.ok(Math.abs(doji.score) <= 0.05, `doji score=${doji.score}`);
  assert.ok(doji.confidence <= 0.1);
  const weak = expert.analyze([...flat, c(100, 100.6, 99.6, 100.25)]);
  assert.equal(weak.pattern, "NONE");
  assert.ok(Math.abs(weak.score) <= 0.05, `weak score=${weak.score}`);
  // Textbook engulfing, but mid-range: flat EMA, far from support/resistance.
  const iso = expert.analyze([...wide,
    c(100.5, 100.7, 99.3, 99.5), c(99.4, 101.2, 99.2, 101)]);
  assert.equal(iso.pattern, "BULLISH_ENGULFING");
  assert.equal(iso.contextConfirmed, false);
  assert.ok(iso.score > 0 && iso.score < 0.35, `isolated score=${iso.score}`);
  // Warmup / empty input never signals.
  assert.equal(expert.analyze([]).score, 0);
  assert.equal(expert.analyze([c(100, 101, 99, 100)]).pattern, "WARMUP");
});

test("context matters: same engulfing into resistance scores far less", () => {
  const candles = [...flat, c(100.5, 100.7, 99.3, 99.5), c(99.4, 101.2, 99.2, 101)];
  const atSupport = expert.analyze(candles, 1, { support: 99.2, resistance: 110 });
  const intoRes = expert.analyze(candles, 1, { support: 90, resistance: 101.1 });
  assert.ok(atSupport.score > intoRes.score + 0.2,
    `support=${atSupport.score} resistance=${intoRes.score}`);
});

test("relative volume scales strength; missing volume is neutral", () => {
  const mk = v => [...down,
    c(downEnd + 0.9, downEnd + 1.1, downEnd - 0.2, downEnd),
    c(downEnd - 0.1, downEnd + 2.2, downEnd - 0.3, downEnd + 2.0, v)];
  const hi = expert.analyze(mk(220)), lo = expert.analyze(mk(40)), none = expert.analyze(mk(null));
  assert.ok(hi.score > lo.score, `hi=${hi.score} lo=${lo.score}`);
  assert.equal(none.relativeVolume, null);
  assert.ok(none.score > lo.score && none.score < hi.score);
});

test("council: conservative weights, candle present, candle alone cannot veto", () => {
  assert.deepEqual(DEFAULT_CONFIG.professorWeights,
    { physics: 0.30, math: 0.30, chart: 0.25, candle: 0.15 });
  const council = new ProfessorCouncil(DEFAULT_CONFIG);
  const r = council.analyze([...flat, c(100, 101, 99, 100.05)], null, { sessionOk: true });
  assert.ok(r.candle && r.candle.pattern === "DOJI");
  const sum = Object.values(r.weights).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.equal(r.weights.candle, 0.15);
  // Even a max-strength candle contributes at most 0.15 < 0.45 block threshold.
  assert.ok(r.weights.candle < DEFAULT_CONFIG.councilBlockThreshold);
  assert.equal(council.allowSide("buy", r), true);
  assert.equal(council.allowSide("sell", r), true);
  // Strong confirmed pattern still only tips the council through its weight.
  const strong = council.analyze([...down,
    c(downEnd + 0.9, downEnd + 1.1, downEnd - 0.2, downEnd),
    c(downEnd - 0.1, downEnd + 2.2, downEnd - 0.3, downEnd + 2.0, 180)],
    null, { sessionOk: true });
  assert.ok(strong.candle.score > 0.55);
  assert.ok(Math.abs(strong.councilScore) <= 1);
});

test("orchestrator status exposes the candle expert", () => {
  const bot = new TradingOrchestrator({ enforceSessions: false });
  for (const cd of up) bot.candles.push(cd);
  const st = bot.status(upEnd);
  assert.ok(st.professors.candle && typeof st.professors.candle.score === "number");
  assert.ok(typeof st.professors.candle.reason === "string");
});
