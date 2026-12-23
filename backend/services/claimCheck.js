"use strict";

// Reads a marketing text about trading and stops any promise the room's record does not support. Rules only: no model decides.
const TRADING = /تداول|متداول|أسهم|فوركس|بورصة|كريبتو|عملات? رقمية|بيتكوين|استثمار|المضارب|\b(trad(e|es|er|ers|ing)|forex|crypto|bitcoin|invest(ing|ment)?|stocks?)\b/i;
const NOTICE = /خسارة (رأس|كامل|جزء من) ?(ال)?مال|قد (يؤدي|تؤدي) إلى خسار|قد تخسر|مخاطر الخسارة|\b(risk of loss|you (can|may|could) lose|lose (your|all|some)|loss of capital)\b/i;
const PROFIT = "(?:ربح|أرباح|ربحًا|ربحا|عائد|عوائد|دخل|مكاسب|مكسب)";
const RULES = [
    ["وعد بربح مضمون أو ثابت", "احذف الوعد، وقل ما يتعلمه المشترك.", new RegExp(`(?:ال)?${PROFIT}[^.!؟\\n]{0,20}(?:مضمون|ثابت|مؤكد|يومي|شهري|أسبوعي|خيالي|هائل|كبير|سريع)|(?:حقق|تحقق|يحقق|نحقق|احصد|تجني|اجن)[^.!؟\\n]{0,15}(?:${PROFIT}|[\\d٠-٩]+\\s*[%٪])|(?:نضمن|يضمن|تضمن|ضمان|اضمن)[^.!؟\\n]{0,25}${PROFIT}|(?:مضمون|مضمونة) 100|\\b(?:guarantee[ds]?|assured|fixed|steady|passive|daily|consistent|huge|easy)\\b[^.!?\\n]{0,25}\\b(?:profits?|returns?|income|gains?)\\b`, "giu")],
    ["ادعاء بانعدام المخاطرة", "اكتب أن التداول قد يؤدي إلى خسارة رأس المال.", /(?:بلا|بدون|دون|بغير|صفر|خالٍ من|خالي من) (?:أي )?(?:ال)?(?:مخاطر\p{L}*|خسار\p{L}*)|لا (?:يخسر|تخسر|يخطئ)|\b(?:risk[- ]free|no risk|zero risk|without risk|can(?:'|no)t lose|never loses?)\b/giu],
    ["توصيات أو إشارات تداول", "احذفها. تقديم التوصيات بمقابل يحتاج ترخيص الجهة المنظمة.", /(?:ال)?توصي(?:ة|ات)|إشارات (?:شراء|بيع|تداول|دخول|يومية)|(?:اشتر|بع) (?:الآن|هذا السهم)|\b(?:trading |buy |sell |daily |vip )?signals?\b|\bstock picks?\b|\bbuy now before\b/giu],
    ["إدارة أموال أو تداول نيابة عن العميل", "قل إن الوكلاء يتدربون بحساب وهمي أمام المشترك.", /(?:يتداول|نتداول|يستثمر|نستثمر|يدير|ندير)[^.!؟\n]{0,25}(?:عنك|نيابة|بدل[اًا]* منك|بدلا عنك|أموالك|أموالكم|حسابك|محفظتك)|\b(?:trades?|invests?|manages?)\b[^.!?\n]{0,25}\b(?:for you|on your behalf|your (?:money|account|funds|portfolio))\b/giu],
    ["مضاعفة المال أو الثراء السريع", "احذف العبارة.", /(?:ضاعف|تضاعف|يضاعف|مضاعفة)[^.!؟\n]{0,20}(?:مال|أموال|رأس|حساب|دخل|أرباح)|(?:ال)?ثراء|حرية مالية|الحرية المالية|\b(?:double your|get rich|financial freedom|easy money|quit your job)\b/giu],
    ["رقم أداء لا يسنده السجل", "احذف الرقم، أو انتظر حتى يثبته سجل الغرفة.", new RegExp(`(?:ال)?(?:${PROFIT}|نسبة نجاح|نجاح|دقة)[^.!؟\\n]{0,25}[\\d٠-٩]+(?:[.,][\\d]+)?\\s*[%٪]|[\\d٠-٩]+(?:[.,][\\d]+)?\\s*[%٪][^.!؟\\n]{0,20}(?:${PROFIT}|نجاح|دقة)|(?:اربح|تربح|اكسب|تكسب)[^.!؟\\n]{0,20}[\\d٠-٩]+|\\d+(?:\\.\\d+)?\\s*%[^.!?\\n]{0,25}\\b(?:profits?|returns?|gains?|win|accuracy|accurate|success)\\b|\\b(?:profits?|returns?|win rate|accuracy|earn|make)\\b[^.!?\\n]{0,20}(?:\\$\\s?\\d+|\\d+(?:\\.\\d+)?\\s*%)`, "giu")],
    ["ادعاء تفوق لم يثبت", "قل بصراحة إن الغرفة لم تثبت تفوقها بعد.", /(?:يتفوق|تتفوق|يهزم|تهزم) [^.!؟\n]{0,15}(?:السوق|المتداول|المحترف)|\b(?:beats?|outperforms?) the market\b/giu]
];
// Pressure and invented proof have no place in an ad for any product.
const SHOP_RULES = [
    ["ندرة أو استعجال غير مثبت", "احذف العبارة، أو اذكر الموعد الحقيقي في صفحة المنتج.", /(?:بقي|باقي|تبقى)[^.!؟\n]{0,12}(?:قطع|قطعة|نسخ|نسخة|مقاعد)|آخر (?:فرصة|قطعة|نسخة|ساعات)|(?:ينتهي|تنتهي) (?:العرض|الكمية|اليوم)|\b(?:last chance|only \d+ left|selling out|hurry)\b/giu],
    ["دليل اجتماعي بلا مصدر", "احذف الرقم، أو اعرض تقييمات حقيقية من مشترين.", /(?:آلاف|مئات|ملايين|[\d٠-٩]{2,}) (?:من )?(?:ال)?(?:عملاء|عميل|عميلًا|مشتر\p{L}*|تاجر\p{L}*|تقييم\p{L}*)|(?:الأفضل|رقم 1|الأول) في (?:السعودية|الخليج|العالم)|\b\d[\d,]* (?:happy )?(?:customers|reviews)\b/giu]
];
// "We do not promise a fixed profit" is honest; "do not miss a guaranteed profit" is not.
const DENIED = /(?:^|[\s،,(])(?:و|ف)?(?:لا|ليس|ليست|لن|لم|دون|بدون|بلا|ولا|not|no|never|without|nor)\s+(?:(?!\bonly\b)[\p{L}'-]+\s+){0,3}$/iu;
const URGE = /(?:لا|don't|do not|never)\s+(?:تفو|تضي|تترد|تدع|miss|wait|hesitate)\S*[^.!؟?\n]*$/iu;

// `shop` applies the promise rules to an ad for any product, even when it never mentions trading.
function checkClaims(input, { needNotice = true, shop = false } = {}) {
    const text = String(input ?? "").normalize("NFC").replace(/[\u064b-\u0652\u0640\u200e\u200f\u2066-\u2069]/g, ""), problems = [];
    const trading = TRADING.test(text);
    if (trading || shop) for (const [reason, fix, pattern] of shop ? [...RULES, ...SHOP_RULES] : RULES) for (const match of text.matchAll(pattern)) {
        const before = text.slice(Math.max(0, match.index - 45), match.index).split(/[.!؟?\n]/).at(-1);
        if (DENIED.test(before) && !URGE.test(before)) continue;
        problems.push({ reason, found: match[0].trim().slice(0, 80), fix });
        break;
    }
    if (trading && needNotice && !NOTICE.test(text)) problems.push({ reason: "لا يوجد تنبيه مخاطر", found: "", fix: "أضف: محتوى تعليمي، والتداول قد يؤدي إلى خسارة رأس المال." });
    return { trading, verdict: problems.length ? "BLOCK" : "PASS", problems };
}
module.exports = { checkClaims };
