"use strict";

// The page is written in Arabic. ?lang=en shows it in English, from the pairs in en.js, and the choice is remembered.
// This file runs before the page is drawn, so the direction is right from the start.
(() => {
    const KEEP = "miracle-lang", root = document.documentElement, ATTRIBUTES = ["aria-label", "title", "alt", "content"], WAIT_MS = 3000;
    const asked = new URLSearchParams(location.search).get("lang");
    let kept = null;
    try { if (asked === "en" || asked === "ar") localStorage.setItem(KEEP, asked); kept = localStorage.getItem(KEEP); } catch { /* the address still decides */ }
    const lang = (asked === "en" || asked === "ar" ? asked : kept) === "en" ? "en" : "ar";
    let pairs = {};

    const t = (text, ...values) => (pairs[text] ?? text).replace(/\{(\d)\}/g, (_, i) => values[i]);
    function translate(page) {
        const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const node = walker.currentNode, key = node.data.replace(/\s+/g, " ").trim();
            if (Object.hasOwn(pairs, key)) node.data = node.data.replace(/\S[\s\S]*\S|\S/, () => pairs[key]);
        }
        for (const name of ATTRIBUTES) for (const node of page.querySelectorAll(`[${name}]`)) node.setAttribute(name, t(node.getAttribute(name)));
    }
    function load(english) {
        if (lang === "en") {
            pairs = english;
            translate(root);
            const other = document.getElementById("other-language");
            Object.assign(other, { href: "?lang=ar", textContent: "العربية", lang: "ar", dir: "rtl" });
        }
        root.classList.remove("translating");
    }

    window.miracle = Object.freeze({ lang, t, load });
    if (lang === "ar") return;
    root.lang = "en";
    root.dir = "ltr";
    root.classList.add("translating");
    setTimeout(() => root.classList.remove("translating"), WAIT_MS); // if the pairs never arrive, the Arabic page still shows
})();
