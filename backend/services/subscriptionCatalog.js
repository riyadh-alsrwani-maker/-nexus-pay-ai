"use strict";

const plans = Object.freeze([
    { id: "FREE", title: { ar: "مجاني", en: "Free" }, monthly: 0, yearly: 0 },
    { id: "BASIC", title: { ar: "أساسي", en: "Basic" }, monthly: 49, yearly: 490 },
    { id: "PROFESSIONAL", title: { ar: "احترافي", en: "Professional" }, monthly: 149, yearly: 1490 },
    { id: "ADVANCED", title: { ar: "ذكاء متقدم", en: "Advanced Intelligence" }, monthly: 299, yearly: 2990 },
    { id: "ENTERPRISE", title: { ar: "مؤسسات", en: "Enterprise" }, monthly: 499, yearly: 4990 }
]);

function subscriptionCatalog() {
    return { currency: "SAR", checkoutAvailable: false,
        plans: plans.map(plan => ({ ...plan, title: { ...plan.title }, status: plan.id === "FREE" ? "free" : "proposed" })) };
}

module.exports = { subscriptionCatalog };
