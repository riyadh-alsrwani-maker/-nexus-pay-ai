"use strict";

// The pass page: opens the shop links, starts a code, and counts the remaining time down against the server's clock.
(() => {
    const $ = id => document.getElementById(id), SVG = "http://www.w3.org/2000/svg";
    const HOUR = 3_600_000, REFRESH_MS = 60_000, KEEP = "miracle-bot-code";
    const PLANS = { day: { marks: 24, length: 24 * HOUR }, week: { marks: 7, length: 168 * HOUR } };
    const TERMINAL = { connected: "MT5 متصل.", stale: "انقطع اتصال MT5. تأكد من أنه مفتوح.", waiting: "ننتظر أول اتصال من MT5." };
    const AGREE = { real: "أفهم أن الصفقات بمالي الحقيقي، وأنني قد أخسره.", demo: "أفهم أن البوت قد يخسر." };
    let servers = { demo: ["Tickmill-Demo"] };
    let pass = null, code = null, skew = 0, ticking, polling;

    // The agreement differs for real money, so changing the account type clears it.
    function chooseKind(kind) {
        const form = $("form");
        form.elements.kind.value = kind;
        form.elements.accepted.checked = false;
        $("agree-text").textContent = AGREE[kind];
        $("server").replaceChildren(...servers[kind].map(name => new Option(name)));
    }
    // More than one contract needs its own agreement, and every change of the number asks for it again.
    function showSize(form) {
        const count = Number(form.elements.contracts.value), many = count > 1, agree = form.elements.sizeAccepted;
        form.querySelector("[data-cost]").textContent = Number.isInteger(count) && count >= 1 && count <= 100
            ? `كل عقد 0.01 لوت. إذا تحرك الذهب دولارًا واحدًا ضدك، تخسر نحو ${count} دولار.` : "اكتب عددًا من 1 إلى 100.";
        form.querySelector("[data-size-agree]").hidden = !many;
        agree.required = many;
        agree.checked = false;
    }
    const sizeOf = form => ({ contracts: Number(form.elements.contracts.value), sizeAccepted: form.elements.sizeAccepted.checked });

    // The server decides whether customers' real accounts are open. Until it says so, the page shows them as closed.
    function showReal(open) {
        for (const node of document.querySelectorAll("[data-real]")) node.hidden = (node.dataset.real === "open") !== open;
        $("form").querySelector("[value=real]").disabled = !open;
        chooseKind(open ? "real" : "demo");
    }

    function drawDial(svg, marks, lit, center) {
        const parts = Array.from({ length: marks }, (_, i) => {
            const angle = (i + 0.5) / marks * 2 * Math.PI, line = document.createElementNS(SVG, "line");
            const [x, y] = [Math.sin(angle), -Math.cos(angle)];
            for (const [name, value] of Object.entries({ x1: x * 74, y1: y * 74, x2: x * 102, y2: y * 102 })) line.setAttribute(name, value.toFixed(2));
            line.setAttribute("class", i < lit ? "mark on" : "mark");
            return line;
        });
        for (const [text, y, name] of center ?? []) {
            const node = document.createElementNS(SVG, "text");
            node.setAttribute("y", y);
            if (name) node.setAttribute("class", name);
            node.textContent = text;
            parts.push(node);
        }
        svg.replaceChildren(...parts);
    }
    async function call(path, body) {
        const options = body ? { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" };
        const reply = await fetch("/api/bot-pass/" + path, options).catch(() => { throw new Error("تعذّر الاتصال. تأكد من الإنترنت، وسنحاول من جديد."); });
        const data = await reply.json().catch(() => null);
        if (!reply.ok) throw Object.assign(new Error(data?.message ?? "تعذّر الاتصال. حاول بعد قليل."), { status: reply.status });
        return data;
    }
    function say(error) {
        $("message").textContent = error ? error.message : "";
        $("message").hidden = !error;
    }
    const pad = value => String(value).padStart(2, "0");
    function clockText(ms) {
        const seconds = Math.max(0, Math.ceil(ms / 1000)), hours = Math.floor(seconds / 3600);
        return `${pad(hours)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
    }
    const over = { expired: "انتهى اشتراكك", revoked: "أُلغي هذا الرمز" };

    function tick() {
        const { marks, length } = PLANS[pass.plan], left = pass.state === "active" ? Date.parse(pass.expiresAt) - Date.now() - skew : 0;
        drawDial($("pass-dial"), marks, Math.ceil(left / (length / marks)));
        $("left").textContent = clockText(left);
        if (left > 0 || pass.state !== "active") return;
        clearInterval(ticking); // ask once; a failed request tries again after a minute
        refresh();
    }
    function render() {
        const active = pass.state === "active";
        $("form").hidden = true;
        $("pass").hidden = false;
        $("left-label").textContent = active ? "الوقت المتبقي" : over[pass.state];
        $("ends").textContent = active ? "ينتهي وحده في " + new Date(pass.expiresAt).toLocaleString("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
            : "لن يرسل البوت أوامر جديدة. الصفقة المفتوحة، إن وُجدت، يبقى وقف خسارتها وهدفها عند الوسيط.";
        $("terminal").textContent = !active ? "" : TERMINAL[pass.terminal] + (pass.stuck ? " لم يؤكد MT5 آخر أمر، فلن تصل أوامر جديدة حتى يؤكده. أبقِه مفتوحًا، وإن استمر هذا فتواصل مع المتجر." : "") + (pass.locked ? " أوقفنا الأوامر الجديدة على الحسابات الحقيقية. تواصل مع المتجر بشأن بقية مدتك." : pass.source ? "" : " البوت الرئيسي متوقف مؤقتًا، فلن تصل قرارات جديدة الآن.");
        $("trades").textContent = pass.openTrades === undefined ? "" : `صفقات مفتوحة ${pass.openTrades}، ومغلقة ${pass.closedTrades}، والنتيجة ${pass.result.toFixed(2)} بعملة حسابك.`;
        $("key-box").hidden = $("size-form").hidden = !active;
        $("leave").textContent = active ? "اخرج من هذا الجهاز" : "فعّل رمزًا آخر";
        $("key").value = pass.secret ?? "";
        tick();
    }
    function show(next) {
        pass = next;
        skew = Date.parse(next.now) - Date.now();
        clearInterval(ticking);
        clearTimeout(polling);
        if (next.state === "active") {
            ticking = setInterval(tick, 1000);
            polling = setTimeout(refresh, REFRESH_MS);
        }
        render();
    }
    async function refresh() {
        clearTimeout(polling);
        const current = code;
        try {
            const next = await call("status", { code: current });
            if (current !== code) return;
            if (next.state === "unused") return leave();
            say(null);
            if (!pass) { $("size").value = next.contracts ?? 1; showSize($("size-form")); } // after a reload
            show(next);
        } catch (error) {
            if (current !== code) return;
            if (error.status === 401) leave(); else polling = setTimeout(refresh, REFRESH_MS);
            say(error);
        }
    }
    function remember(value) { try { if (value) sessionStorage.setItem(KEEP, value); else sessionStorage.removeItem(KEEP); } catch { /* the page works without it */ } }
    function leave() {
        code = pass = null;
        clearInterval(ticking);
        clearTimeout(polling);
        remember(null);
        $("key").value = "";
        $("pass").hidden = true;
        $("form").hidden = false;
    }

    $("form").onsubmit = async event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget), button = event.currentTarget.querySelector("button"), typed = fields.get("code").trim();
        button.disabled = true;
        say(null);
        try {
            const next = await call("activate", { code: typed, login: fields.get("login").trim(), server: fields.get("server"), accepted: fields.get("accepted") === "on", realMoney: fields.get("kind") === "real" && fields.get("accepted") === "on", ...sizeOf($("form")) });
            code = typed;
            remember(code);
            $("size").value = next.contracts;
            showSize($("size-form"));
            show(next);
        } catch (error) { say(error); }
        button.disabled = false;
    };
    $("size-form").onsubmit = async event => {
        event.preventDefault();
        const form = event.currentTarget, button = form.querySelector("button"), current = code;
        button.disabled = true;
        $("size-saved").textContent = "";
        say(null);
        try {
            const next = await call("size", { code: current, ...sizeOf(form) });
            if (current === code) {
                show(next);
                $("size-saved").textContent = `صار العدد ${next.contracts}. اكتب العدد نفسه في Contracts داخل MT5.`;
            }
        } catch (error) { say(error); }
        button.disabled = false;
    };
    for (const form of [$("form"), $("size-form")]) {
        form.elements.contracts.addEventListener("input", () => showSize(form));
        showSize(form);
    }
    $("form").addEventListener("change", event => { if (event.target.name === "kind") chooseKind(event.target.value); });
    $("copy").onclick = async () => {
        try { await navigator.clipboard.writeText($("key").value); $("copy").textContent = "نُسخ المفتاح"; } catch { $("key").select(); }
        setTimeout(() => { $("copy").textContent = "انسخ المفتاح"; }, 2000);
    };
    $("leave").onclick = () => { leave(); say(null); };
    document.addEventListener("visibilitychange", () => { if (!document.hidden && pass?.state === "active") refresh(); });

    call("overview").then(({ plans, real, servers: offered }) => {
        if (offered?.demo && offered.real) { servers = offered; showReal(real === true); }
        for (const { id, storeUrl } of plans) if (storeUrl) {
            $("buy-" + id).href = storeUrl;
            $("buy-" + id).hidden = false;
            $("closed-" + id).hidden = true;
        }
    }).catch(() => { /* the page already says that buying is closed */ });
    try { code = sessionStorage.getItem(KEEP); } catch { code = null; }
    if (code) refresh();
})();
