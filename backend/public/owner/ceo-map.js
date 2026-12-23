"use strict";

// The CEO's map: a tilted disc with the chief executive in the centre and his skills around him. One flower is one real skill.
// A flower rises and a beam reaches it only while that skill's order is waiting or running on the server.
window.ceoMap = (() => {
    const $ = id => document.getElementById(id), stage = $("ceo-stage"), canvas = $("ceo-canvas"), ctx = canvas.getContext("2d"), labels = $("ceo-labels");
    const TONES = { research: "#f0c987", studio: "#e79a6b", community: "#e3b3a6", growth: "#f6ead6", commerce: "#f2ad45" };
    const calm = matchMedia("(prefers-reduced-motion: reduce)"), PETALS = 34, GOLDEN = Math.PI * (3 - Math.sqrt(5)), TAU = Math.PI * 2;
    const cam = { yaw: 0.35, tilt: 0.7, zoom: 1, grow: 0 };
    let flowers = [], groups = [], sprites = {}, size = { w: 0, h: 0, d: 1 }, live = false, seen = false, drag = null, still = 0, picked = null, onPick = () => {}, clock = 0, skip = false;

    function sprite(color) {
        const dot = document.createElement("canvas"); dot.width = dot.height = 32;
        const c = dot.getContext("2d"), g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
        g.addColorStop(0, "#fffaf0"); g.addColorStop(0.28, color); g.addColorStop(0.42, color + "88"); g.addColorStop(1, color + "00");
        c.fillStyle = g; c.fillRect(0, 0, 32, 32); return dot;
    }
    for (const [id, color] of Object.entries(TONES)) sprites[id] = sprite(color);

    // Inner, middle and outer rows of each sector: wider rows take more flowers.
    function rows(n) { const inner = Math.max(1, Math.round(n * 0.2)), middle = Math.round((n - inner) * 0.42); return [[0.4, inner], [0.64, middle], [0.88, n - inner - middle]]; }
    function library(data) {
        flowers = []; groups = data.groups.map((group, g) => ({ ...group, angle: g / data.groups.length * TAU }));
        const width = TAU / groups.length * 0.86;
        for (const group of groups) {
            const mine = data.skills.filter(skill => skill.group === group.id); let at = 0; group.count = mine.length;
            for (const [r, n] of rows(mine.length)) for (let i = 0; i < n; i++) {
                const a = group.angle + (n === 1 ? 0 : (i / (n - 1) - 0.5) * width * (r < 0.5 ? 0.55 : 0.84));
                flowers.push({ skill: mine[at++], group, x: Math.cos(a) * r, y: Math.sin(a) * r, rise: 0, state: null, order: flowers.length });
            }
        }
        labels.replaceChildren(...groups.map(group => {
            const b = document.createElement("button"); b.type = "button"; b.append(group.name + " "); const n = document.createElement("span"); n.textContent = group.count; b.append(n);
            b.style.setProperty("--tone", TONES[group.id]); b.onclick = () => face(group); group.label = b; return b;
        }));
        measure(); reveal();
    }
    function reveal() {
        if (!flowers.length || !seen) return;
        if (calm.matches) { cam.grow = 1; return draw(); }
        gsap.fromTo(cam, { grow: 0 }, { grow: 1, duration: 1.2, ease: "power3.out", overwrite: "auto", onUpdate: () => { if (!live) draw(); } });
        gsap.fromTo(labels.children, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.45, stagger: 0.07, delay: 0.55, ease: "power2.out" });
    }
    // Turns the disc the short way until the chosen group is nearest the viewer.
    function face(group) {
        still = clock + 12; const want = Math.PI / 2 - group.angle, turn = Math.atan2(Math.sin(want - cam.yaw), Math.cos(want - cam.yaw));
        if (calm.matches) { cam.yaw += turn; return draw(); }
        gsap.to(cam, { yaw: cam.yaw + turn, duration: 0.6, ease: "power3.inOut", onUpdate: () => { if (!live) draw(); } });
    }
    function project(x, y, z = 0) {
        const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw), X = x * c - y * s, Y = x * s + y * c;
        const depth = Y * Math.sin(cam.tilt) + z * Math.cos(cam.tilt), k = 3.2 / (3.2 - depth), unit = Math.min(size.w * 0.43, size.h * 0.56) * cam.zoom;
        return { x: size.w / 2 + X * unit * k, y: size.h * 0.5 + (Y * Math.cos(cam.tilt) - z * Math.sin(cam.tilt)) * unit * k, k: k * unit };
    }
    function ring(r, alpha, dash = []) {
        ctx.beginPath(); for (let i = 0; i <= 90; i++) { const p = project(Math.cos(i / 90 * TAU) * r, Math.sin(i / 90 * TAU) * r); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }
        ctx.setLineDash(dash); ctx.strokeStyle = `rgba(240,214,170,${alpha})`; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
    }
    function draw() {
        const { w, h, d } = size; if (!w) return;
        ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h);
        ring(1.05, 0.3); ring(1.09, 0.12); ring(0.24, 0.45); ring(0.52, 0.1, [2, 6]); ring(0.76, 0.1, [2, 6]);
        for (let g = 0; g < groups.length; g++) { // sector borders
            const a = groups[g].angle + Math.PI / groups.length, p = project(Math.cos(a) * 0.3, Math.sin(a) * 0.3), q = project(Math.cos(a) * 1.05, Math.sin(a) * 1.05);
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.strokeStyle = "rgba(240,214,170,.09)"; ctx.stroke();
        }
        for (const f of flowers) f.at = project(f.x, f.y);
        for (const f of [...flowers].sort((a, b) => a.at.y - b.at.y)) {
            const grow = Math.max(0, Math.min(1, cam.grow * 1.9 - f.order / flowers.length * 0.9)), active = f.state === "running" || f.state === "queued", mine = f === picked;
            if (!grow) continue;
            const alpha = (f.state === "failed" ? 0.3 : active || mine || f.state === "completed" ? 1 : 0.62) * grow;
            for (let i = 0; i < PETALS; i++) {
                const r = Math.sqrt((i + 0.5) / PETALS), a = i * GOLDEN + f.order, R = 0.085 * r * grow;
                const wave = f.state === "running" && !calm.matches ? Math.sin(clock * 3 - r * 5) * 0.02 : 0;
                const p = project(f.x + Math.cos(a) * R, f.y + Math.sin(a) * R, (0.05 + f.rise * 0.2) * (1 - r * r) + wave), s = p.k * (mine || active ? 0.03 : 0.022);
                ctx.globalAlpha = alpha; ctx.drawImage(sprites[f.group.id], p.x - s / 2, p.y - s / 2, s, s);
            }
            ctx.globalAlpha = 1;
            if (active || f.state === "completed") beam(f, active);
            if (mine) { ctx.beginPath(); ctx.arc(f.at.x, f.at.y, f.at.k * 0.115, 0, TAU); ctx.strokeStyle = "#fff4dd"; ctx.lineWidth = 1.5; ctx.stroke(); }
        }
        const boss = project(0, 0), orb = boss.k * 0.15, glow = ctx.createRadialGradient(boss.x, boss.y, 0, boss.x, boss.y, orb * 1.9);
        glow.addColorStop(0, "rgba(255,226,170,.5)"); glow.addColorStop(1, "rgba(255,226,170,0)"); ctx.fillStyle = glow; ctx.fillRect(boss.x - orb * 2, boss.y - orb * 2, orb * 4, orb * 4);
        $("ceo-core").style.transform = `translate(${boss.x}px,${boss.y}px) translate(-50%,-50%)`;
        for (const group of groups) {
            const p = project(Math.cos(group.angle) * 1.14, Math.sin(group.angle) * 1.14), half = group.label.offsetWidth / 2 + 4;
            group.label.style.translate = `${Math.max(half, Math.min(w - half, p.x))}px ${Math.max(24, Math.min(h - 24, p.y))}px`;
        }
    }
    function beam(f, active) {
        const a = project(0, 0, 0.05), b = project(f.x, f.y, 0.06 + f.rise * 0.2), m = project(f.x * 0.5, f.y * 0.5, 0.42);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(m.x, m.y, b.x, b.y); ctx.lineWidth = active ? 2 : 1; ctx.strokeStyle = active ? "rgba(255,232,186,.85)" : "rgba(255,232,186,.35)";
        ctx.setLineDash(f.state === "queued" ? [4, 6] : []); ctx.stroke(); ctx.setLineDash([]);
        if (f.state !== "running" || calm.matches) return;
        const t = clock * 0.7 % 1, u = 1 - t, x = u * u * a.x + 2 * u * t * m.x + t * t * b.x, y = u * u * a.y + 2 * u * t * m.y + t * t * b.y;
        ctx.drawImage(sprites.growth, x - 9, y - 9, 18, 18);
    }
    function frame(_time, delta) {
        clock += delta / 1000; for (const f of flowers) { const want = f.state === "running" ? 1 : f.state === "queued" ? 0.45 : f === picked ? 0.3 : 0; f.rise += (want - f.rise) * Math.min(1, delta / 260); }
        if (!drag && clock > still && !picked) cam.yaw += delta * 0.00004;
        // Idle turning needs half the frames; moving parts get them all.
        if (skip = !skip && !drag && cam.grow === 1 && !gsap.isTweening(cam) && !flowers.some(f => f.state === "running")) return;
        draw();
    }
    // It draws only while someone can see it.
    function run() {
        const want = seen && !document.hidden && !calm.matches;
        if (want !== live) { live = want; want ? gsap.ticker.add(frame) : gsap.ticker.remove(frame); }
        if (!live && seen) { for (const f of flowers) f.rise = f.state === "running" ? 1 : f.state === "queued" ? 0.45 : 0; draw(); }
    }
    function measure() {
        const box = stage.getBoundingClientRect(); if (!box.width) return;
        size = { w: box.width, h: box.height, d: Math.min(2, devicePixelRatio || 1) }; canvas.width = size.w * size.d; canvas.height = size.h * size.d; draw();
    }
    new ResizeObserver(measure).observe(stage);
    new IntersectionObserver(([entry]) => { const first = !seen && entry.isIntersecting && !cam.grow; seen = entry.isIntersecting; if (first) reveal(); run(); }).observe(stage);
    document.addEventListener("visibilitychange", run); calm.addEventListener("change", run);

    const near = event => { const box = canvas.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top; let best = null, far = 30; for (const f of flowers) { const p = f.at; if (!p) continue; const r = Math.hypot(p.x - x, p.y - y); if (r < far) { far = r; best = f; } } return best; };
    canvas.addEventListener("pointerdown", event => { drag = { x: event.clientX, y: event.clientY, yaw: cam.yaw, tilt: cam.tilt, moved: false }; canvas.setPointerCapture(event.pointerId); });
    canvas.addEventListener("pointermove", event => {
        if (!drag) { canvas.style.cursor = near(event) ? "pointer" : "grab"; return; }
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y; if (Math.hypot(dx, dy) > 6) drag.moved = true; if (!drag.moved) return;
        gsap.killTweensOf(cam, "yaw"); cam.yaw = drag.yaw - dx * 0.006; if (event.pointerType !== "touch") cam.tilt = Math.max(0.35, Math.min(1.2, drag.tilt - dy * 0.004)); if (!live) draw();
    });
    const end = event => { if (drag && !drag.moved && event.type === "pointerup") { const f = near(event); pick(f && f !== picked ? f : null); } drag = null; still = clock + 6; };
    canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);
    function pick(f) { picked = f; onPick(f?.skill ?? null); if (!live) draw(); }
    const zoom = by => { const to = Math.max(0.8, Math.min(1.8, cam.zoom + by)); if (calm.matches) { cam.zoom = to; draw(); } else gsap.to(cam, { zoom: to, duration: 0.35, ease: "power3.out", onUpdate: () => { if (!live) draw(); } }); };
    $("ceo-zoom-in").onclick = () => zoom(0.2); $("ceo-zoom-out").onclick = () => zoom(-0.2);

    return {
        library, set onPick(work) { onPick = work; }, unpick: () => pick(null),
        orders(list) { for (const f of flowers) f.state = list.find(order => order.skill === f.skill.id)?.status ?? null; run(); },
        clear() { flowers = []; groups = []; picked = null; cam.grow = 0; labels.replaceChildren(); draw(); }
    };
})();
