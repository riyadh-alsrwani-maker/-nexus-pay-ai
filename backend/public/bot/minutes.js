"use strict";

// The opening picture: the Miracle mark built from sixty columns, one for each minute of the hour. The column of the
// visitor's current minute is lit. It is a clock, not a price: nothing in it shows a market or a result.
(() => {
    const canvas = document.getElementById("minutes"), label = document.getElementById("minute-now");
    if (!canvas) return;
    const COLUMNS = 60, GROUP = 20, SIZE = 96, HEAD = 15, PITCH = 1.4, BAR = 0.98, CELL = 2.1, FRAME_MS = 40;
    const STARTS = [0, 34, 68], RULER = [0, 15, 30, 45, 59];
    const calm = matchMedia("(prefers-reduced-motion: reduce)"), pen = canvas.getContext("2d");
    const style = getComputedStyle(document.documentElement), color = name => style.getPropertyValue(name).trim();
    const INK = { side: color("--mist"), middle: color("--molten"), lit: color("--white"), dim: color("--steel"), line: color("--graphite") };
    let visible = true, last = 0, scale = 1;

    const columnX = i => STARTS[Math.floor(i / GROUP)] + (i % GROUP) * PITCH;
    // The slanted tops are the ones of the logo.
    function topOf(i) {
        const x = columnX(i) + BAR / 2, group = Math.floor(i / GROUP);
        return group === 0 ? x : group === 1 ? 48 - Math.abs(x - 48) : SIZE - x;
    }
    const wave = (i, y, t) => 0.5 + 0.28 * Math.sin(i * 0.31 - t) + 0.22 * Math.sin(y * 0.13 + i * 0.12 + t * 0.7);

    function drawColumn(i, t) {
        const x = columnX(i), top = topOf(i);
        pen.fillStyle = Math.floor(i / GROUP) === 1 ? INK.middle : INK.side;
        for (let y = SIZE - CELL; y > top - CELL; y -= CELL) {
            const strength = wave(i, y, t), from = Math.max(y, top), height = y + CELL - from - 0.45;
            if (height <= 0) continue;
            pen.globalAlpha = 0.16 + 0.84 * strength * strength;
            pen.fillRect(x, from, BAR * (0.45 + 0.55 * strength), height);
        }
        pen.globalAlpha = 1;
    }
    function drawRuler(now) {
        pen.font = `400 ${13 / scale}px "Readex Pro", Tahoma, sans-serif`;
        pen.textAlign = "center";
        for (const i of RULER) {
            const x = columnX(i) + BAR / 2;
            pen.fillStyle = INK.line;
            pen.fillRect(x - 0.1, -HEAD + 6, 0.2, SIZE + HEAD - 6);
            if (Math.abs(i - now) < 5) continue; // the lit minute writes its own number here
            pen.fillStyle = INK.dim;
            pen.fillText(String(i), x, -HEAD + 4);
        }
    }
    function drawNow(now) {
        const x = columnX(now), middle = x + BAR / 2, top = topOf(now);
        pen.fillStyle = INK.lit;
        pen.fillRect(x - 0.35, top, BAR + 0.7, SIZE - top);
        pen.fillRect(middle - 0.15, -HEAD + 6.5, 0.3, top + HEAD - 6.5);
        pen.font = `700 ${19 / scale}px "Readex Pro", Tahoma, sans-serif`;
        pen.fillText(String(now), middle, -HEAD + 4.6);
    }
    function draw(t) {
        const { width, height } = canvas.getBoundingClientRect(), ratio = Math.min(2, devicePixelRatio || 1);
        if (!width || !height) return;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
        }
        scale = Math.min((width - 24) / SIZE, height / (SIZE + HEAD));
        pen.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * (width - SIZE * scale) / 2, ratio * (height - SIZE * scale));
        pen.clearRect(-SIZE, -SIZE, SIZE * 3, SIZE * 3);
        const now = new Date().getMinutes();
        drawRuler(now);
        for (let i = 0; i < COLUMNS; i++) if (i !== now) drawColumn(i, t);
        drawNow(now);
        if (label.textContent !== String(now)) label.textContent = String(now);
    }
    function frame(time) {
        if (!visible || calm.matches) return;
        if (time - last >= FRAME_MS) { last = time; draw(time / 900); }
        requestAnimationFrame(frame);
    }
    const still = () => draw(1.2);

    new ResizeObserver(still).observe(canvas);
    document.fonts?.ready.then(still);
    setInterval(() => { if (calm.matches) still(); }, 5000);
    calm.addEventListener("change", () => { if (calm.matches) still(); else requestAnimationFrame(frame); });
    new IntersectionObserver(entries => {
        const before = visible;
        visible = entries.at(-1).isIntersecting;
        if (visible && !before) requestAnimationFrame(frame);
    }).observe(canvas);
    requestAnimationFrame(frame);
})();
