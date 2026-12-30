"use strict";

// MIRACLE agents live on the Live View: on the 3D globe and on the Middle East map. Their status comes from the
// owner's task queue; nothing here invents activity. Clicking an agent opens its card, where the owner can give it work.
window.liveAgentsUI = (() => {
    const TEAMS = [
        { id: "command", name: "القيادة", city: "الرياض", lat: 24.71, lon: 46.68, label: [0, -30], agents: ["CENTRAL_ORCHESTRATOR"] },
        { id: "store_studio", name: "استوديو المتاجر", city: "دبي", lat: 25.2, lon: 55.27, label: [56, -2],
            agents: ["STORE_STRATEGIST", "STORE_STRUCTURE_ANALYST", "OFFER_PRICING_ANALYST", "CUSTOMER_PSYCHOLOGIST", "ARABIC_COPYWRITER", "PURCHASE_ADVISOR", "MENA_LOCALIZATION", "ADS_CREATIVE_STRATEGIST", "CONVERSION_AUDITOR", "COMMERCE_COMPLIANCE_REVIEWER"] },
        { id: "marketing_team", name: "فريق التسويق", city: "القاهرة", lat: 30.04, lon: 31.24, label: [-52, -26],
            agents: ["MARKETING", "CAMPAIGN_PLANNER", "CONTENT_CREATOR", "BRAND_GUARDIAN", "COMPETITIVE_ANALYST", "EMAIL_MARKETER", "SEO_SPECIALIST", "PERFORMANCE_ANALYST"] },
        { id: "sales_team", name: "فريق المبيعات", city: "جدة", lat: 21.54, lon: 39.17, label: [-54, 18],
            agents: ["SALES_LEAD", "LEAD_RESEARCHER", "ACCOUNT_RESEARCHER", "OUTREACH_WRITER", "CALL_COACH", "DEAL_ANALYST"] },
        { id: "opportunities", name: "الأسواق والفرص", city: "نيروبي", lat: -1.29, lon: 36.82, label: [0, 22], agents: ["OPPORTUNITY_SCOUT", "MARKET_INTELLIGENCE"] },
        { id: "academy", name: "أكاديمية التداول", city: "الدوحة", lat: 25.29, lon: 51.53, label: [10, 34], agents: ["TRADING_PROFESSOR", "MARKET_SCREENER", "TRADE_ANALYST", "ENTRY_TIMER", "MARKET_WATCHER", "TIME_MACHINE", "BUDGET_PLANNER", "RISK_GATEKEEPER", "PAPER_BROKER", "HONEST_AUDITOR"] }
    ];
    const AGENTS = {
        CENTRAL_ORCHESTRATOR: ["المدير التنفيذي", "تتحدث معه في تبويب «المدير التنفيذي»، فيوزّع العمل على الوكلاء ويراجعه."],
        OPPORTUNITY_SCOUT: ["باحث الفرص", "يبحث يوميًا عن فرص دخل لـ MIRACLE من بيانات متاجرك والأسواق، مع اختبار مجاني لكل فكرة."],
        MARKET_INTELLIGENCE: ["محلل الأسواق", "يقارن أسواق الخليج وإفريقيا بالمؤشرات العامة ويذكر البيانات الناقصة."],
        STORE_STRATEGIST: ["استراتيجي المتاجر", "يحوّل تحليل متجر ناجح إلى خطة إطلاق أصلية لسوق واحد."],
        STORE_STRUCTURE_ANALYST: ["محلل بنية الصفحة", "يشرح ترتيب أقسام صفحة المنتج وسؤال العميل الذي يجيب عنه كل قسم."],
        OFFER_PRICING_ANALYST: ["محلل العروض والتسعير", "يصمّم عروضًا صادقة بالعملة المحلية مع الضريبة والتقريب."],
        ARABIC_COPYWRITER: ["كاتب المحتوى العربي", "يكتب وصف المنتج والعناوين والأسئلة الشائعة بالعربية."],
        CUSTOMER_PSYCHOLOGIST: ["أخصائي علم نفس العميل", "يفهم من يحتاج المنتج، ومشكلته، وما يتردد بسببه، ليجيب عنه نص الصفحة والفيديو. بلا ضغط ولا تخويف."],
        PURCHASE_ADVISOR: ["مستشار الشراء", "يكتب في صفحة المنتج لمن يناسب ولمن لا يناسب، ليختار العميل بثقة."],
        MENA_LOCALIZATION: ["خبير التوطين", "يضبط الدفع والتوصيل واللغة لكل سوق خليجي أو إفريقي."],
        ADS_CREATIVE_STRATEGIST: ["مخطط الإعلانات", "يقترح زوايا إعلانية وسكربتات فيديو لسناب وتيك توك وإنستغرام."],
        CONVERSION_AUDITOR: ["مدقق التحويل", "يكشف الاستعجال الوهمي والتقييمات غير الموثقة ويقترح بدائل صادقة."],
        COMMERCE_COMPLIANCE_REVIEWER: ["مراجع الامتثال", "يراجع الخطة مقابل أنظمة التجارة الإلكترونية في بلد البيع."],
        MARKETING: ["مدير التسويق", "يحوّل أهدافك إلى خطة تسويق ويوزّعها على الفريق."],
        CAMPAIGN_PLANNER: ["مخطط الحملات", "يخطط الحملة: الجمهور والرسائل والقنوات والتقويم الأسبوعي."],
        CONTENT_CREATOR: ["صانع المحتوى", "يكتب منشورات وسكربتات ورسائل تسويقية بالعربية أولًا."],
        BRAND_GUARDIAN: ["حارس الهوية", "يراجع المسودات مقابل صوت العلامة ويصحّح الادعاءات."],
        COMPETITIVE_ANALYST: ["محلل المنافسين", "يقارن عروض المنافسين وأسعارهم ورسائلهم والفجوات."],
        EMAIL_MARKETER: ["مسوّق الرسائل", "يصمّم رسائل البريد وواتساب: الترحيب والسلة المتروكة وما بعد الشراء."],
        SEO_SPECIALIST: ["أخصائي البحث (SEO)", "يدقّق الظهور في محركات البحث بالعربية والإنجليزية."],
        PERFORMANCE_ANALYST: ["محلل الأداء", "يقرأ أداء المتجر والحملات من بياناتك فقط ويقترح اختبارات."],
        SALES_LEAD: ["مدير المبيعات", "يضع خطة المبيعات الأسبوعية لبيع MIRACLE للتجار."],
        LEAD_RESEARCHER: ["باحث العملاء", "يجد تجارًا مناسبين مع سبب موثّق وطرق تواصلهم المنشورة فقط."],
        ACCOUNT_RESEARCHER: ["باحث الحسابات", "يبحث عن متجر أو شركة من مصادر عامة ويقترح أسئلة الاكتشاف."],
        OUTREACH_WRITER: ["كاتب التواصل", "يكتب مسودات رسائل تواصل فردية لمراجعتك؛ لا يرسل شيئًا."],
        CALL_COACH: ["مدرب المكالمات", "يحضّر المكالمات ويلخّص الملاحظات ويقترح الرد على الاعتراضات."],
        DEAL_ANALYST: ["محلل الصفقات", "يراجع الصفقات والتوقعات ويحدّد المخاطر والخطوة التالية."],
        TRADING_PROFESSOR: ["بروفيسور التداول", "يشرح التداول وإدارة المخاطرة لطلاب الأكاديمية. يعلّم ولا يقدّم توصيات."],
        MARKET_SCREENER: ["المنقّب", "يفحص الأسواق بقواعد مكتوبة مسبقًا ويذكر نتيجة كل قاعدة."],
        TRADE_ANALYST: ["المحلّل", "يشرح ما تظهره البيانات والدليل المخالف وما ينقصها."],
        ENTRY_TIMER: ["المؤقّت", "يحدد هل أكدت شمعة مكتملة قاعدة الدخول، أم ما زلنا ننتظر."],
        TIME_MACHINE: ["آلة الزمن", "تعيد خطتك الورقية على شموع سابقة تزوّدها بها وتقارنها بنقطة التعادل."],
        MARKET_WATCHER: ["الراصد", "يحوّل الخطة الورقية إلى مستويات تنبيه ويرتّب الأخبار التي تزوّده بها."],
        BUDGET_PLANNER: ["المخطّط", "يحسب حجم الصفقة الورقية والاحتياطي النقدي والرسوم."],
        RISK_GATEKEEPER: ["الحارس", "يفحص الأمر الورقي بندًا بندًا، ويجيزه أو يمنعه مع السبب."],
        PAPER_BROKER: ["المنفّذ", "يكتب تذكرة الصفقة الورقية وسجلها. لا يتصل بأي وسيط حقيقي."],
        HONEST_AUDITOR: ["المراجع الصادق", "يقارن نتائج الغرفة بمنافسين بسيطين، ويوقف ما ثبت ضرره، ويراجع وعود التسويق."]
    };
    const STATUS = {
        idle: "جاهز", queued: "في الانتظار", running: "يعمل الآن", done: "أنجز مهمة", failed: "تعثّر", paused: "متوقف"
    };
    const CLOUD = ["anthropic", "openai", "google", "kimi"];
    const MODEL_NAMES = { anthropic: "Claude", openai: "OpenAI", google: "Gemini", kimi: "Kimi", local: "النموذج المحلي", external: "مزوّد خارجي" };
    const $ = id => document.getElementById(id);
    const teamOf = id => TEAMS.find(team => team.agents.includes(id));
    const nameOf = id => AGENTS[id]?.[0] ?? id;

    let state = emptyState();
    let poll, session, selected = null, view = "globe", busy = false;

    function emptyState() {
        return { ready: false, agents: new Map(), providers: [], registry: [], counts: { running: 0, queued: 0, done: 0, failed: 0 }, model: null, paused: [] };
    }

    function derive(data, control) {
        const agents = new Map();
        const paused = new Set(control?.pausedAgents ?? []);
        const now = Date.now();
        const counts = { running: 0, queued: 0, done: 0, failed: 0 };
        for (const team of TEAMS) for (const id of team.agents) {
            const tasks = data.tasks.filter(task => task.agent === id && task.provider !== "simulation");
            const latest = tasks[0];
            let status = "idle";
            if (paused.has(id)) status = "paused";
            else if (tasks.some(task => task.status === "running")) status = "running";
            else if (tasks.some(task => task.status === "queued" || task.status === "pending")) status = "queued";
            else if (latest?.status === "failed") status = "failed";
            else if (latest?.status === "completed" && now - Date.parse(latest.updatedAt ?? latest.createdAt) < 15 * 60_000) status = "done";
            if (counts[status] !== undefined) counts[status]++;
            agents.set(id, { id, status, tasks, team: team.id });
        }
        counts.completedToday = data.tasks.filter(task => task.status === "completed" && task.provider !== "simulation" &&
            new Date(task.updatedAt ?? task.createdAt).toDateString() === new Date().toDateString()).length;
        const usable = data.providers.filter(provider => provider.name !== "simulation" && !["unconfigured", "disabled"].includes(provider.status));
        const model = usable.find(provider => CLOUD.includes(provider.name)) ?? usable.find(provider => provider.name === "local") ?? usable[0] ?? null;
        return { ready: true, agents, providers: data.providers, registry: data.registry, counts, model, paused: [...paused], automatic: control?.automatic };
    }

    function providerFor(agentId) {
        const agent = state.registry.find(entry => entry.id === agentId);
        const usable = state.providers.filter(provider => agent?.allowedProviders.includes(provider.name) &&
            provider.name !== "simulation" && !["unconfigured", "disabled"].includes(provider.status));
        const order = [...CLOUD, "local", "external"];
        usable.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
        return usable[0]?.name ?? null;
    }

    async function refresh() {
        const current = token;
        if (!current) return;
        if (document.hidden && state.ready) { clearTimeout(poll); poll = setTimeout(refresh, 15000); return; }
        try {
            const [data, control] = await Promise.all([request("agents"), request("agents/control").catch(() => null)]);
            if (current !== token) return;
            state = derive(data, control);
            publish();
        } catch (error) {
            if (current === token) $("la-status").textContent = "تعذّر تحديث حالة الوكلاء: " + error.message;
        }
        clearTimeout(poll);
        if (token) poll = setTimeout(refresh, state.counts.running || state.counts.queued ? 4000 : 15000);
    }

    function publish() {
        window.dispatchEvent(new CustomEvent("miracle:agents", { detail: state }));
        renderTeams();
        renderModel();
        renderSummary();
        if (selected) renderCard();
    }

    function renderSummary() {
        const { counts } = state;
        const total = TEAMS.reduce((n, team) => n + team.agents.length, 0);
        $("la-summary").textContent = `${total} وكيلًا في ${TEAMS.length} فرق · يعمل الآن ${counts.running} · في الانتظار ${counts.queued} · مهام منجزة اليوم ${counts.completedToday ?? 0}`;
    }

    function renderModel() {
        const chip = $("la-model");
        const model = state.model;
        if (!model) {
            chip.textContent = "لا يوجد نموذج ذكاء اصطناعي مربوط";
            chip.dataset.tone = "warn";
            chip.title = "أضف مفتاح Claude في Railway ليعمل الوكلاء.";
            return;
        }
        const label = MODEL_NAMES[model.name] ?? model.name;
        const states = { connected: "متصل", unverified: "اضغط للاختبار", failed: "فشل الاتصال · أعد الاختبار", reachable_unauthenticated: "يستجيب دون مصادقة" };
        chip.textContent = label + " · " + (states[model.status] ?? model.status);
        chip.dataset.tone = model.status === "connected" ? "good" : model.status === "failed" ? "warn" : "muted";
        chip.title = "اختبار الاتصال بالنموذج";
    }

    function renderTeams() {
        const box = $("la-teams");
        const rows = TEAMS.map(team => {
            const row = document.createElement("div");
            row.className = "la-team";
            row.dataset.team = team.id;
            const head = document.createElement("div");
            head.className = "la-team-head";
            const title = document.createElement("strong");
            title.textContent = team.name;
            const city = document.createElement("span");
            city.textContent = team.city;
            head.append(title, city);
            const list = document.createElement("div");
            list.className = "la-chips";
            for (const id of team.agents) {
                const info = state.agents.get(id) ?? { status: "idle" };
                const chip = document.createElement("button");
                chip.type = "button";
                chip.className = "la-agent";
                chip.dataset.agent = id;
                chip.dataset.status = info.status;
                chip.setAttribute("aria-pressed", String(selected === id));
                chip.setAttribute("aria-label", nameOf(id) + " · " + STATUS[info.status]);
                const dot = document.createElement("span");
                dot.className = "la-dot";
                dot.setAttribute("aria-hidden", "true");
                chip.append(dot, nameOf(id));
                chip.onclick = () => select(id, true);
                list.append(chip);
            }
            row.append(head, list);
            return row;
        });
        const focused = document.activeElement?.dataset?.agent;
        box.replaceChildren(...rows);
        if (focused) box.querySelector(`[data-agent="${focused}"]`)?.focus({ preventScroll: true });
    }

    function excerpt(text, max = 220) {
        const clean = String(text ?? "").replace(/\s+/g, " ").trim();
        return clean.length > max ? clean.slice(0, max) + "…" : clean;
    }

    function renderCard() {
        const card = $("la-card");
        const id = selected;
        if (!id) { card.hidden = true; return; }
        const info = state.agents.get(id) ?? { status: "idle", tasks: [] };
        const team = teamOf(id);
        card.hidden = false;
        card.dataset.status = info.status;
        $("la-card-name").textContent = nameOf(id);
        $("la-card-team").textContent = team ? team.name + " · " + team.city : "";
        $("la-card-role").textContent = AGENTS[id]?.[1] ?? "";
        const live = info.tasks.find(task => ["running", "queued", "pending"].includes(task.status));
        const latest = info.tasks[0];
        $("la-card-state").textContent = STATUS[info.status] +
            (live ? " · " + excerpt(live.input ?? "", 90) : latest ? " · آخر مهمة " + new Date(latest.updatedAt ?? latest.createdAt).toLocaleString("ar-SA", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }) : "");
        const done = info.tasks.find(task => task.status === "completed" || task.status === "failed");
        const result = $("la-card-result");
        const text = done ? (done.status === "failed" ? "تعثّرت المهمة: " + (messages[done.error] ?? explainText(done.error) ?? "") : done.result?.text ?? "") : "";
        result.hidden = !text;
        if (text && $("la-card-output").dataset.task !== done.id) {
            $("la-card-output").textContent = text;
            $("la-card-output").dataset.task = done.id;
            result.open = info.status === "done";
        }
        const provider = providerFor(id);
        const send = $("la-card-send");
        send.disabled = !provider || busy;
        $("la-card-hint").textContent = provider ? "سيعمل على " + (MODEL_NAMES[provider] ?? provider) + ". مسودات للمراجعة فقط؛ لا ينشر ولا يصرف ولا يراسل أحدًا." :
            "اربط نموذجًا (مفتاح Claude في Railway) ليعمل هذا الوكيل.";
    }

    function select(id, fromList = false) {
        selected = id && AGENTS[id] ? id : null;
        renderCard();
        for (const chip of document.querySelectorAll(".la-agent")) chip.setAttribute("aria-pressed", String(chip.dataset.agent === selected));
        window.dispatchEvent(new CustomEvent("miracle:agent-select", { detail: { id: selected } }));
        if (selected && fromList) {
            const stage = document.querySelector(".live-stage");
            const rect = stage.getBoundingClientRect();
            if (rect.bottom < 0 || rect.top > innerHeight) stage.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
            $("la-card-input").focus({ preventScroll: true });
        }
    }

    async function dispatch(agent, input) {
        const provider = providerFor(agent);
        if (!provider) throw new Error("لا يوجد نموذج ذكاء اصطناعي مربوط لهذا الوكيل. أضف مفتاح Claude في Railway.");
        const result = await request("agents/tasks", { body: { agent, provider, input: String(input).trim().slice(0, 3900) } });
        await refresh();
        return result;
    }

    const messages = {
        "Verified local model unavailable": "تعذّر التحقق من اتصال النموذج. اضغط على شارة النموذج لاختباره، أو أضف مفتاح Claude في Railway.",
        "Agent already has active work": "هذا الوكيل يعمل على مهمة الآن. انتظر حتى ينتهي.",
        "Provider is unavailable": "النموذج غير متاح الآن.",
        "Provider request limit reached": "بلغت الحد اليومي لطلبات النموذج، أو أن NEXUS_AI_REMOTE_DAILY_REQUEST_LIMIT ما زال 0 في Railway."
    };
    const say = text => { $("la-status").textContent = text; };
    function explainText(text) {
        const [, provider, reason] = /^(\w+) provider (.+)$/.exec(text ?? "") ?? [];
        if (!provider) return text === "Provider request failed" ? "فشل الاتصال بالنموذج لسبب غير معروف." : text;
        const name = MODEL_NAMES[provider] ?? provider, code = /HTTP (\d+)/.exec(reason)?.[1];
        if (/credit too low/.test(reason)) return name + ": رصيد الحساب خلص. اشحنه من صفحة Billing عند المزوّد.";
        const why = { 400: "الطلب مرفوض. تحقق من رصيد الحساب واسم النموذج", 401: "المفتاح غير صحيح", 403: "المفتاح لا يملك الصلاحية",
            404: "اسم النموذج أو الرابط غير صحيح", 429: "تجاوزت حد الاستخدام أو نفد الرصيد", 529: "الخدمة مزدحمة، حاول بعد قليل" }[code];
        return name + ": " + (why ?? (code ? "رد الخدمة HTTP " + code : reason === "timed out" ? "انتهت مهلة الانتظار" :
            reason === "request failed" ? "تعذّر الوصول إلى الخدمة" : "رد غير مكتمل")) + ".";
    }
    const explain = error => messages[error.message] ?? explainText(error.message);

    async function guarded(work) {
        if (busy) return;
        busy = true;
        for (const id of ["la-run-all", "la-hunt", "la-card-send"]) $(id).disabled = true;
        try { await work(); }
        catch (error) { say(explain(error)); }
        finally {
            busy = false;
            $("la-run-all").disabled = false;
            $("la-hunt").disabled = false;
            renderCard();
        }
    }

    $("la-run-all").onclick = () => guarded(async () => {
        say("جارٍ تشغيل الوكلاء…");
        const result = await request("agents/control", { body: { command: "start-all" } });
        say(result.queued ? `بدأ ${result.queued} وكيلًا العمل. تابعهم على الخريطة.` : "كل الوكلاء يعملون أو لديهم مهام بالفعل.");
        await refresh();
    });
    $("la-hunt").onclick = () => guarded(async () => {
        say("يبدأ باحث الفرص…");
        const result = await request("revenue/hunter", { body: { mode: "discover" } });
        say(result.task ? "باحث الفرص يعمل الآن. ستظهر الفرص في بطاقته عند الانتهاء." : (result.message ?? "تم."));
        await refresh();
        select("OPPORTUNITY_SCOUT");
    });
    $("la-model").onclick = () => guarded(async () => {
        const model = state.model;
        if (!model) { say("لا يوجد نموذج مربوط. أضف مفتاح Claude ومتغيراته في Railway ثم حدّث الصفحة."); return; }
        say("جارٍ اختبار الاتصال…");
        try {
            await request("agents/providers/" + encodeURIComponent(model.name) + "/test", { body: {} });
            say("الاتصال بالنموذج يعمل.");
        } finally { await refresh(); }
    });
    $("la-card-form").onsubmit = event => {
        event.preventDefault();
        const id = selected;
        const input = $("la-card-input").value;
        if (!id || !input.trim()) return;
        guarded(async () => {
            await dispatch(id, input);
            $("la-card-input").value = "";
            say(nameOf(id) + " استلم المهمة ويعمل عليها الآن.");
        });
    };
    $("la-card-close").onclick = () => select(null);
    $("la-card").addEventListener("pointerdown", event => event.stopPropagation());
    document.querySelector(".la-switch").addEventListener("pointerdown", event => event.stopPropagation());
    $("la-card").addEventListener("keydown", event => { if (event.key === "Escape") select(null); });

    for (const button of document.querySelectorAll("[data-view]")) button.onclick = () => setView(button.dataset.view);
    function setView(next) {
        view = next === "mena" ? "mena" : "globe";
        const stage = document.querySelector(".live-stage");
        stage.dataset.view = view;
        $("live-mena").hidden = view !== "mena";
        for (const button of document.querySelectorAll("[data-view]")) button.setAttribute("aria-pressed", String(button.dataset.view === view));
        window.dispatchEvent(new CustomEvent("miracle:view", { detail: { view } }));
        mena.toggle(view === "mena" && Boolean(token));
    }

    // Middle East map: dotted land, team hubs, orbiting agents and order pings, drawn on a 2D canvas.
    const mena = (() => {
        const canvas = $("live-mena");
        const ctx = canvas.getContext("2d");
        const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const BOX = { west: 8, east: 63, south: -9, north: 40 };
        const k = Math.cos(18 * Math.PI / 180);
        const COLORS = { idle: "#bfae98", queued: "#c79bb3", running: "#f7d38e", done: "#f7f3ee", failed: "#e0796b", paused: "#6f6151" };
        let frame = 0, on = false, layout = null, hover = null, shown = null;
        const live = () => shown ?? state;
        const pings = [];
        const positions = new Map();

        function fit() {
            const dpr = Math.min(2, devicePixelRatio || 1);
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (!w || !h) return null;
            if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const spanX = (BOX.east - BOX.west) * k, spanY = BOX.north - BOX.south;
            const scale = Math.min(w / spanX, h / spanY) * 0.98;
            return { w, h, scale, ox: (w - spanX * scale) / 2, oy: (h - spanY * scale) / 2 };
        }
        const xy = (lat, lon) => ({ x: layout.ox + (BOX.east - lon) * k * layout.scale, y: layout.oy + (BOX.north - lat) * layout.scale });
        // Right-to-left page, but maps keep east on the right: mirror the x axis back.
        const point = (lat, lon) => { const p = xy(lat, lon); return { x: layout.w - p.x, y: p.y }; };

        let landCache = null;
        function land() {
            const key = layout.w + "x" + layout.h;
            if (landCache?.key === key) return landCache.canvas;
            const off = document.createElement("canvas");
            off.width = canvas.width; off.height = canvas.height;
            const g = off.getContext("2d");
            g.setTransform(canvas.width / layout.w, 0, 0, canvas.height / layout.h, 0, 0);
            const fine = Array.isArray(window.MIRACLE_MENA_LAND);
            const data = fine ? window.MIRACLE_MENA_LAND : window.NEXUS_LAND ?? [];
            const r = Math.max(0.8, layout.scale * (fine ? 0.17 : 0.36));
            for (let i = 0; i < data.length; i += 2) {
                const lat = data[i], lon = data[i + 1];
                if (lat < BOX.south - 2 || lat > BOX.north + 2 || lon < BOX.west - 2 || lon > BOX.east + 2) continue;
                const p = point(lat, lon);
                const gulf = lat > 12 && lat < 32 && lon > 34 && lon < 60;
                g.fillStyle = gulf ? "#c9a777" : "#6e5d49";
                g.globalAlpha = gulf ? 0.9 : 0.75;
                g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
            }
            landCache = { key, canvas: off };
            return off;
        }

        function draw(now) {
            layout = fit();
            if (!layout) return;
            const t = now / 1000;
            ctx.clearRect(0, 0, layout.w, layout.h);
            ctx.drawImage(land(), 0, 0, layout.w, layout.h);
            const hub = TEAMS[0];
            const hq = point(hub.lat, hub.lon);
            positions.clear();
            // Links from each team to command
            for (const team of TEAMS.slice(1)) {
                const p = point(team.lat, team.lon);
                ctx.strokeStyle = "#d2aa7933"; ctx.lineWidth = 1; ctx.setLineDash([3, 5]);
                ctx.lineDashOffset = reduce ? 0 : -t * 12;
                ctx.beginPath(); ctx.moveTo(p.x, p.y);
                ctx.quadraticCurveTo((p.x + hq.x) / 2, Math.min(p.y, hq.y) - 30, hq.x, hq.y); ctx.stroke();
                ctx.setLineDash([]);
            }
            for (const team of TEAMS) {
                const c = point(team.lat, team.lon);
                const glow = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, 26);
                glow.addColorStop(0, "#e8c48a88"); glow.addColorStop(1, "#e8c48a00");
                ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(c.x, c.y, 26, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = "#f7e3bf"; ctx.beginPath(); ctx.arc(c.x, c.y, 3.2, 0, Math.PI * 2); ctx.fill();
                const n = team.agents.length;
                const radius = n === 1 ? 11 : 13 + n * 1.5;
                ctx.strokeStyle = "#d2aa7926"; ctx.beginPath(); ctx.ellipse(c.x, c.y, radius, radius * 0.62, 0, 0, Math.PI * 2); ctx.stroke();
                team.agents.forEach((id, index) => {
                    const info = live().agents.get(id) ?? { status: "idle" };
                    const speed = info.status === "running" ? 0.9 : 0.22;
                    const angle = index / n * Math.PI * 2 + (reduce ? 0 : t * speed);
                    const p = { x: c.x + Math.cos(angle) * radius, y: c.y + Math.sin(angle) * radius * 0.62 };
                    positions.set(id, p);
                    if (info.status === "running" && team.id !== "command") {
                        const travel = reduce ? 0.5 : (t * 0.6 + index * 0.17) % 1;
                        const q = { x: p.x + (hq.x - p.x) * travel, y: p.y + (hq.y - p.y) * travel - Math.sin(travel * Math.PI) * 24 };
                        ctx.fillStyle = "#f7d38e"; ctx.beginPath(); ctx.arc(q.x, q.y, 1.8, 0, Math.PI * 2); ctx.fill();
                    }
                    const size = info.status === "running" ? 4.6 + (reduce ? 0 : Math.sin(t * 6 + index) * 1.2) : 3.6;
                    if (info.status === "running" || selected === id) {
                        const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14);
                        halo.addColorStop(0, COLORS[info.status] + "aa"); halo.addColorStop(1, "#00000000");
                        ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.fill();
                    }
                    ctx.fillStyle = COLORS[info.status]; ctx.beginPath(); ctx.arc(p.x, p.y, size, 0, Math.PI * 2); ctx.fill();
                    if (selected === id) { ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, size + 4, 0, Math.PI * 2); ctx.stroke(); }
                });
                ctx.font = "600 12px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.direction = "rtl";
                const busyCount = team.agents.filter(id => live().agents.get(id)?.status === "running").length;
                const label = team.name + (busyCount ? " · " + busyCount + " يعمل" : "");
                const [dx, dy] = team.label ?? [0, 22];
                const lx = c.x + dx * 1.15, ly = c.y + dy * 1.1 + (dy >= 0 ? radius * 0.3 : -radius * 0.3);
                const wText = Math.max(ctx.measureText(label).width, ctx.measureText(team.city).width) + 16;
                ctx.fillStyle = "#14100cd0"; ctx.beginPath(); ctx.roundRect(lx - wText / 2, ly - 13, wText, 32, 7); ctx.fill();
                ctx.strokeStyle = "#d2aa7955"; ctx.lineWidth = 1; ctx.stroke();
                ctx.fillStyle = "#f7f3ee"; ctx.fillText(label, lx, ly + 1);
                ctx.font = "11px system-ui, sans-serif"; ctx.fillStyle = "#c0b19f"; ctx.fillText(team.city, lx, ly + 15);
            }
            for (let i = pings.length - 1; i >= 0; i--) {
                const age = (now - pings[i].born) / 1000;
                if (age > 4) { pings.splice(i, 1); continue; }
                const p = point(pings[i].lat, pings[i].lon);
                ctx.strokeStyle = `rgba(232,196,138,${1 - age / 4})`; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.arc(p.x, p.y, 4 + age * 10, 0, Math.PI * 2); ctx.stroke();
                ctx.fillStyle = "#e8c48a"; ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
            }
            if (hover && positions.has(hover)) {
                const p = positions.get(hover);
                ctx.font = "600 12px system-ui, sans-serif";
                const text = nameOf(hover) + " · " + STATUS[live().agents.get(hover)?.status ?? "idle"];
                const w = ctx.measureText(text).width + 16;
                ctx.fillStyle = "#32291de6"; ctx.beginPath(); ctx.roundRect(p.x - w / 2, p.y - 32, w, 22, 6); ctx.fill();
                ctx.fillStyle = "#ffffff"; ctx.fillText(text, p.x, p.y - 17);
            }
        }
        function loop(now) {
            draw(now);
            if (on && !reduce && !document.hidden) frame = requestAnimationFrame(loop);
        }
        function nearest(event) {
            const rect = canvas.getBoundingClientRect();
            const x = event.clientX - rect.left, y = event.clientY - rect.top;
            let best = null, distance = 14;
            for (const [id, p] of positions) {
                const d = Math.hypot(p.x - x, p.y - y);
                if (d < distance) { best = id; distance = d; }
            }
            return best;
        }
        canvas.addEventListener("pointermove", event => {
            hover = nearest(event);
            canvas.style.cursor = hover ? "pointer" : "default";
            if (reduce) draw(performance.now());
        });
        canvas.addEventListener("click", event => { const id = nearest(event); if (id) select(id); });
        window.addEventListener("miracle:order", event => { pings.push({ ...event.detail, born: performance.now() }); if (pings.length > 12) pings.shift(); });
        window.addEventListener("miracle:agents", event => { shown = event.detail; if (on && reduce) draw(performance.now()); });
        window.addEventListener("resize", () => { landCache = null; if (on) draw(performance.now()); });
        document.addEventListener("visibilitychange", () => { if (on && !document.hidden) { cancelAnimationFrame(frame); frame = requestAnimationFrame(loop); } });
        return {
            toggle(next) {
                on = next;
                cancelAnimationFrame(frame);
                if (on) { landCache = null; frame = requestAnimationFrame(loop); }
            }
        };
    })();

    function start() {
        if (session === token) return;
        session = token;
        state = emptyState();
        say("");
        refresh();
        setView(view);
    }
    function clear() {
        session = undefined;
        clearTimeout(poll);
        selected = null;
        state = emptyState();
        mena.toggle(false);
        $("la-card").hidden = true;
        $("la-teams").replaceChildren();
        for (const id of ["la-status", "la-summary"]) $(id).textContent = "";
        $("la-card-output").textContent = "";
        delete $("la-card-output").dataset.task;
        window.dispatchEvent(new CustomEvent("miracle:agents", { detail: state }));
    }

    return { explain: text => messages[text] ?? explainText(text), start, clear, select, dispatch, TEAMS, AGENTS, STATUS, nameOf, get state() { return state; }, get selected() { return selected; } };
})();
