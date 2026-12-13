"use strict";

const languageButton = document.getElementById("language-toggle");
const navigation = document.getElementById("site-nav");
const menu = document.getElementById("menu-toggle");
let language = "ar";
const texts = [...document.querySelectorAll("[data-en]")].map(element => ({ element, ar: element.textContent, en: element.dataset.en }));
const labels = [...document.querySelectorAll("[data-en-aria-label]")].map(element => ({
    element, ar: element.getAttribute("aria-label"), en: element.dataset.enAriaLabel
}));
languageButton?.addEventListener("click", () => {
    language = language === "ar" ? "en" : "ar";
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    for (const entry of texts) entry.element.textContent = entry[language];
    for (const entry of labels) entry.element.setAttribute("aria-label", entry[language]);
    languageButton.textContent = language === "ar" ? "English" : "العربية";
    languageButton.lang = language === "ar" ? "en" : "ar";
    languageButton.setAttribute("aria-label", language === "ar" ? "Switch to English" : "التبديل إلى العربية");
});
if (menu && navigation) {
    const mobile = matchMedia("(max-width: 48rem)");
    const update = expanded => {
        navigation.hidden = mobile.matches && !expanded;
        menu.setAttribute("aria-expanded", String(!navigation.hidden));
        menu.hidden = !mobile.matches;
    };
    update(false);
    mobile.addEventListener("change", () => update(false));
    menu.addEventListener("click", () => update(navigation.hidden));
    navigation.addEventListener("click", event => { if (event.target.closest("a")) update(false); });
}
