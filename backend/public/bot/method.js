"use strict";

// The stop calculator. The three numbers are the rule in services/mt5Momentum.js; a test compares them.
(() => {
    const STOP_ATR = 2, MAX_COST_SHARE = 0.1, OUNCES = 1; // one ounce of gold is 0.01 lot
    const ENTRY = 3500; // an invented price
    const $ = id => document.getElementById(id), form = $("stop-form");

    function show() {
        const range = Number(form.elements.range.value), direction = form.elements.side.value === "sell" ? -1 : 1;
        const distance = range * STOP_ATR;
        $("range-value").textContent = range.toFixed(2);
        $("stop-distance").textContent = distance.toFixed(2);
        $("stop-price").textContent = (ENTRY - direction * distance).toFixed(2);
        $("stop-loss").textContent = (distance * OUNCES).toFixed(2);
        $("stop-spread").textContent = (distance * MAX_COST_SHARE).toFixed(2);
    }
    form.addEventListener("input", show);
    form.addEventListener("submit", event => event.preventDefault());
    show();
})();
