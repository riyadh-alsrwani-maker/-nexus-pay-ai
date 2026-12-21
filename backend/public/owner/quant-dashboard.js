"use strict";

const quantDashboard = (() => {
    const byId = id => document.getElementById(id);
    const root = byId("quant-console");
    const widgets = byId("quant-widgets");
    let language = "ar";
    let ownerData;
    let marketData;
    let agentData;
    let controls;
    let selectedAgent;
    let updatedAt;
    const t = (ar, en) => language === "en" ? en : ar;
    const status = value => ({
        ready: t("جاهز", "Ready"), running: t("قيد التنفيذ", "Running"), connected: t("متصل", "Connected"),
        queued: t("في الانتظار", "Queued"), completed: t("مكتمل", "Completed"), failed: t("متعثر", "Failed"),
        paused: t("متوقف مؤقتًا", "Paused"), unverified: t("بانتظار الفحص", "Unverified"),
        unconfigured: t("غير مهيأ", "Unconfigured"), maintenance: t("صيانة", "Maintenance"),
        simulated: t("محاكاة", "Simulated"), reachable_unauthenticated: t("يستجيب دون مصادقة", "Reachable without authentication")
    })[value] ?? value ?? t("غير متاح", "Unavailable");
    const node = (tag, value) => {
        const item = document.createElement(tag);
        if (value !== undefined) item.textContent = value;
        return item;
    };
    const dates = value => value ? new Date(value).toLocaleString(language === "ar" ? "ar-SA" : "en-GB") : "—";

    function rows(id, entries, empty) {
        const container = byId(id);
        if (!entries.length) return container.replaceChildren(node("p", empty));
        const list = node("ul");
        list.className = "quant-list";
        for (const [label, value, tone] of entries) {
            const item = node("li");
            const amount = node("strong");
            amount.dataset.tone = tone ?? "";
            amount.append(node("bdi", value));
            item.append(node("span", label + " · "), amount);
            list.append(item);
        }
        container.replaceChildren(list);
    }

    const marketCoordinates = {
        ARE:[24,54], EGY:[27,30], JOR:[31,36], MAR:[32,-7], TUN:[34,10], DZA:[28,2], TUR:[39,35],
        IND:[22,79], CHN:[34,104], JPN:[36,138], SGP:[1,104], MYS:[4,102], IDN:[-4,116],
        GBR:[54,-2], DEU:[51,10], FRA:[47,2], USA:[39,-98], CAN:[55,-106], BRA:[-12,-52], ZAF:[-30,25]
    };

    function observatory() {
        const assets = ownerData?.finances.byAsset ?? [];
        const kpi = byId("owner-ledger-kpi");
        kpi.replaceChildren(...assets.slice(0, 3).map(asset => {
            const line = node("div");
            line.className = "owner-kpi-row";
            const figure = node("strong", asset.netProfit.amount);
            figure.dir = "ltr";
            line.append(figure, node("span", asset.asset + " · " + t("صافي النتيجة", "Net result")));
            return line;
        }));
        if (!assets.length) kpi.append(node("p", t("لا توجد نتائج مالية مرحلة.", "No posted financial results.")));
        const canvas = byId("market-globe");
        const context = canvas.getContext("2d");
        const { width, height } = canvas;
        context.clearRect(0, 0, width, height);
        const cx = width / 2;
        const cy = height / 2;
        const radius = height * 0.425;
        const radians = Math.PI / 180;
        function point(lat, lon, center = 22) {
            const phi = lat * radians;
            const theta = (lon - center) * radians;
            const tilt = 12 * radians;
            const depth = Math.sin(tilt) * Math.sin(phi) + Math.cos(tilt) * Math.cos(phi) * Math.cos(theta);
            return [cx + radius * Math.cos(phi) * Math.sin(theta),
                cy - radius * (Math.cos(tilt) * Math.sin(phi) - Math.sin(tilt) * Math.cos(phi) * Math.cos(theta)), depth];
        }
        const glow = context.createRadialGradient(cx, cy, 10, cx, cy, radius * 1.12);
        glow.addColorStop(0, "#4b4134");
        glow.addColorStop(.72, "#2e261d");
        glow.addColorStop(1, "#16130f");
        context.fillStyle = glow;
        context.beginPath();
        context.arc(cx, cy, radius, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = "#b09d8582";
        context.stroke();
        for (let lat = -85; lat <= 85; lat += 4) {
            const step = 4 / Math.max(.25, Math.cos(lat * radians));
            for (let lon = -180; lon < 180; lon += step) {
                const [x, y, depth] = point(lat, lon);
                if (depth <= 0) continue;
                context.globalAlpha = .16 + depth * .53;
                context.fillStyle = "#bfa98e";
                context.fillRect(x, y, 1.55, 1.55);
            }
        }
        context.globalAlpha = 1;
        const verified = [...new Set((marketData?.opportunities ?? []).map(item => item.marketEvidence)
            .filter(item => item && !item.stale && Object.hasOwn(marketCoordinates, item.countryCode)).map(item => item.countryCode))];
        // Place visible markets on the sphere and list all observed markets in the caption.
        for (const code of verified) {
            const [x, y, depth] = point(...marketCoordinates[code]);
            if (depth <= 0) continue;
            context.strokeStyle = "#e8c477";
            context.fillStyle = "#f9df9c";
            context.beginPath();
            context.arc(x, y, 5, 0, Math.PI * 2);
            context.stroke();
            context.fillRect(x - 1, y - 1, 2, 2);
        }
        const marketStatus = marketData?.publicMarket?.status;
        const emptyMarketMessage = {
            unconfigured: t("مصدر بيانات الأسواق غير مهيّأ", "Market data source is unconfigured"),
            misconfigured: t("إعداد مصدر بيانات الأسواق غير صالح", "Market data source configuration is invalid"),
            loading: t("جارٍ التحقق من بيانات الأسواق", "Verifying market observations"),
            unavailable: t("تعذّر تحديث بيانات الأسواق", "Market data update failed")
        };
        byId("market-globe-status").textContent = verified.length ?
            t("أسواق ببيانات عامة متحققة", "Markets with verified public observations") + " · " + verified.join(" · ") :
            emptyMarketMessage[marketStatus] ?? t("لا توجد بيانات أسواق موثّقة للعرض", "No verified market observations to display");
    }
    function finance() {
        observatory();
        const fields = ownerData?.finances.byAsset.flatMap(asset => [
            [`${asset.asset} ${t("صافي حركة الأصول", "Net posted asset movement")}`, asset.bookAssetBalance.amount],
            [`${asset.asset} ${t("الإيراد المثبت", "Posted revenue")}`, asset.verifiedRevenue.amount],
            [`${asset.asset} ${t("الفرق المسجّل", "Recorded net result")}`, asset.netProfit.amount,
                BigInt(asset.netProfit.amountAtoms) < 0n ? "loss" : "gain"]
        ]) ?? [];
        for (const wallet of ownerData?.wallets ?? []) {
            fields.push([`${wallet.asset} · ${wallet.network}`, wallet.balance.amount ?? t("لا يوجد رصد", "No observation")]);
        }
        rows("quant-finance", fields, t("لا توجد قيود أو أرصدة مرصودة.", "No posted records or observed balances."));
    }

    function markets() {
        observatory();
        const entries = (marketData?.opportunities ?? []).map(item => item.marketEvidence).filter(Boolean).slice(0, 8);
        rows("quant-markets", entries.map(item => [item.countryCode + (item.stale ? t(" · بيانات قديمة", " · stale") : ""),
            `${t("استخدام الإنترنت", "Internet use")} ${item.internetUsePercent}% (${item.internetUseYear})`]),
        t("لا تتوفر مؤشرات سوق موثقة للعرض.", "No verified market indicators available."));
        byId("quant-markets").append(node("p", t("أدلة السوق من البنك الدولي. أسعار الأسهم والعملات وحجم التداول تحتاج إلى مصدر بيانات.",
            "Market evidence uses World Bank indicators. Stock and currency prices and volume need a data feed.")));
        const list = byId("quant-markets").querySelector("ul");
        entries.forEach((item, index) => {
            if (!Number.isFinite(item.internetUsePercent) || !list) return;
            const meter = node("meter");
            meter.min = 0;
            meter.max = 100;
            meter.value = item.internetUsePercent;
            meter.setAttribute("aria-label", `${item.countryCode} ${t("استخدام الإنترنت", "Internet use")}`);
            list.children[index].append(meter);
        });
    }

    function performance() {
        const container = byId("quant-performance");
        const history = ownerData?.finances.history ?? [];
        const assets = [...new Set(history.map(row => row.asset))];
        if (!assets.length) return container.replaceChildren(node("p", t("لا توجد حركة تاريخية مرصودة.", "No historical movements recorded.")));
        const prior = container.querySelector("select")?.value;
        const selector = node("select");
        const label = node("label", t("الأصل", "Asset"));
        const metricLabel = node("label", t("المؤشر", "Measure"));
        const metric = node("select");
        metric.append(new Option(t("صافي حركة الأصول", "Net asset movement"), "assetMovement"),
            new Option(t("الإيراد المثبت", "Posted revenue"), "revenue"));
        const priorMetric = container.querySelectorAll("select")[1]?.value;
        if (["revenue", "assetMovement"].includes(priorMetric)) metric.value = priorMetric;
        for (const asset of assets) selector.append(new Option(asset, asset));
        if (assets.includes(prior)) selector.value = prior;
        const canvas = node("canvas");
        canvas.className = "quant-chart";
        canvas.width = 540;
        canvas.height = 150;
        canvas.setAttribute("aria-hidden", "true");
        const summary = node("p");
        const series = node("details");
        series.append(node("summary", t("بيانات الرسم", "Chart data")));
        const pointsList = node("ul");
        series.append(pointsList);
        function draw() {
            const entries = history.filter(row => row.asset === selector.value).slice(-30);
            const precision = Math.max(0, ...entries.map(row => row[metric.value].assetDecimals));
            const points = entries.map(row => {
                const { amountAtoms, assetDecimals } = row[metric.value];
                return [row.day, BigInt(amountAtoms) * 10n ** BigInt(precision - assetDecimals)];
            });
            const max = points.reduce((value, [, amount]) => {
                const magnitude = amount < 0n ? -amount : amount;
                return magnitude > value ? magnitude : value;
            }, 1n);
            const context = canvas.getContext("2d");
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.fillStyle = "#72685d";
            context.fillRect(0, 74, canvas.width, 1);
            const width = canvas.width / Math.max(points.length, 1);
            points.forEach(([, amount], index) => {
                const magnitude = amount < 0n ? -amount : amount;
                const height = Number(magnitude * 65n / max);
                context.fillStyle = amount < 0n ? "#efad9c" : "#c0a583";
                if (height > 0) context.fillRect(index * width + 3, amount < 0n ? 75 : 74 - height, Math.max(1, width - 6), height);
            });
            const format = amount => {
                const digits = (amount < 0n ? -amount : amount).toString().padStart(precision + 1, "0");
                return (amount < 0n ? "-" : "") + (precision ? `${digits.slice(0, -precision)}.${digits.slice(-precision)}` : digits);
            };
            pointsList.replaceChildren(...points.map(([day, amount]) => node("li", `${day} · ${format(amount)} ${selector.value}`)));
            summary.textContent = metric.value === "revenue" ? t("الإيراد اليومي بحسب تاريخ إنشاء القيد المرحّل.", "Daily posted revenue by entry creation date.") :
                t("صافي حركة الأصول بحسب تاريخ القيد. قد يشمل تحويلات داخلية.", "Net asset movement by entry date. Internal transfers may be included.");
        }
        selector.addEventListener("change", draw);
        metric.addEventListener("change", draw);
        label.append(selector);
        metricLabel.append(metric);
        container.replaceChildren(label, metricLabel, canvas, summary, series);
        draw();
    }

    function network() {
        if (!byId("quant-network")) return; // agents now live on the Live View globe
        const tasks = agentData?.tasks ?? [];
        const registry = agentData?.registry ?? [];
        const grid = node("div");
        grid.className = "quant-agents";
        if (!selectedAgent && registry.some(agent => agent.id === "CENTRAL_ORCHESTRATOR")) selectedAgent = "CENTRAL_ORCHESTRATOR";
        const detail = byId("quant-agent-detail");
        const renderSelection = () => {
            const agent = registry.find(item => item.id === selectedAgent);
            for (const button of grid.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.agent === selectedAgent));
            if (!agent) return detail.replaceChildren(node("p", t("اختر وكيلًا لعرض مهمته وآخر نشاط مسجّل.", "Select an agent to inspect its role and latest activity.")));
            const history = tasks.filter(task => task.agent === agent.id);
            const latest = history[0];
            const upstream = tasks.find(task => task.id === latest?.contextTaskId);
            detail.replaceChildren(node("strong", agent.id), node("p", agent.description), node("p",
                `${t("آخر مهمة", "Latest task")}: ${status(latest?.status)} · ${dates(latest?.updatedAt)} · ${t("مكتملة في السجل المعروض", "Completed in displayed history")}: ${history.filter(task => task.status === "completed").length}`));
            const edges = agentData?.collaboration?.edges ?? [];
            const neighbors = edges.filter(edge => edge.from === agent.id || edge.to === agent.id);
            if (neighbors.length) {
                detail.append(node("p", t("مسارات تعاون مقترحة", "Proposed handoffs")));
                for (const edge of neighbors) {
                    const other = edge.from === agent.id ? edge.to : edge.from;
                    const link = node("button", (edge.from === agent.id ? "→ " : "← ") + other + " · " + edge.kind);
                    link.type = "button";
                    link.onclick = () => {
                        selectedAgent = other;
                        renderSelection();
                        [...grid.children].find(item => item.dataset.agent === other)?.focus();
                    };
                    detail.append(link);
                }
            }
            if (upstream) detail.append(node("p", `${t("سياق موثّق من", "Recorded handoff from")} ${upstream.agent}`));
        };
        const coordinator = registry.find(agent => agent.id === "CENTRAL_ORCHESTRATOR");
        const orderedAgents = coordinator ? [coordinator, ...registry.filter(agent => agent !== coordinator)] : registry;
        for (const agent of orderedAgents) {
            const latest = tasks.find(task => task.agent === agent.id);
            const button = node("button", agent.id);
            button.type = "button";
            button.dataset.agent = agent.id;
            button.dataset.state = latest?.status ?? "";
            button.setAttribute("aria-label", `${agent.id} · ${status(latest?.status)}`);
            button.addEventListener("click", () => { selectedAgent = agent.id; renderSelection(); });
            grid.append(button);
        }
        const container = byId("quant-network");
        const active = document.activeElement?.dataset.agent;
        container.replaceChildren(grid);
        renderSelection();
        if (active) [...grid.children].find(button => button.dataset.agent === active)?.focus({ preventScroll: true });
    }

    function operations() {
        const model = agentData?.providers.find(provider => provider.name === "local");
        const mode = controls?.mode;
        const online = updatedAt ? t("تم تحديث البيانات", "Data received") : t("بانتظار التحديث", "Awaiting update");
        byId("quant-status-bar").replaceChildren(node("strong", online),
            node("span", `${t("النظام", "System")}: ${status(mode)}`),
            node("span", `${t("عامل المهام", "Worker")}: ${status(agentData?.worker.status)}`),
            node("span", `${t("النموذج", "Model")}: ${status(model?.status)}`),
            node("time", `${t("آخر تحديث", "Last update")}: ${dates(updatedAt)}`));
        const completed = (agentData?.tasks ?? []).filter(task => task.status === "completed" && task.provider !== "simulation");
        if (byId("quant-engines")) rows("quant-engines", [
            [t("النموذج المحلي", "Local AI"), status(model?.status)],
            ...(agentData?.engines ?? []).map(engine => [
                engine.label[document.documentElement.lang] ?? engine.label.en,
                engine.specialists.map(agent => agent.id + " · " + (agent.preferredVerifiedProvider ?? t("بانتظار التحقق", "Awaiting verification"))).join(" | ")
            ]),
            [t("المؤشرات الكمية", "Quant indicators"), t("حساب من بيانات تاريخية مدخلة", "On-demand historical calculator")],
            [t("ذكاء الأسواق", "Market intelligence"), marketData?.publicMarket?.status ?? t("لم تُحمّل البيانات", "Data not loaded")],
            [t("اكتشاف الفرص", "Opportunity discovery"), `${marketData?.opportunities?.length ?? "—"}`],
            [t("تحليل المخاطر", "Risk analysis"), t("سيناريو افتراضي", "Hypothetical scenarios")],
            [t("مهام فعلية مكتملة ضمن السجل المعروض", "Completed non-simulation tasks in displayed history"), completed.length]
        ], "");
        activityRail();
        network();
    }

    function activityRail() {
        const finances = ownerData?.finances;
        const movements = [...(finances?.incoming ?? []).map(record => ({
            at: record.createdAt, label: t("وارد مرحّل", "Posted inflow"), value: record.amount + " " + record.asset
        })), ...(finances?.outgoing ?? []).map(record => ({
            at: record.createdAt, label: t("صادر مرحّل", "Posted outflow"), value: record.amount + " " + record.asset
        }))];
        const jobs = (agentData?.tasks ?? []).map(task => ({ at: task.updatedAt ?? task.createdAt, label: task.agent,
            value: status(task.status) + (task.provider === "simulation" ? " · " + status("simulated") : "") }));
        const entries = [...movements, ...jobs].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
        rows("quant-activity", entries.slice(0, 9).map(event => [dates(event.at) + " · " + event.label, event.value]),
            t("لا توجد أحداث مسجّلة.", "No recorded events."));
    }
    function repaint() { finance(); markets(); performance(); operations(); }
    const headings = [...root.querySelectorAll("[data-en]")].map(item => ({ item, ar: item.textContent, en: item.dataset.en }));
    function controlsFor(widget) {
        const heading = widget.firstElementChild;
        const bar = node("header");
        bar.className = "quant-widget-heading";
        heading.replaceWith(bar);
        const actions = node("div");
        bar.append(heading, actions);
        const add = (ar, en, click) => {
            const button = node("button", ar);
            button.type = "button";
            button.addEventListener("click", click);
            actions.append(button);
            headings.push({ item: button, ar, en });
            return button;
        };
        const move = delta => {
            const adjacent = delta < 0 ? widget.previousElementSibling : widget.nextElementSibling;
            if (adjacent) {
                const focused = widget.contains(document.activeElement) ? document.activeElement : null;
                if (delta < 0) widgets.insertBefore(widget, adjacent);
                else widgets.insertBefore(adjacent, widget);
                focused?.focus({ preventScroll: true });
            }
        };
        add("تقديم", "Move earlier", () => move(-1));
        add("تأخير", "Move later", () => move(1));
        const expand = add("حجم أوسع", "Wider panel", () => expand.setAttribute("aria-pressed", String(widget.classList.toggle("quant-wide"))));
        expand.setAttribute("aria-pressed", String(widget.classList.contains("quant-wide")));
    }
    for (const widget of widgets.children) controlsFor(widget);
    byId("quant-language").addEventListener("click", event => {
        language = language === "ar" ? "en" : "ar";
        root.lang = language;
        root.dir = language === "ar" ? "rtl" : "ltr";
        event.currentTarget.textContent = language === "ar" ? "English" : "العربية";
        event.currentTarget.setAttribute("aria-label", language === "ar" ? "Switch dashboard to English" : "التبديل إلى العربية");
        for (const { item, ar, en } of headings) item.textContent = t(ar, en);
        repaint();
    });

    return {
        owner(data) { ownerData = data; finance(); performance(); activityRail(); },
        market(data) { marketData = data; markets(); operations(); },
        agents(data, state) { agentData = data; controls = state ?? controls; updatedAt = new Date(); operations(); },
        clear() { ownerData = marketData = agentData = controls = selectedAgent = updatedAt = undefined; repaint(); }
    };
})();
