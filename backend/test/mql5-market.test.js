"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "..");
const ea = fs.readFileSync(path.join(root, "mql5/market/NexusGridAI_Pro_Market.mq5"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "mql5/market/market-manifest.json"), "utf8"));
const pageEn = fs.readFileSync(path.join(root, "docs/mql5-market/PRODUCT_PAGE_EN.md"), "utf8");
const pageAr = fs.readFileSync(path.join(root, "docs/mql5-market/PRODUCT_PAGE_AR.md"), "utf8");

test("market EA has no external license check, DLL, web request or account binding", () => {
  for (const banned of [/WebRequest/, /#import/, /ACCOUNT_LOGIN/, /SocketCreate/, /URLDownload/, /NexusLicense/])
    assert.ok(!banned.test(ea), `banned pattern present: ${banned}`);
  assert.strictEqual(manifest.externalLicenseCheck, false);
  assert.strictEqual(manifest.dllImport, false);
  assert.strictEqual(manifest.webRequest, false);
  assert.strictEqual(manifest.accountBindingInCode, false);
});

test("market pricing is 30 USD/month and 500 USD/3 months with 5 activations", () => {
  assert.strictEqual(manifest.pricing.rental1MonthUSD, 30);
  assert.strictEqual(manifest.pricing.rental3MonthsUSD, 500);
  assert.strictEqual(manifest.pricing.activations, 5);
  assert.strictEqual(manifest.pricing.net3MonthsUSD, 400); // after 20% platform commission
  assert.ok(pageEn.includes("30 USD") && pageEn.includes("500 USD"));
  assert.ok(pageAr.includes("30 دولاراً") && pageAr.includes("500 دولار"));
});

test("product pages carry a risk warning and no profit promise", () => {
  assert.ok(/Risk warning/.test(pageEn) && /No profit is promised/.test(pageEn));
  assert.ok(pageAr.includes("تحذير مخاطر") && pageAr.includes("لا"));
  for (const page of [pageEn, pageAr])
    assert.ok(!/guaranteed profit|ربح مضمون(?!.*لا)/i.test(page.replace("لا يوجد أي وعد أو ضمان ربح", "")));
});

test("market EA keeps risk guards: kill switch, lot guard, trailing stop", () => {
  assert.ok(ea.includes("KILL_SWITCH"));
  assert.ok(ea.includes("InpLotRaiseMinEquity"));
  assert.ok(ea.includes("ManageTrailingStops"));
  assert.ok(ea.includes('#property version   "2.21"'));
});
