"use strict";

(() => {
    const query = new URLSearchParams(window.location.search);
    const referral = query.get("ref")?.toLowerCase();
    const hasReferral = /^[a-f0-9]{32}$/.test(referral ?? "");
    if (hasReferral) {
        for (const link of document.querySelectorAll("[data-challenge-link]")) {
            const destination = new URL(link.href);
            destination.searchParams.set("ref", referral);
            link.href = destination.pathname + destination.search;
        }
    }
    const consent = document.getElementById("challenge-analytics-consent");
    consent.addEventListener("click", async () => {
        if (consent.disabled) return;
        consent.disabled = true;
        const channel = query.get("utm_medium");
        const source = hasReferral ? "referral" : ["search", "social"].includes(channel) ? channel : channel ? "other" : "direct";
        const status = document.getElementById("challenge-analytics-status");
        let success = false;
        try {
            let id = sessionStorage.getItem("nexus-challenge-visit");
            if (!id) {
                id = crypto.randomUUID().replaceAll("-", "");
                sessionStorage.setItem("nexus-challenge-visit", id);
            }
            const response = await fetch("/api/customer/challenge/visit", { method: "POST",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, source }) });
            success = response.ok;
        } catch { /* Consent is optional, and signup remains available. */ }
        consent.disabled = success;
        const ar = document.documentElement.lang === "ar";
        status.textContent = success ? (ar ? "سُجّلت الزيارة." : "Visit recorded.") :
            (ar ? "تعذّر تسجيل الزيارة." : "Visit could not be recorded.");
    });
})();
