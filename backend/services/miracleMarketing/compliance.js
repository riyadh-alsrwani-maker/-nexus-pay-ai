"use strict";
// Compliance gate: no misleading financial claims, rights check before publish.
const BANNED = [
  /guaranteed (profit|income|returns)/i, /risk[- ]free/i, /100%\s*(win|profit)/i,
  /ربح مضمون/, /دخل مضمون/, /بدون مخاطرة/, /ثراء سريع/, /مليونير في/,
];
function checkContent(item = {}) {
  const text = `${item.title || ""} ${item.body || ""} ${item.caption || ""}`;
  const violations = [];
  for (const pattern of BANNED) if (pattern.test(text)) violations.push(`misleading_claim:${pattern}`);
  if (item.sourceType === "third_party_clip" && !item.rightsLicense) violations.push("missing_rights_license");
  if (item.sourceType === "film_or_series" && item.rightsLicense !== "owned_or_licensed") violations.push("protected_media_not_licensed");
  if (item.financialContent && !item.riskDisclosure) violations.push("missing_risk_disclosure");
  return { ok: violations.length === 0, violations };
}
module.exports = { checkContent, BANNED };
