"use strict";

// Owner screen of the ad team: read the text, watch the film, approve, then post by API or with the phone's share sheet.
window.adTeamUI = (() => {
    const $ = id => document.getElementById(id), el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const STATUS = { writing: "الكاتب يعمل", review: "ينتظر قرارك", approved: "معتمد", rejected: "مرفوض" };
    const POST = { sending: "يُنشر الآن", posted: "نُشر", shared: "نشرته بنفسك", failed: "لم يُنشر", uncertain: "غير مؤكد: افتح حسابك وتحقق قبل أن تعيد النشر" };
    const DOES = { strategist: "يختار الفكرة", writer: "يكتب النص", director: "يختار الفيديو", auditor: "يفحص الصدق", publisher: "ينشر بعد موافقتك", analyst: "يقيس الزوار" };
    const X = { account: "MIRACLE4nm", limit: 280 }; // a free X account cannot post longer text
    let session = 0, timer, names = {};
    const say = text => { $("ad-status").textContent = text; };
    const act = (button, work) => { button.onclick = async () => { button.disabled = true; try { await work(); await refresh(); } catch (error) { say(error.message); } finally { button.disabled = false; } }; return button; };
    const button = text => { const node = el("button", text); node.type = "button"; return node; };

    function share(ad, caption) {
        const box = el("div", null, "ad-share"), open = button("انشر من جوالك"), save = el("a", "نزّل الفيديو", "ad-save"), copy = button("انسخ النص"); let film = null;
        save.href = ad.film; save.download = `MIRACLE_${ad.topic}.mp4`;
        // The film is fetched first: a phone opens the share sheet only right after a tap.
        open.onclick = async () => {
            if (!film) {
                open.disabled = true; open.textContent = "يُجهَّز الفيديو";
                try { const reply = await fetch(ad.film); if (!reply.ok) throw new Error(); film = new File([await reply.blob()], save.download, { type: "video/mp4" }); open.textContent = "افتح المشاركة"; }
                catch { open.textContent = "انشر من جوالك"; say("تعذّر تحميل الفيديو. حاول مرة أخرى."); }
                open.disabled = false; return;
            }
            try { await navigator.clipboard?.writeText(caption); } catch { /* the copy button remains */ }
            if (!navigator.canShare?.({ files: [film] })) { say("جهازك لا يفتح المشاركة. نزّل الفيديو وانسخ النص، ثم انشره من التطبيق."); return; }
            try { await navigator.share({ files: [film], text: caption }); say("إن لم يظهر النص في التطبيق فألصقه، فقد نسخناه لك."); } catch (error) { if (error.name !== "AbortError") say("لم تُفتح المشاركة. نزّل الفيديو وانشره من التطبيق."); }
        };
        copy.onclick = async () => { try { await navigator.clipboard.writeText(caption); say("نُسخ النص."); } catch { say("تعذّر النسخ. حدّد النص وانسخه."); } };
        const x = el("a", "انشر النص في X", "ad-save"); x.target = "_blank"; x.rel = "noopener noreferrer";
        x.href = "https://x.com/intent/post?text=" + encodeURIComponent(caption);
        box.append(open, save, copy, ...([...caption].length <= X.limit ? [x] : [])); return box;
    }
    function card(ad, data) {
        const box = el("article", null, "ad-card"), film = el("video"), body = el("div"), head = el("header"); head.append(el("h4", ad.title), el("span", STATUS[ad.status], "connect-badge"));
        Object.assign(film, { src: ad.film, controls: true, preload: "metadata", playsInline: true }); film.setAttribute("aria-label", "فيديو " + ad.title);
        const trail = el("ul", null, "ad-trail"); trail.append(...ad.trail.map(([who, text]) => { const li = el("li"); li.append(el("b", names[who]), " ", text); return li; }));
        body.append(head); if (ad.product) { const page = el("a", `${ad.product.name} · ${ad.product.price} ريالًا`, "ad-save"); page.href = ad.product.url; page.target = "_blank"; page.rel = "noopener"; body.append(page); }
        if (ad.status === "review") {
            const label = el("label", "نص الإعلان"), text = el("textarea"), ticks = el("div", null, "ad-channels"); text.rows = 7; text.maxLength = 2000; text.value = ad.caption; label.append(text);
            const boxes = data.connected.map(id => { const tick = el("label"), input = el("input"); input.type = "checkbox"; input.value = id; tick.append(input, " " + data.channels[id]); ticks.append(tick); return input; });
            const chosen = () => boxes.filter(b => b.checked).map(b => b.value), yes = button("أوافق على هذا النص"), no = button("ارفض");
            for (const b of boxes) b.onchange = () => { yes.textContent = chosen().length ? "أوافق وانشر في " + chosen().map(id => data.channels[id]).join(" و") : "أوافق على هذا النص"; };
            act(yes, async () => { await request(`academy/ads/${ad.id}/decision`, { body: { approve: true, caption: text.value, channels: chosen() } }); say(chosen().length ? "وافقت. الناشر يعمل الآن." : "وافقت. انشره من جوالك."); });
            act(no, () => request(`academy/ads/${ad.id}/decision`, { body: { approve: false } }));
            const count = el("p", null, "muted"), measure = () => { const n = [...text.value].length; count.textContent = `${n} حرفًا · ` + (n <= X.limit ? `يناسب X (‎@${X.account})` : `أطول من حد X وهو ${X.limit}. اختصره إن أردت نشره هناك`); };
            text.oninput = measure; measure();
            const row = el("div", null, "actions"); row.append(yes, no); body.append(label, count, ticks, row);
        } else if (ad.status !== "writing") body.append(el("p", ad.caption, "ad-text"));
        if (ad.status === "approved") {
            body.append(share(ad, ad.caption)); const marks = el("div", null, "ad-channels");
            for (const [id, name] of Object.entries(data.channels)) {
                const post = ad.posts[id];
                if (post && !["failed", "uncertain"].includes(post.state)) marks.append(el("span", `${name}: ${POST[post.state]}`, "connect-badge"));
                else { if (post) marks.append(el("span", `${name}: ${POST[post.state]}${post.error ? ` (${post.error})` : ""}`, "connect-badge")); marks.append(act(button(`نشرته في ${name}`), () => request(`academy/ads/${ad.id}/shared`, { body: { channel: id } }))); }
            }
            body.append(marks);
        }
        const how = el("details"); how.append(el("summary", "عمل الوكلاء"), trail); body.append(how); box.append(film, body); return box;
    }
    async function refresh() {
        const current = session, data = await request("academy/ads"); if (current !== session) return; names = Object.fromEntries(data.agents);
        $("ad-agents").replaceChildren(...data.agents.map(([id, name]) => { const li = el("li"); li.append(el("b", name), el("span", DOES[id])); return li; }));
        $("ad-auto").textContent = data.automatic ? "أوقف الإعلان اليومي" : "إعلان كل يوم"; $("ad-auto").setAttribute("aria-pressed", String(data.automatic));
        act($("ad-auto"), async () => { await request("academy/ads/automatic", { body: { on: !data.automatic } }); say(data.automatic ? "توقف التجهيز اليومي." : "سيجهّز الفريق إعلانًا كل يوم وينتظر موافقتك."); });
        // Do not rebuild a card while its text is being edited.
        if (!$("ad-list").contains(document.activeElement) || document.activeElement.tagName !== "TEXTAREA") $("ad-list").replaceChildren(...(data.ads.length ? data.ads.map(ad => card(ad, data)) : [el("p", "لا إعلانات بعد. اضغط «جهّز إعلانًا لمنتج».")]));
        $("ad-visits").replaceChildren(...(data.visits.length ? data.visits.map(row => { const li = el("li"); li.append(el("b", data.channels[row.source] ?? "مباشر"), el("span", `${row.visits} زيارة`), el("span", `${row.lessons} درسًا فُتح`)); return li; }) : [el("li", "لا زيارات مسجلة بعد.")]));
        $("ad-links").replaceChildren(...Object.entries(data.channels).map(([id, name]) => { const li = el("li"), code = el("code", `${location.origin}/academy/?from=${id}`); code.dir = "ltr"; li.append(el("b", name), code); return li; }));
        clearTimeout(timer); if (data.ads.some(ad => ad.status === "writing" || Object.values(ad.posts).some(post => post.state === "sending"))) timer = setTimeout(() => refresh().catch(() => {}), 15_000);
    }
    for (const [id, kind] of [["ad-make", "academy"], ["ad-product", "product"]]) act($(id), async () => { say("الفريق يعمل."); await request("academy/ads", { body: { kind } }); say("جاهز لمراجعتك."); });
    return { start: () => refresh().catch(error => say(error.message)), clear() { session++; clearTimeout(timer); $("ad-list").replaceChildren(); } };
})();
