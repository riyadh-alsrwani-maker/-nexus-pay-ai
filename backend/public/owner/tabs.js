"use strict";

// The owner workspace shows one tab at a time; Live View is the home tab.
window.ownerTabs = (() => {
    const nav = document.getElementById("workspace-tabs");
    const links = [...nav.querySelectorAll("a[href^='#']")];
    const tabs = links.map(link => document.getElementById(link.getAttribute("href").slice(1))).filter(Boolean);
    function show(id) {
        const target = id && document.getElementById(id);
        const tab = tabs.find(section => target && (section === target || section.contains(target))) ?? tabs[0];
        for (const section of tabs) section.hidden = section !== tab;
        for (const link of links) {
            const active = link.getAttribute("href") === "#" + tab.id;
            link.classList.toggle("active", active);
            if (active) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
        }
        if (target && target !== tab) target.scrollIntoView({ block: "start" });
        if (target && target.tagName === "DETAILS") target.open = true;
    }
    for (const link of links) link.addEventListener("click", event => {
        event.preventDefault();
        const id = link.getAttribute("href").slice(1);
        history.replaceState(null, "", "#" + id);
        show(id);
        window.scrollTo({ top: nav.offsetTop - 8 });
    });
    document.addEventListener("click", event => {
        const link = event.target.closest?.("a[href^='#']");
        if (!link || nav.contains(link)) return;
        const id = link.getAttribute("href").slice(1);
        if (id && document.getElementById(id) && tabs.some(tab => tab.contains(document.getElementById(id)))) { event.preventDefault(); history.replaceState(null, "", "#" + id); show(id); }
    });
    window.addEventListener("hashchange", () => show(location.hash.slice(1)));
    show(location.hash.slice(1));
    return { show: () => show(location.hash.slice(1)) };
})();
