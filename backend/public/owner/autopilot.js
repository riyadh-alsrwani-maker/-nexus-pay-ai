"use strict";

window.autopilotUI = (() => {
    const $ = id => document.getElementById(id);
    const STORE = { salla: "سلة", shopify: "Shopify" };
    const STATUS = { review: ["ينتظر مراجعتك", "warn"], draft: ["مخفي في المتجر", ""], published: ["منشور", "good"], partial: ["أُضيف جزئيًا", "warn"], hidden: ["مخفي", ""], error: ["لم يُضف", "warn"], rejected: ["رفضه وكيل الاعتماد", ""] };
    const VERDICT = { approve: "قبله وكيل الاعتماد", reject: "رفضه وكيل الاعتماد", hold: "أحاله وكيل الاعتماد إليك" };
    const FIELD = { sku: "الرمز", name: "الاسم", cost: "التكلفة", shipping: "الشحن", stock: "المخزون", weight: "الوزن" };
    const HEADERS = { sku: ["sku", "الرمز", "رمز المنتج"], name: ["name", "الاسم", "اسم المنتج"], category: ["category", "الفئة", "التصنيف"], cost: ["cost", "التكلفة", "سعر المورد"],
        shipping: ["shipping", "الشحن"], stock: ["stock", "المخزون", "الكمية"], weight: ["weight", "الوزن", "الوزن (كجم)"], image: ["image", "رابط الصورة", "الصورة"], url: ["url", "رابط المنتج", "الرابط"], supplier: ["supplier", "المورد"] };
    const COUNTRY = {"SA": "السعودية", "AE": "الإمارات", "KW": "الكويت", "QA": "قطر", "BH": "البحرين", "OM": "عُمان", "JO": "الأردن", "CA": "كندا", "AU": "أستراليا", "NZ": "نيوزيلندا", "SG": "سنغافورة", "MY": "ماليزيا", "US": "أمريكا"};
    // Why a search that worked brought nothing, in the owner's words.
    function whyEmpty(x) {
        const parts = [x.variants && `${x.variants} له مقاسات أو ألوان متعددة لا يمكن بيعها كمنتج واحد`,
            x.slow && `${x.slow} توصيله أطول من ${x.maxShipDays} يومًا (أسرعها ${x.fastest} يومًا)`,
            x.dearShipping && `${x.dearShipping} شحنه أكثر من ضعف ثمنه`,
            x.noShipping && `${x.noShipping} لا يُشحن إلى بلد اخترته`, x.photos && `${x.photos} صوره أقل من 3`, x.stock && `${x.stock} مخزونه لا يكفي`,
            x.away && Object.keys(x.away).some(code => code !== "SA") && "الدول التي منعت منتجات: " + Object.entries(x.away).map(([code, n]) => `${COUNTRY[code] ?? code} (${n})`).join(" و"),
            x.known && `${x.known} موجود لدينا من قبل`, x.licence && `${x.licence} يحتاج ترخيصًا أو شهادة`, x.incomplete && `${x.incomplete} بياناته ناقصة`].filter(Boolean);
        return x.found ? ` ظهر في البحث ${x.found} منتجًا` + (parts.length ? "، واستُبعد منها: " + parts.join("، ") : "") + "." : " لم يجد البحث أي منتج بهذه الكلمات.";
    }
    const CATALOGUE_HINT = "استورد قائمة المورد ليجهّز الوكلاء منتجات قابلة للبيع.";
    let data = null, poll, busy = false, active = 0;
    const el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; };
    const sar = value => value == null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value) + " ريال";
    const explain = text => window.liveAgentsUI?.explain?.(text) ?? text;

    function parseCsv(text) {
        const first = text.trim().split(/\r?\n/, 1)[0];
        const separator = ["\t", ";", ","].find(c => first.includes(c)) ?? ",";
        const rows = [[]];
        let cell = "", quoted = false;
        const source = text.trim().replace(/^\uFEFF/, "");
        for (let i = 0; i < source.length; i++) {
            const c = source[i];
            if (quoted) { if (c === "\"" && source[i + 1] === "\"") { cell += c; i++; } else if (c === "\"") quoted = false; else cell += c; }
            else if (c === "\"" && !cell) quoted = true;
            else if (c === separator) { rows.at(-1).push(cell); cell = ""; }
            else if (c === "\n") { rows.at(-1).push(cell); cell = ""; rows.push([]); }
            else if (c !== "\r") cell += c;
        }
        rows.at(-1).push(cell);
        const head = rows.shift().map(h => h.trim().toLowerCase());
        const at = Object.fromEntries(Object.entries(HEADERS).map(([key, names]) => [key, head.findIndex(h => names.includes(h))]));
        const missing = Object.keys(FIELD).filter(key => at[key] < 0);
        if (missing.length) throw new Error("أعمدة ناقصة: " + missing.map(key => FIELD[key]).join("، "));
        return rows.filter(row => row.some(v => v.trim())).map(row => Object.fromEntries(Object.entries(at).filter(([, i]) => i >= 0).map(([key, i]) => [key, (row[i] ?? "").trim()])));
    }

    function render() {
        const s = data.settings;
        $("ap-toggle").textContent = s.enabled ? "إيقاف النظام" : "تفعيل النظام";
        $("ap-toggle").setAttribute("aria-pressed", String(s.enabled));
        const unlinked = data.stores.filter(store => s.stores.includes(store.id) && !store.configured).map(store => STORE[store.id]);
        $("ap-state").textContent = data.running ? "الوكلاء يعملون على دورة الآن…" :
            !s.enabled ? "النظام متوقف. لن يبحث الوكلاء ولن يضيفوا شيئًا حتى تفعّله." :
            !data.ready ? "النظام مفعّل، لكن البحث الحي ينتظر ربط Claude في Railway." :
            !data.catalogue.total && !s.autoSource ? "النظام مفعّل. " + CATALOGUE_HINT :
            unlinked.length ? "النظام مفعّل، والإضافة إلى المتجر تنتظر رمز الربط: " + unlinked.join("، ") + "." : `النظام يعمل 24 ساعة. جولة على المتجر والمخزون كل ${data.roundMinutes} دقائق${data.lastRound ? "، آخرها " + new Date(data.lastRound).toLocaleTimeString("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit" }) : ""}. وبحث الوكلاء عن منتجات ${s.everyHours < 1 ? "كل 3 دقائق" : s.everyHours === 1 ? "كل ساعة" : s.everyHours === 2 ? "كل ساعتين" : "كل " + s.everyHours + " ساعات"}، القادم نحو ${new Date(data.nextRun ?? Date.now()).toLocaleTimeString("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit" })}.`;
        if (!data.running && data.lastRun) $("ap-state").textContent += data.lastRun.ok
            ? ` آخر دورة: ${data.lastRun.ideas} أفكار، ${data.lastRun.prepared} منتجات جُهّزت، ${data.lastRun.listed} أُضيفت للمتجر. وكيل الاعتماد: قبل ${data.lastRun.approved ?? 0}، رفض ${data.lastRun.rejected ?? 0}، أحال إليك ${data.lastRun.held ?? 0}` + (data.lastRun.undecided ? `، ولم يحسم ${data.lastRun.undecided}.` : ".") : " تعثّرت آخر دورة: " + explain(data.lastRun.message);
        if (!data.running && data.lastRun?.supplierReached) $("ap-state").textContent += data.lastRun.sourced ? ` CJ متصل، ووصل منه ${data.lastRun.sourced} منتجًا جديدًا.` : " CJ متصل، ولم يصل منه منتج جديد في هذه الدورة." + whyEmpty(data.lastRun.supplierStats ?? {});
        if (!data.running && data.lastRun?.ok && data.lastRun.picked === 0) $("ap-state").textContent += data.lastRun.catalogue
            ? ` كان أمام الوكيل ${data.lastRun.catalogue} منتجًا ضمن هامشك، ولم يختر منها شيئًا.` : " لا يوجد منتج ضمن هامشك بعد، فلم يكن أمام الوكيل ما يختاره.";
        const cheaper = data.lastRun?.supplierStats?.cheaper;
        if (!data.running && cheaper?.count) $("ap-state").textContent += ` ${cheaper.count} من المنتجات شحنها أرخص بكثير إذا انتظر العميل حتى ${cheaper.days} يومًا: متوسط ${Math.round(cheaper.then / cheaper.count)} ريالًا بدل ${Math.round(cheaper.now / cheaper.count)}.`;
        if (!data.running && data.lastRun?.refusals?.length) $("ap-state").textContent += " أسباب الرفض: " + data.lastRun.refusals.map(x => x.name + " (" + x.reason.replace(/[.،\s]+$/, "") + ")").join("؛ ") + ".";
        if (!data.running && data.lastRun?.storeError) $("ap-state").textContent += " لم تُضف منتجات: " + data.lastRun.storeError;
        if (!data.running && data.lastRun?.notListed?.length) $("ap-state").textContent += " لم تصل المتجر: " + data.lastRun.notListed.map(x => x.name + " (" + x.reason.replace(/[.،\s]+$/, "") + ")").join("؛ ") + ". تُعاد المحاولة في الدورة القادمة.";
        if (!data.running && data.lastRun?.swapped) $("ap-state").textContent += " استبدل الوكلاء منتجًا في المتجر بمنتج أقوى.";
        if (!data.running && data.lastRun?.waiting) $("ap-state").textContent += ` قيّم الوكلاء المنتجات المتاحة كلها (${data.lastRun.judged}) ولم يجدوا فيها ما يستحق البيع، وينتظرون منتجات جديدة من CJ دون طلبات مدفوعة.`;
        if (!data.running && data.lastRun?.full) $("ap-state").textContent += " اكتمل عدد منتجات التجربة، فلم تُضف منتجات جديدة.";
        if (!data.running && data.lastRun?.doneToday) $("ap-state").textContent += " اكتمل عدد المنتجات الجديدة لليوم، ويستمر تحديث الأسعار والمخزون.";
        if (!data.running && data.lastRun?.supplierError) $("ap-state").textContent += " " + data.lastRun.supplierError + ".";
        $("ap-source").textContent = s.autoSource ? "إيقاف المورد التلقائي" : "تفعيل المورد التلقائي";
        $("ap-source").setAttribute("aria-pressed", String(s.autoSource));
        $("ap-source").disabled = busy || (!s.autoSource && !data.supplier.configured);
        $("ap-source-note").textContent = !data.supplier.configured ? "المورد التلقائي (CJ Dropshipping) ينتظر مفتاح NEXUS_CJ_API_KEY في Railway." :
            "يجلب الوكلاء منتجات CJ التي تصل السعودية خلال المدة المحددة، ويحدّثون التكلفة والمخزون يوميًا. بالتفعيل تؤكد قبولك شروط CJ لإعادة البيع واستخدام الصور. لا يُنفَّذ أي شراء تلقائيًا.";
        const used = data.items.filter(item => !["hidden", "error", "rejected"].includes(item.status)).length;
        $("ap-test-text").textContent = `تجربة السوق: ${used} من ${s.maxProducts} منتجات`;
        $("ap-test-bar").max = s.maxProducts; $("ap-test-bar").value = Math.min(used, s.maxProducts);
        $("ap-links").replaceChildren(...[["Claude", data.ready], ["المورد CJ", data.supplier.configured], ...data.stores.map(store => [STORE[store.id], store.configured])].map(([name, ok]) => {
            const li = el("li", name + ": " + (ok ? "متصل" : "ينتظر الربط"), "connect-badge"); li.dataset.tone = ok ? "good" : "warn"; return li;
        }));
        const live = data.items.filter(item => Object.values(item.listings).some(l => l.visible)).length;
        $("ap-cards").replaceChildren(...[["منتجات المورد", data.catalogue.total], ["خيارات الوكلاء ضمن هامشك (الهدف 500)", data.catalogue.sellable],
            ["تنتظر قرارًا", data.items.filter(item => item.status === "review").length], ["منشورة للعملاء", live]].map(([label, value]) => {
            const card = el("div", null, "studio-card"); card.append(el("span", label), el("strong", String(value))); return card;
        }));
        $("ap-run").disabled = busy || data.running || !s.enabled || !data.ready;
        $("ap-items").replaceChildren(...(data.items.length ? data.items.map(itemCard) : [el("p", "لا توجد منتجات بعد. تظهر هنا بعد أول دورة ناجحة.", "muted")]));
        $("ap-ideas").replaceChildren(...(data.ideas.length ? data.ideas.map(idea => {
            const li = el("li"); li.append(el("strong", idea.name), " · " + idea.why + " ");
            if (idea.source?.startsWith("https://")) { const a = el("a", "المصدر"); a.href = idea.source; a.target = "_blank"; a.rel = "noopener noreferrer"; li.append(a); }
            return li;
        }) : [el("li", "تظهر هنا أفكار البحث مع مصادرها، حتى قبل استيراد قائمة المورد.", "muted")]));
    }

    function itemCard(item) {
        const card = el("article", null, "ap-item"), [label, tone] = STATUS[item.status] ?? [item.status, ""];
        const undecided = item.status === "review" && !item.note && !item.verdict;
        const head = el("header"), badge = el("span", undecided ? "ينتظر وكيل الاعتماد" : label, "connect-badge"); badge.dataset.tone = tone;
        head.append(el("h4", item.copy.title), badge);
        const money = el("div", null, "ap-money");
        const price = el("span", "البيع "); price.append(el("strong", sar(item.price)));
        money.append(price, ...(item.cost == null ? [] : [el("span", `التكلفة ${sar(item.cost)} والشحن ${sar(item.shipping)}`)]), el("span", "نسبتنا " + item.margin + "٪ = " + sar(item.profit)));
        card.append(head, money, el("p", "سبب الاختيار: " + item.why));
        if (item.verdict) {
            const p = el("p", VERDICT[item.verdict.decision] + ": " + item.verdict.reason + (item.verdict.local ? " · السعر المحلي " + sar(item.verdict.local) + " " : " "));
            if (item.verdict.source) { const a = el("a", "المصدر"); a.href = item.verdict.source; a.target = "_blank"; a.rel = "noopener noreferrer"; p.append(a); }
            card.append(p);
        } else if (item.status === "review" && !item.note) card.append(el("p", "ينتظر قرار وكيل الاعتماد في الدورة القادمة."));
        if (item.note && item.verdict?.decision !== "hold") card.append(el("p", item.note, "ap-note"));
        const details = el("details"), text = [item.copy.intro, ...item.copy.benefits.map(b => "• " + b), ...item.copy.faq.map(f => f.q + "\n" + f.a),
            ...(item.copy.reel.length ? ["سكربت الفيديو:", ...item.copy.reel] : []), ...(item.copy.caption ? ["نص المنشور:", item.copy.caption] : [])].join("\n");
        details.append(el("summary", "نص الصفحة والفيديو"), el("pre", text));
        const actions = el("div", null, "actions"), visible = Object.values(item.listings).some(l => l.visible);
        const act = (name, action) => { const b = el("button", name); b.type = "button"; b.disabled = busy; b.onclick = () => send("autopilot/items/" + item.id + "/" + action, {}, "ap-state"); actions.append(b); };
        if (item.status !== "rejected" && (!visible || item.status === "partial")) act("انشر للعملاء", "publish");
        if (!visible && !["draft", "rejected"].includes(item.status)) act("أضف مخفيًا", "draft");
        if (visible) act("أخفِ من المتجر", "hide");
        if (item.status !== "rejected") card.append(details, actions);
        for (const [store, listing] of Object.entries(item.listings)) if (listing.visible && /^https:\/\//.test(listing.url ?? "")) {
            const a = el("a", "افتح في " + STORE[store]); a.href = listing.url; a.target = "_blank"; a.rel = "noopener noreferrer"; card.append(a);
            // X counts any link as 23 characters; a caption that does not fit gives way to the product title.
            const caption = item.copy.caption && [...item.copy.caption].length <= 250 ? item.copy.caption : item.copy.title;
            const x = el("a", "انشره في X"); x.href = "https://x.com/intent/post?" + new URLSearchParams({ text: caption, url: listing.url }); x.target = "_blank"; x.rel = "noopener noreferrer";
            card.append(" · ", x);
        }
        return card;
    }

    function fillSettings() {
        const form = $("ap-settings");
        for (const [key, value] of Object.entries(data.settings)) if (key !== "stores" && key !== "countries" && form.elements[key]) form.elements[key].value = value;
        for (const box of form.querySelectorAll("[name=stores]")) box.checked = data.settings.stores.includes(box.value);
        for (const box of form.querySelectorAll("[name=countries]")) box.checked = data.settings.countries.includes(box.value);
    }
    async function refresh(session) {
        const next = await request("autopilot");
        if (session !== active) return;
        data = next; render(); schedule(session);
    }
    function schedule(session) { clearTimeout(poll); if (data?.running) poll = setTimeout(() => refresh(session).catch(() => {}), 30_000); }
    async function send(path, body, statusId, done) {
        if (busy || !data) return;
        const session = active;
        busy = true; render(); $(statusId).textContent = "جارٍ التنفيذ…";
        let message = "";
        try {
            const next = await request(path, { body });
            if (session !== active) return;
            if (next.settings) data = next; else await refresh(session);
            message = done ?? "";
        } catch (error) { message = explain(error.message); }
        finally {
            busy = false;
            if (session === active) { render(); schedule(session); if (message || statusId !== "ap-state") $(statusId).textContent = message; }
        }
    }

    $("ap-toggle").onclick = () => send("autopilot/settings", { enabled: !data?.settings.enabled }, "ap-state");
    $("ap-source").onclick = () => send("autopilot/settings", { autoSource: !data?.settings.autoSource }, "ap-state");
    $("ap-run").onclick = () => send("autopilot/run", {}, "ap-state");
    $("ap-settings").onsubmit = event => {
        event.preventDefault();
        const form = new FormData(event.target), body = Object.fromEntries([...form].filter(([key]) => key !== "stores" && key !== "countries"));
        send("autopilot/settings", { ...body, stores: form.getAll("stores"), countries: form.getAll("countries") }, "ap-settings-status", "حُفظت الإعدادات. تسري على المنتجات الجديدة.");
    };
    $("ap-import").onsubmit = async event => {
        event.preventDefault();
        const form = event.target, status = $("ap-import-status"), session = active;
        let rows;
        try { rows = parseCsv(form.elements.csv.value); } catch (error) { status.textContent = error.message; return; }
        if (!rows.length) { status.textContent = "لم أجد منتجات تحت صف العناوين."; return; }
        const button = form.querySelector("button"); button.disabled = true;
        let saved = 0; const rejected = [];
        try {
            for (let i = 0; i < rows.length; i += 15) {
                status.textContent = `جارٍ الاستيراد ${i} من ${rows.length}…`;
                const result = await request("autopilot/import", { body: { rows: rows.slice(i, i + 15), permission: form.elements.permission.checked } });
                saved += result.saved; rejected.push(...result.rejected.map(r => ({ row: i + r.index + 2, field: FIELD[r.field] ?? r.field })));
            }
            status.textContent = `استُورد ${saved} منتجًا.` + (rejected.length ? ` رُفض ${rejected.length}: ` + rejected.slice(0, 5).map(r => `السطر ${r.row} (${r.field})`).join("، ") : "");
            await refresh(session);
        } catch (error) { status.textContent = (saved ? `استُورد ${saved} ثم توقف: ` : "") + error.message; }
        finally { button.disabled = false; }
    };

    async function start() {
        const session = ++active;
        try { await refresh(session); fillSettings(); } catch { if (session === active) $("ap-state").textContent = "تعذّر تحميل البيع الآلي. حدّث الصفحة."; }
    }
    function clear() {
        active++; clearTimeout(poll); data = null; busy = false;
        for (const id of ["ap-links", "ap-cards", "ap-items", "ap-ideas"]) $(id).replaceChildren();
        for (const id of ["ap-state", "ap-test-text", "ap-source-note", "ap-import-status", "ap-settings-status"]) $(id).textContent = "";
        $("ap-import").reset(); $("ap-settings").reset();
    }
    return { start, clear, parseCsv };
})();
