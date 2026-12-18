"use strict";

(() => {
    const nav = document.querySelector(".workspace-nav");
    const links = [...nav.querySelectorAll("a")];
    const panels = new Map(links.map(link => [link.hash, document.getElementById(link.hash.slice(1))]));
    function select(hash, userInitiated = false) {
        if (!panels.has(hash)) {
            const target = document.getElementById(hash.slice(1));
            const section = target?.closest(".workspace-section, .quant-console");
            const parentHash = section ? "#" + section.id : "";
            hash = panels.has(parentHash) ? parentHash : links[0].hash;
            if (target?.tagName === "DETAILS") target.open = true;
        }
        for (const [id, panel] of panels) panel.hidden = id !== hash;
        if (hash === "#workspace-university") document.getElementById("owner-operations").open = true;
        for (const link of links) {
            if (link.hash === hash) link.setAttribute("aria-current", "location");
            else link.removeAttribute("aria-current");
        }
        if (!userInitiated) return;
        const heading = panels.get(hash).querySelector("h2");
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        nav.scrollIntoView({ block: "start" });
    }
    nav.addEventListener("click", event => {
        const link = event.target.closest("a");
        if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (location.hash !== link.hash) history.pushState(null, "", link.hash);
        select(link.hash, true);
    });
    addEventListener("popstate", () => select(location.hash));
    addEventListener("hashchange", () => select(location.hash));
    for (const [id, hash] of [["revenue", "#workspace-growth"], ["agent-status", "#workspace-ai"]]) {
        document.getElementById(id).addEventListener("click", () => {
            if (location.hash !== hash) history.pushState(null, "", hash);
            select(hash, true);
        });
    }
    select(location.hash);
})();
