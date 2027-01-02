"use strict";
/**
 * Video scripts + publishing drafts for the professional-strategy update.
 * 12 languages, honest copy: public trading concepts, original code,
 * NOT bank-approved, no profit promises. Drafts only — publishing needs
 * owner + platform approval and native-speaker review per language.
 * Instagram may publish only when media is ready and platform approval
 * is granted; TikTok/YouTube/X stay drafts until accounts are linked.
 */
const { LANGUAGES, STRINGS } = require("./languages");

const HOOKS = {
  ar: "عشر استراتيجيات احترافية تصوّت داخل بوت واحد: هيكل سوق، سيولة، كسر وإعادة اختبار، EMA، VWAP، RSI، MACD، بولينجر، فيبوناتشي، وجلسات لندن ونيويورك — مع إدارة مخاطر صارمة بلا مارتينغيل خطير.",
  en: "Ten professional strategies voting inside one bot: market structure, liquidity, breakout-retest, EMA, VWAP, RSI, MACD, Bollinger, Fibonacci, London/New York sessions — with strict risk management and no dangerous martingale.",
  es: "Diez estrategias profesionales votando dentro de un bot: estructura de mercado, liquidez, ruptura y retest, EMA, VWAP, RSI, MACD, Bollinger, Fibonacci y sesiones de Londres/Nueva York, con gestión de riesgo estricta.",
  zh: "十种专业策略在一个机器人内投票：市场结构、流动性、突破回测、EMA、VWAP、RSI、MACD、布林带、斐波那契、伦敦/纽约时段，并有严格风险管理。",
  fr: "Dix stratégies professionnelles qui votent dans un seul bot : structure de marché, liquidité, cassure-retest, EMA, VWAP, RSI, MACD, Bollinger, Fibonacci, sessions de Londres/New York, avec gestion du risque stricte.",
  de: "Zehn professionelle Strategien stimmen in einem Bot ab: Marktstruktur, Liquidität, Ausbruch-Retest, EMA, VWAP, RSI, MACD, Bollinger, Fibonacci, London/New-York-Sessions, mit strengem Risikomanagement.",
  pt: "Dez estratégias profissionais votando dentro de um bot: estrutura de mercado, liquidez, rompimento e reteste, EMA, VWAP, RSI, MACD, Bollinger, Fibonacci e sessões de Londres/Nova York, com gestão de risco rigorosa.",
  hi: "एक बॉट के अंदर दस पेशेवर रणनीतियाँ वोट करती हैं: मार्केट स्ट्रक्चर, लिक्विडिटी, ब्रेकआउट-रीटेस्ट, EMA, VWAP, RSI, MACD, बोलिंजर, फिबोनाची, लंदन/न्यूयॉर्क सत्र, सख्त जोखिम प्रबंधन के साथ।",
  ja: "10のプロ戦略が1つのボット内で投票：市場構造、流動性、ブレイクアウト・リテスト、EMA、VWAP、RSI、MACD、ボリンジャー、フィボナッチ、ロンドン/ニューヨーク時間、厳格なリスク管理付き。",
  ko: "열 가지 전문 전략이 하나의 봇 안에서 투표합니다: 시장 구조, 유동성, 돌파-리테스트, EMA, VWAP, RSI, MACD, 볼린저, 피보나치, 런던/뉴욕 세션, 엄격한 리스크 관리 포함.",
  tr: "On profesyonel strateji tek bot içinde oy kullanıyor: piyasa yapısı, likidite, kırılım-retest, EMA, VWAP, RSI, MACD, Bollinger, Fibonacci, Londra/New York seansları ve sıkı risk yönetimi.",
  id: "Sepuluh strategi profesional memberikan suara di dalam satu bot: struktur pasar, likuiditas, breakout-retest, EMA, VWAP, RSI, MACD, Bollinger, Fibonacci, sesi London/New York, dengan manajemen risiko ketat.",
};
const CHANNELS = ["instagram", "tiktok", "youtube", "x"];
const HASHTAGS = ["#NexusGridAI", "#Miracle", "#TradingBot", "#MT5", "#RiskManagement"];

class StrategyVideoAgent {
  constructor() { this.name = "StrategyVideoAgent"; }
  script(code = "ar") {
    const lang = LANGUAGES.find((l) => l.code === code);
    if (!lang || !HOOKS[code]) return { ok: false, reason: "unknown_language" };
    const risk = STRINGS[code].risk;
    return { ok: true, language: code, dir: lang.dir, durationSec: 30, format: "9:16",
      scenes: [
        { t: "0-3s", visual: "Dark luxury dashboard, candlesticks + grid", voice: HOOKS[code] },
        { t: "3-18s", visual: "Ten strategy cards voting, professors + candle expert", voice: HOOKS[code] },
        { t: "18-25s", visual: "Risk shield: position size, daily loss cap, drawdown cap", voice: risk },
        { t: "25-30s", visual: "End card: NexusGridAI Pro — trial 20 USD/day, subscription 500 USD/3 months", voice: `${STRINGS[code].cta}. ${risk}` },
      ],
      caption: `${HOOKS[code]}\n${risk}\n${HASHTAGS.join(" ")}`,
      riskWarning: risk, status: "draft_requires_native_review",
      gates: ["native_speaker_review", "owner_approval_before_publish", "platform_rules", "no_profit_promises", "not_bank_approved_claim_forbidden"] };
  }
  drafts() {
    return CHANNELS.map((channel) => ({
      channel, status: channel === "instagram" ? "ready_for_owner_platform_approval" : "draft_until_account_linked",
      languages: LANGUAGES.map((l) => l.code),
      scripts: LANGUAGES.map((l) => this.script(l.code)),
      publishingEnabled: false,
    }));
  }
}
module.exports = { StrategyVideoAgent, HOOKS, CHANNELS, HASHTAGS };
