"use strict";

// The dotted sphere behind the main switch, with one line to each market. Decoration only: it repeats, in the same
// colours, the states that trading-bot.js writes in words. It rests while it cannot be seen.
(() => {
    const board = document.getElementById("tb-board"), canvas = document.getElementById("tb-core"), power = document.getElementById("tb-power");
    const markets = ["tb-gold", "tb-bitcoin"].map(id => document.getElementById(id)), context = canvas.getContext("2d");
    const POINTS = 900, TURN_MS = 48_000, PULSE_MS = 2_600, SPREAD = 1.62, TILT = .35, GOLDEN = Math.PI * (3 - Math.sqrt(5));
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const points = Array.from({ length: POINTS }, (_, i) => {
        const y = 1 - 2 * (i + .5) / POINTS, ring = Math.sqrt(1 - y * y);
        return [Math.cos(i * GOLDEN) * ring, y, Math.sin(i * GOLDEN) * ring];
    });
    let layout = null, tones = null, seen = false, frame = 0;

    function readTones() {
        const style = getComputedStyle(board), colour = state => style.getPropertyValue({ on: "--tb-on", wait: "--tb-wait" }[state] ?? "--tb-idle").trim();
        tones = { sphere: colour(board.dataset.state), lines: markets.map(market => ({ colour: colour(market.dataset.state), live: market.dataset.state === "on" })) };
    }
    // Sideways to a market beside the sphere, or down around the status text to a market below it.
    function lineTo(box, cx, cy, radius) {
        const middle = box.left + box.width / 2, side = Math.sign(middle - cx) || 1;
        if (box.top < cy && box.bottom > cy) {
            const from = cx + side * radius * 1.04, to = side > 0 ? box.left : box.right, bend = (to - from) / 2;
            return [from, cy, from + bend, cy, to - bend, cy, to, cy];
        }
        const x = cx + side * radius * .9, y = cy + radius * .5;
        return [x, y, middle, y + radius * .15, middle, box.top - radius * .45, middle, box.top];
    }
    function measure() {
        const outer = board.getBoundingClientRect(), button = power.getBoundingClientRect(), ratio = Math.min(devicePixelRatio || 1, 2);
        if (!outer.width || !button.width) { layout = null; return; }
        canvas.width = Math.round(outer.width * ratio);
        canvas.height = Math.round(outer.height * ratio);
        const cx = button.left - outer.left + button.width / 2, cy = button.top - outer.top + button.height / 2, radius = button.width / 2 * SPREAD;
        const lines = markets.map(market => {
            const box = market.getBoundingClientRect();
            return lineTo({ left: box.left - outer.left, right: box.right - outer.left, top: box.top - outer.top, bottom: box.bottom - outer.top, width: box.width }, cx, cy, radius);
        });
        layout = { ratio, width: outer.width, height: outer.height, cx, cy, radius, lines };
    }
    const along = (line, t) => [0, 1].map(axis => (1 - t) ** 3 * line[axis] + 3 * (1 - t) ** 2 * t * line[axis + 2] + 3 * (1 - t) * t * t * line[axis + 4] + t ** 3 * line[axis + 6]);
    function dot(x, y, size, alpha) {
        context.globalAlpha = alpha;
        context.beginPath();
        context.arc(x, y, size, 0, 2 * Math.PI);
        context.fill();
    }
    function drawSphere(now) {
        const { cx, cy, radius } = layout, angle = now / TURN_MS * 2 * Math.PI, [sin, cos] = [Math.sin(angle), Math.cos(angle)], [tiltSin, tiltCos] = [Math.sin(TILT), Math.cos(TILT)];
        const glow = context.createRadialGradient(cx, cy, radius * .5, cx, cy, radius * 1.35);
        glow.addColorStop(0, tones.sphere);
        glow.addColorStop(1, "transparent");
        context.globalAlpha = .16;
        context.fillStyle = glow;
        context.fillRect(cx - radius * 1.35, cy - radius * 1.35, radius * 2.7, radius * 2.7);
        context.fillStyle = tones.sphere;
        for (const [x, y, z] of points) {
            const across = x * cos + z * sin, back = z * cos - x * sin, up = y * tiltCos - back * tiltSin, depth = (y * tiltSin + back * tiltCos + 1) / 2;
            dot(cx + across * radius, cy + up * radius, .6 + depth * .9, .18 + depth * .72);
        }
    }
    function drawLines(now) {
        layout.lines.forEach((line, index) => {
            const { colour, live } = tones.lines[index];
            context.strokeStyle = context.fillStyle = colour;
            context.lineWidth = 1.5;
            context.globalAlpha = live ? .8 : .55;
            context.beginPath();
            context.moveTo(line[0], line[1]);
            context.bezierCurveTo(...line.slice(2));
            context.stroke();
            dot(line[0], line[1], 2.5, 1);
            dot(line[6], line[7], 2.5, 1);
            if (live && !calm.matches) for (const start of [0, .5]) dot(...along(line, (now / PULSE_MS + start) % 1), 3, 1);
        });
    }
    function draw(now) {
        frame = 0;
        if (!layout || !tones) return;
        context.setTransform(layout.ratio, 0, 0, layout.ratio, 0, 0);
        context.clearRect(0, 0, layout.width, layout.height);
        drawSphere(calm.matches ? 0 : now);
        drawLines(now);
        if (seen && !calm.matches) wake();
    }
    function wake() { if (!frame && seen) frame = requestAnimationFrame(draw); }

    const resized = new ResizeObserver(() => { measure(); wake(); });
    for (const node of [board, power, ...markets]) resized.observe(node);
    new IntersectionObserver(entries => { seen = entries.at(-1).isIntersecting; wake(); }).observe(board);
    new MutationObserver(() => { readTones(); wake(); }).observe(board, { subtree: true, attributes: true, attributeFilter: ["data-state"] });
    calm.addEventListener("change", wake);
    readTones();
})();
