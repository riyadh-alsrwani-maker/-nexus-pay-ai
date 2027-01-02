"use strict";
// Global languages expansion: 12 languages for products, social content,
// sales pages and support. Draft/localization planning only.
// No automatic publishing: native-speaker review + owner/platform gates
// apply before any sensitive or real publication. No profit promises.

const LANGUAGES = [
  { code: "ar", nameAr: "العربية", name: "Arabic", dir: "rtl", markets: ["SA","AE","KW","QA","EG"], currencies: ["SAR","AED","KWD","QAR","EGP"], phase: 1 },
  { code: "en", nameAr: "الإنجليزية", name: "English", dir: "ltr", markets: ["GB","US","CA","AU","AE"], currencies: ["GBP","USD","CAD","AUD","AED"], phase: 1 },
  { code: "es", nameAr: "الإسبانية", name: "Spanish", dir: "ltr", markets: ["ES","MX","US"], currencies: ["EUR","MXN","USD"], phase: 1 },
  { code: "zh", nameAr: "الصينية", name: "Chinese (Simplified)", dir: "ltr", markets: ["CN","SG","MY"], currencies: ["CNY","SGD","MYR"], phase: 1 },
  { code: "fr", nameAr: "الفرنسية", name: "French", dir: "ltr", markets: ["FR","CA","BE","CH"], currencies: ["EUR","CAD","CHF"], phase: 2 },
  { code: "de", nameAr: "الألمانية", name: "German", dir: "ltr", markets: ["DE","AT","CH"], currencies: ["EUR","CHF"], phase: 2 },
  { code: "pt", nameAr: "البرتغالية", name: "Portuguese", dir: "ltr", markets: ["BR","PT"], currencies: ["BRL","EUR"], phase: 2 },
  { code: "hi", nameAr: "الهندية", name: "Hindi", dir: "ltr", markets: ["IN","AE"], currencies: ["INR","AED"], phase: 2 },
  { code: "ja", nameAr: "اليابانية", name: "Japanese", dir: "ltr", markets: ["JP"], currencies: ["JPY"], phase: 3 },
  { code: "ko", nameAr: "الكورية", name: "Korean", dir: "ltr", markets: ["KR"], currencies: ["KRW"], phase: 3 },
  { code: "tr", nameAr: "التركية", name: "Turkish", dir: "ltr", markets: ["TR"], currencies: ["TRY"], phase: 3 },
  { code: "id", nameAr: "الإندونيسية", name: "Indonesian", dir: "ltr", markets: ["ID","MY"], currencies: ["IDR","MYR"], phase: 3 },
];

const CHANNELS = ["tiktok", "instagram", "youtube", "x"];
const SURFACES = ["product", "social", "sales_page", "support"];

// Core honest strings per language. Sensitive/trading copy always carries
// risk warning; native review required before real publication.
const STRINGS = {
  ar: { headline: "منتجات رقمية أصلية ونظام وكلاء ذكاء اصطناعي", cta: "اكتشف المزيد", risk: "التداول ينطوي على مخاطر، ولا ضمان للربح.", support: "مرحباً، كيف نساعدك؟" },
  en: { headline: "Original digital products and an AI agent system", cta: "Learn more", risk: "Trading involves risk. No profit is guaranteed.", support: "Hello, how can we help?" },
  es: { headline: "Productos digitales originales y un sistema de agentes de IA", cta: "Más información", risk: "Operar conlleva riesgo. No se garantiza ninguna ganancia.", support: "Hola, ¿en qué podemos ayudarte?" },
  zh: { headline: "原创数字产品与 AI 智能体系统", cta: "了解更多", risk: "交易有风险，不保证盈利。", support: "您好，我们能帮您什么？" },
  fr: { headline: "Produits numériques originaux et système d'agents IA", cta: "En savoir plus", risk: "Le trading comporte des risques. Aucun profit n'est garanti.", support: "Bonjour, comment pouvons-nous vous aider ?" },
  de: { headline: "Originale digitale Produkte und ein KI-Agentensystem", cta: "Mehr erfahren", risk: "Trading birgt Risiken. Kein Gewinn ist garantiert.", support: "Hallo, wie können wir helfen?" },
  pt: { headline: "Produtos digitais originais e um sistema de agentes de IA", cta: "Saiba mais", risk: "Negociar envolve risco. Nenhum lucro é garantido.", support: "Olá, como podemos ajudar?" },
  hi: { headline: "मूल डिजिटल उत्पाद और AI एजेंट सिस्टम", cta: "और जानें", risk: "ट्रेडिंग में जोखिम होता है। लाभ की कोई गारंटी नहीं है।", support: "नमस्ते, हम आपकी कैसे मदद कर सकते हैं?" },
  ja: { headline: "オリジナルデジタル製品とAIエージェントシステム", cta: "詳しく見る", risk: "取引にはリスクがあります。利益は保証されません。", support: "こんにちは、どのようにお手伝いできますか？" },
  ko: { headline: "오리지널 디지털 제품과 AI 에이전트 시스템", cta: "자세히 보기", risk: "거래에는 위험이 따릅니다. 수익은 보장되지 않습니다.", support: "안녕하세요, 무엇을 도와드릴까요?" },
  tr: { headline: "Özgün dijital ürünler ve yapay zekâ ajan sistemi", cta: "Daha fazla bilgi", risk: "Alım satım risk içerir. Kâr garanti edilmez.", support: "Merhaba, size nasıl yardımcı olabiliriz?" },
  id: { headline: "Produk digital asli dan sistem agen AI", cta: "Pelajari lebih lanjut", risk: "Perdagangan mengandung risiko. Tidak ada keuntungan yang dijamin.", support: "Halo, ada yang bisa kami bantu?" },
};

const FORBIDDEN_CLAIMS = ["guaranteed profit", "ربح مضمون", "ganancia garantizada", "保证盈利", "profit garanti", "garantierter gewinn"];

class LanguageAgent {
  constructor() { this.name = "GlobalLanguages"; }
  list() { return LANGUAGES.map((l) => ({ ...l })); }
  get(code) { return LANGUAGES.find((l) => l.code === code) || null; }
  localize({ code, surface = "product", productName = "Miracle", sensitive = false } = {}) {
    const lang = this.get(code);
    if (!lang) return { ok: false, reason: "unknown_language" };
    if (!SURFACES.includes(surface)) return { ok: false, reason: "unknown_surface" };
    const s = STRINGS[code];
    return {
      ok: true, status: "draft_requires_native_review", code, dir: lang.dir,
      markets: lang.markets, currencies: lang.currencies, surface,
      headline: `${productName} — ${s.headline}`, cta: s.cta,
      riskWarning: sensitive ? s.risk : null, supportGreeting: s.support,
      channels: CHANNELS,
      gates: ["native_speaker_review", "owner_approval_before_publish", "platform_rules", "no_profit_promises"],
      publishingEnabled: false,
    };
  }
  checkClaims(text = "") {
    const t = String(text).toLowerCase();
    const hit = FORBIDDEN_CLAIMS.find((c) => t.includes(c));
    return hit ? { ok: false, reason: "forbidden_claim", claim: hit } : { ok: true };
  }
  calendar(days = 14) {
    const out = [];
    for (let d = 0; d < days; d++) {
      const lang = LANGUAGES[d % LANGUAGES.length];
      out.push({ day: d + 1, language: lang.code, channel: CHANNELS[d % CHANNELS.length],
        surface: SURFACES[d % SURFACES.length], status: "draft_requires_native_review",
        timezone: "Asia/Riyadh" });
    }
    return out;
  }
}

function createLanguages() {
  const agent = new LanguageAgent();
  return {
    agent, publishingEnabled: false, adsEnabled: false,
    languages: () => agent.list(),
    localize: (opts) => agent.localize(opts),
    checkClaims: (t) => agent.checkClaims(t),
    calendar: (days) => agent.calendar(days),
  };
}
module.exports = { LANGUAGES, CHANNELS, SURFACES, STRINGS, LanguageAgent, createLanguages };
