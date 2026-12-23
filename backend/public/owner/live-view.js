"use strict";

// Live View: a dotted globe centred on the Gulf and Africa with real orders from connected stores.
// Demo mode generates clearly labelled synthetic orders for presentation only.
window.liveViewUI = (() => {
    const $ = id => document.getElementById(id);
    const canvas = $("live-globe");
    const ctx = canvas.getContext("2d");
    const land = window.NEXUS_LAND ?? [];
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const numberLocale = "ar-SA-u-nu-latn";
    const DEMO_CITIES = [
        ["الرياض", "SA", 24.71, 46.68], ["جدة", "SA", 21.49, 39.19], ["الدمام", "SA", 26.43, 50.1], ["مكة", "SA", 21.39, 39.86],
        ["دبي", "AE", 25.2, 55.27], ["أبوظبي", "AE", 24.45, 54.38], ["الكويت", "KW", 29.38, 47.99], ["الدوحة", "QA", 25.29, 51.53],
        ["المنامة", "BH", 26.23, 50.59], ["مسقط", "OM", 23.59, 58.41], ["القاهرة", "EG", 30.04, 31.24], ["الإسكندرية", "EG", 31.2, 29.92],
        ["الدار البيضاء", "MA", 33.57, -7.59], ["لاغوس", "NG", 6.52, 3.38], ["نيروبي", "KE", -1.29, 36.82], ["جوهانسبرغ", "ZA", -26.2, 28.05],
        ["عمّان", "JO", 31.95, 35.93], ["الجزائر", "DZ", 36.75, 3.06]
    ];
    let timer, demoTimer, frame, running = false, demo = false;
    let state = { totals: [], stores: 0, activeShops: 0, recent: [], minute: [] };
    let demoOrders = [];
    let rotation = 32, t0 = performance.now();
    const pings = [];

    const money = (value, currency) => {
        try { return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "code", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value); }
        catch { return value.toFixed(2) + " " + currency; }
    };

    function size() {
        const rect = canvas.getBoundingClientRect();
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.max(200, Math.round(rect.width)), h = Math.max(200, Math.round(rect.height));
        if (canvas.width !== w * ratio || canvas.height !== h * ratio) { canvas.width = w * ratio; canvas.height = h * ratio; }
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        return { w, h };
    }

    function project(lat, lon, cx, cy, r, tilt) {
        const phi = lat * Math.PI / 180, lam = (lon - rotation) * Math.PI / 180, t = tilt * Math.PI / 180;
        const x = Math.cos(phi) * Math.sin(lam);
        const y0 = Math.sin(phi), z0 = Math.cos(phi) * Math.cos(lam);
        const y = y0 * Math.cos(t) - z0 * Math.sin(t);
        const z = y0 * Math.sin(t) + z0 * Math.cos(t);
        return { x: cx + r * x, y: cy - r * y, z };
    }

    const use3d = () => Boolean(window.liveGlobe3D?.ok);
    const label = order => (order.city ?? order.country ?? "") + " · " + money(order.amount, order.currency);

    function draw(now) {
        if (use3d()) { canvas.hidden = true; return; }
        const { w, h } = size();
        const r = Math.min(w, h) * 0.44, cx = w / 2, cy = h / 2, tilt = 18;
        if (!reduce) rotation = 32 + Math.sin((now - t0) / 14000) * 34; // drift over Africa, the Gulf and the Levant
        ctx.clearRect(0, 0, w, h);
        const glow = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 1.25);
        glow.addColorStop(0, "rgba(210,170,121,.28)"); glow.addColorStop(1, "rgba(210,170,121,0)");
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, r * 1.25, 0, Math.PI * 2); ctx.fill();
        const body = ctx.createRadialGradient(cx - r * .35, cy - r * .4, r * .1, cx, cy, r);
        body.addColorStop(0, "#51412d"); body.addColorStop(1, "#211a11");
        ctx.fillStyle = body; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(221,191,154,.35)"; ctx.lineWidth = 1; ctx.stroke();
        const dot = Math.max(1, r / 190);
        for (let i = 0; i < land.length; i += 2) {
            const p = project(land[i], land[i + 1], cx, cy, r, tilt);
            if (p.z <= 0) continue;
            ctx.fillStyle = `rgba(${220 + 25 * p.z | 0},${190 + 30 * p.z | 0},${150 + 20 * p.z | 0},${0.25 + 0.6 * p.z})`;
            ctx.fillRect(p.x - dot / 2, p.y - dot / 2, dot, dot);
        }
        // Order pings
        for (let i = pings.length - 1; i >= 0; i--) {
            const ping = pings[i];
            const age = (now - ping.born) / 1000;
            if (age > 6) { pings.splice(i, 1); continue; }
            const p = project(ping.lat, ping.lon, cx, cy, r, tilt);
            if (p.z <= 0) continue;
            for (const k of [0, 0.5]) {
                const a = (age + k) % 1.5 / 1.5;
                ctx.strokeStyle = `rgba(232,196,138,${(1 - a) * 0.9})`; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.arc(p.x, p.y, 3 + a * 18, 0, Math.PI * 2); ctx.stroke();
            }
            ctx.fillStyle = "#e8c48a"; ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
            if (ping === pings.at(-1)) placePin(p, ping);
        }
        if (!pings.length) $("live-pin").hidden = true;
        if (running && !reduce) frame = requestAnimationFrame(draw);
    }

    function placePin(p, ping) {
        const pin = $("live-pin");
        pin.hidden = false;
        pin.style.insetInlineStart = "auto";
        pin.style.left = Math.round(p.x + 12) + "px";
        pin.style.top = Math.round(p.y - 30) + "px";
        pin.textContent = label(ping);
    }

    function addPing(order) {
        if (!Number.isFinite(order.lat) || !Number.isFinite(order.lon)) return;
        window.dispatchEvent(new CustomEvent("miracle:order", { detail: order }));
        if (use3d()) { window.liveGlobe3D.ping(order); return; }
        pings.push({ ...order, born: performance.now() });
        if (pings.length > 8) pings.shift();
        if (reduce) draw(performance.now());
    }

    function render() {
        const data = demo ? demoState() : state;
        const primary = data.totals[0];
        const orders = data.totals.reduce((n, t) => n + t.orders, 0);
        countUp($("live-sales"), primary ? primary.sales : 0, primary ? primary.currency : "SAR");
        $("live-orders").textContent = orders.toLocaleString(numberLocale);
        $("live-avg").textContent = primary && primary.orders ? money(primary.sales / primary.orders, primary.currency) : "—";
        const others = data.totals.slice(1).map(t => money(t.sales, t.currency)).join(" · ");
        const last = data.recent[0];
        $("live-last").textContent = (last ? "+" + money(last.amount, last.currency) + " آخر طلب" : "") + (others ? "  |  " + others : "");
        $("live-stores").textContent = String(data.stores);
        const cells = Math.min(40, Math.max(12, data.stores));
        $("live-activity").replaceChildren(...Array.from({ length: cells }, (_, i) => {
            const cell = document.createElement("span");
            if (i < data.activeShops) cell.className = "on";
            return cell;
        }));
        drawMinute(data.minute);
        const feed = $("live-feed");
        feed.replaceChildren(...data.recent.slice(0, 8).map(order => {
            const li = document.createElement("li");
            const where = document.createElement("span");
            where.textContent = (order.city ?? "—") + (order.country ? " · " + order.country : "");
            const amount = document.createElement("strong");
            amount.dir = "ltr";
            amount.textContent = money(order.amount, order.currency);
            const at = document.createElement("time");
            at.dateTime = order.at;
            at.textContent = new Date(order.at).toLocaleTimeString("ar-SA-u-nu-latn", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Riyadh" });
            li.append(where, amount, at);
            return li;
        }));
        $("live-empty").hidden = data.recent.length > 0;
        const chip = $("live-state");
        chip.textContent = demo ? "بيانات تجريبية" : orders ? "مباشر" : state.webhookConfigured ? "مباشر · لا طلبات اليوم" : "لا يوجد متجر متصل";
        chip.dataset.tone = demo ? "warn" : orders ? "good" : "muted";
        $("live-demo-note").hidden = !demo;
        $("live-demo").setAttribute("aria-pressed", String(demo));
        $("live-demo").textContent = demo ? "إيقاف العرض التوضيحي" : "عرض توضيحي";
    }

    // Animated count-up for the headline figure
    let shown = 0, countFrame = 0;
    function countUp(node, target, currency) {
        cancelAnimationFrame(countFrame);
        if (reduce || Math.abs(target - shown) < 0.005) { shown = target; node.textContent = money(target, currency); return; }
        const from = shown, begin = performance.now();
        const step = now => {
            const k = Math.min(1, (now - begin) / 900), eased = 1 - Math.pow(1 - k, 3);
            shown = from + (target - from) * eased;
            node.textContent = money(shown, currency);
            if (k < 1) countFrame = requestAnimationFrame(step);
        };
        countFrame = requestAnimationFrame(step);
    }

    function drawMinute(points) {
        const svg = $("live-minute");
        const now = Date.now();
        let sum = 0;
        const series = [[0, 0]];
        for (const point of points) {
            sum += point.amount;
            series.push([Math.max(0, Math.min(300, 300 - (now - Date.parse(point.at)) / 200)), sum]);
        }
        series.push([300, sum]);
        const max = Math.max(1, sum);
        const xy = series.map(([x, v]) => x.toFixed(1) + "," + (86 - v / max * 78).toFixed(1));
        svg.innerHTML = "";
        const ns = "http://www.w3.org/2000/svg";
        const area = document.createElementNS(ns, "polygon");
        area.setAttribute("points", "0,90 " + xy.join(" ") + " 300,90");
        area.setAttribute("class", "area");
        const line = document.createElementNS(ns, "polyline");
        line.setAttribute("points", xy.join(" "));
        line.setAttribute("class", "line");
        svg.append(area, line);
    }

    // Demo data (synthetic, labelled on screen)
    function demoOrder() {
        const [city, country, lat, lon] = DEMO_CITIES[Math.floor(Math.random() * DEMO_CITIES.length)];
        const amount = Math.round((89 + Math.random() * 420) * 100) / 100;
        return { at: new Date().toISOString(), amount, currency: "SAR", city, country, lat, lon };
    }
    function demoState() {
        const sales = demoOrders.reduce((s, o) => s + o.amount, 0);
        return { totals: demoOrders.length ? [{ currency: "SAR", orders: demoOrders.length, sales }] : [], stores: 12, activeShops: 9,
            recent: [...demoOrders].reverse(), minute: demoOrders.filter(o => Date.now() - Date.parse(o.at) < 60_000) };
    }
    function demoTick() {
        const order = demoOrder();
        demoOrders.push(order);
        if (demoOrders.length > 400) demoOrders.shift();
        addPing(order);
        render();
        demoTimer = setTimeout(demoTick, 1500 + Math.random() * 3500);
    }

    async function poll() {
        if (demo || document.hidden) return;
        try {
            const data = await request("store-studio/live");
            const known = new Set(state.recent.map(o => o.at + o.amount));
            const fresh = data.recent.filter(o => !known.has(o.at + o.amount));
            state = data;
            for (const order of fresh.reverse().slice(-4)) addPing(order);
            render();
        } catch { /* keep the last view */ }
    }

    $("live-demo").onclick = () => {
        demo = !demo;
        clearTimeout(demoTimer);
        pings.length = 0;
        if (window.liveGlobe3D) { window.liveGlobe3D.stop(); if (running) window.liveGlobe3D.start(); }
        if (demo) { demoOrders = Array.from({ length: 40 }, demoOrder).map((o, i) => ({ ...o, at: new Date(Date.now() - (40 - i) * 45_000).toISOString() })); demoTick(); }
        else { demoOrders = []; poll(); }
        render();
    };

    function start() {
        if (running) return;
        running = true;
        render();
        poll();
        timer = setInterval(poll, 5000);
        window.liveGlobe3D?.start();
        frame = requestAnimationFrame(draw);
    }
    function clear() {
        running = false; demo = false;
        clearInterval(timer); clearTimeout(demoTimer); cancelAnimationFrame(frame);
        demoOrders = []; pings.length = 0; shown = 0;
        window.liveGlobe3D?.stop();
        state = { totals: [], stores: 0, activeShops: 0, recent: [], minute: [] };
        render();
    }
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) cancelAnimationFrame(frame);
        else if (running) frame = requestAnimationFrame(draw);
    });
    window.addEventListener("resize", () => { if (reduce && running) draw(performance.now()); });
    render();
    window.addEventListener("nexus:globe3d", () => { if (running) window.liveGlobe3D.start(); });
    return { start, clear, label };
})();
