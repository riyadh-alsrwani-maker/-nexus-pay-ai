// Agent galaxy: every spiral arm is one trading agent's paper account, every star is one closed trade.
// Replaying the demo-account report, stars fly from their arm into the core as their trade closes.
import * as THREE from "./vendor/three.module.js";
import { OrbitControls } from "./vendor/OrbitControls.js";

const $ = id => document.getElementById(id);
const NAMES = {
    TRADING_CHIEF_STRATEGIST: "كبير الاستراتيجيين", REGIME_SWITCHING_STRATEGIST: "استراتيجي الحالات (HMM)",
    TECHNICAL_ANALYST: "المحلل الفني", MOMENTUM_ANALYST: "محلل الزخم",
    VOLATILITY_REGIME_ANALYST: "محلل التقلب", VOLUME_LIQUIDITY_ANALYST: "محلل السيولة"
};
const ARM_COLORS = ["#4cc9ff", "#ffd166", "#22e39b", "#ff8fab", "#b38cff", "#7ee0d6"];
const WIN = new THREE.Color("#22e39b"), LOSS = new THREE.Color("#ff4d6d");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat("ar", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
const plain = new Intl.NumberFormat("ar", { maximumFractionDigits: 0 });
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const stage = $("galaxy-stage"), canvas = $("galaxy-canvas"), labels = $("galaxy-labels");
let renderer = null;
try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
} catch {
    stage.classList.add("cc3d-nogl");
}
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 400);
camera.position.set(0, 26, 30);
const controls = renderer ? new OrbitControls(camera, canvas) : null;
if (controls) {
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 14;
    controls.maxDistance = 70;
    controls.autoRotate = !reduceMotion;
    controls.autoRotateSpeed = 0.25;
}

function glowTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.3, "rgba(255,255,255,.5)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}
const sprite = glowTexture();

// background dust
{
    const n = 2500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        const r = 60 + Math.random() * 120, t = Math.random() * Math.PI * 2, p = Math.acos(2 * Math.random() - 1);
        pos.set([r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t)], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x6f88b3, size: 0.25, transparent: true, opacity: 0.5 })));
}

const coreMat = new THREE.SpriteMaterial({ map: sprite, color: 0xffd166, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const core = new THREE.Sprite(coreMat);
core.scale.setScalar(6);
scene.add(core);
const coreRing = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.04, 8, 96), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.5 }));
coreRing.rotation.x = Math.PI / 2;
scene.add(coreRing);

// ---------- state ----------
let report = null, agents = [], selected = "TRADING_CHIEF_STRATEGIST";
let stars = null, starData = [], armLines = [], armLabels = [];
let t0 = 0, t1 = 1, playhead = 0, playing = false, speed = 1, lastFrame = performance.now();
const DURATION = 40; // seconds for a full replay at 1x

function armPoint(arm, u, jitter = 0) {
    // logarithmic spiral: u = 0 at the outer tip (oldest), 1 at the core (newest)
    const turns = 1.35;
    const radius = 4 + (1 - u) * 22;
    const angle = (arm / agents.length) * Math.PI * 2 + (1 - u) * turns * Math.PI * 2;
    return new THREE.Vector3(Math.cos(angle) * radius + jitter * (Math.random() - 0.5), (Math.random() - 0.5) * jitter * 0.6,
        Math.sin(angle) * radius + jitter * (Math.random() - 0.5));
}

function clearGalaxy() {
    for (const obj of [stars, ...armLines]) if (obj) { scene.remove(obj); obj.geometry.dispose(); obj.material.dispose(); }
    stars = null; armLines = []; starData = [];
    labels.replaceChildren(); armLabels = [];
}

function build(next) {
    clearGalaxy();
    report = next;
    agents = report.ranking.map(r => r.agent);
    if (!agents.includes(selected)) selected = agents[0];
    t0 = Date.parse(report.period.from); t1 = Date.parse(report.period.to);
    if (!(t1 > t0)) { t0 = 0; t1 = 1; }
    const positions = [], colors = [], sizes = [];
    agents.forEach((agent, arm) => {
        const pts = Array.from({ length: 80 }, (_, i) => armPoint(arm, i / 79));
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
            new THREE.LineBasicMaterial({ color: ARM_COLORS[arm % ARM_COLORS.length], transparent: true, opacity: 0.22 }));
        scene.add(line);
        armLines.push(line);
        const label = document.createElement("button");
        label.type = "button";
        label.className = "galaxy-label";
        label.style.setProperty("--c", ARM_COLORS[arm % ARM_COLORS.length]);
        label.textContent = NAMES[agent] ?? agent;
        label.addEventListener("click", () => select(agent));
        labels.append(label);
        armLabels.push({ label, anchor: armPoint(arm, 0.02) });
        for (const trade of report.tradeLog[agent] ?? []) {
            const time = Date.parse(trade.time);
            const u = Math.min(1, Math.max(0, (time - t0) / (t1 - t0)));
            const home = armPoint(arm, u * 0.92, 1.4);
            starData.push({ agent, arm, time, pnl: trade.pnl, home, win: trade.pnl > 0 });
            positions.push(home.x, home.y, home.z);
            const c = trade.pnl > 0 ? WIN : LOSS;
            colors.push(c.r, c.g, c.b);
            sizes.push(Math.min(2.2, 0.6 + Math.abs(trade.r ?? 1) * 0.35));
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    stars = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.9, map: sprite, vertexColors: true, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(stars);
    $("galaxy-empty").hidden = true;
    $("galaxy-source").textContent = report.__label ?? "";
    $("galaxy-agents").textContent = plain.format(agents.length);
    renderGrid();
    select(selected);
    playhead = reduceMotion ? 1 : 0;
    playing = !reduceMotion;
    syncPlayButton();
    update();
}

function select(agent) {
    selected = agent;
    armLabels.forEach(({ label }, i) => label.classList.toggle("is-selected", agents[i] === agent));
    $("galaxy-selected").textContent = NAMES[agent] ?? agent;
    update();
}

// ---------- HUD ----------
function statsAt(agent, until) {
    const trades = (report.tradeLog[agent] ?? []).filter(t => Date.parse(t.time) <= until);
    let equity = report.options.startingBalance, peak = equity, drop = 0, wins = 0;
    const curve = [[t0, equity]];
    for (const t of trades) {
        equity += t.pnl;
        peak = Math.max(peak, equity);
        drop = Math.min(drop, equity / peak - 1);
        if (t.pnl > 0) wins++;
        curve.push([Date.parse(t.time), equity]);
    }
    return { equity, trades: trades.length, wins, drop, curve };
}

function drawCurve(full, now) {
    const svg = $("galaxy-curve");
    const w = svg.clientWidth || 300, h = svg.clientHeight || 90;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const values = full.curve.map(p => p[1]);
    const lo = Math.min(...values, report.options.startingBalance), hi = Math.max(...values, report.options.startingBalance);
    const x = t => ((t - t0) / (t1 - t0)) * (w - 8) + 4;
    const y = v => h - 6 - ((v - lo) / (hi - lo || 1)) * (h - 12);
    const pts = full.curve.map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const shown = full.curve.filter(([t]) => t <= now).map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const ns = "http://www.w3.org/2000/svg";
    const el = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
    svg.replaceChildren(
        el("line", { x1: 4, x2: w - 4, y1: y(report.options.startingBalance), y2: y(report.options.startingBalance), class: "start" }),
        el("polyline", { points: pts, class: "ghost" }),
        el("polyline", { points: shown, class: "live" }),
        el("line", { x1: x(now), x2: x(now), y1: 4, y2: h - 4, class: "cursor" }));
}

function renderGrid() {
    const months = [];
    const start = new Date(t0), end = new Date(t1);
    for (let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)); d <= end; d.setUTCMonth(d.getUTCMonth() + 1)) {
        months.push(new Date(d));
    }
    const grid = $("galaxy-grid");
    grid.style.setProperty("--cols", months.length);
    const cells = [document.createElement("span")];
    for (const m of months) {
        const head = document.createElement("span");
        head.className = "galaxy-grid-head";
        head.textContent = m.toLocaleDateString("ar", { month: "short" });
        cells.push(head);
    }
    agents.forEach((agent, arm) => {
        const name = document.createElement("span");
        name.className = "galaxy-grid-name";
        name.style.setProperty("--c", ARM_COLORS[arm % ARM_COLORS.length]);
        name.textContent = NAMES[agent] ?? agent;
        cells.push(name);
        for (const m of months) {
            const cell = document.createElement("i");
            cell.dataset.agent = agent;
            cell.dataset.month = m.getUTCFullYear() + "-" + m.getUTCMonth();
            cells.push(cell);
        }
    });
    grid.replaceChildren(...cells);
}

function updateGrid(now) {
    const sums = new Map();
    for (const agent of agents) for (const t of report.tradeLog[agent] ?? []) {
        const time = Date.parse(t.time);
        if (time > now) continue;
        const d = new Date(time);
        const key = agent + "|" + d.getUTCFullYear() + "-" + d.getUTCMonth();
        sums.set(key, (sums.get(key) ?? 0) + t.pnl);
    }
    const scale = report.options.startingBalance * 0.03;
    for (const cell of $("galaxy-grid").querySelectorAll("i")) {
        const v = sums.get(cell.dataset.agent + "|" + cell.dataset.month);
        if (v === undefined) { cell.removeAttribute("style"); cell.title = ""; continue; }
        const a = Math.min(1, 0.25 + Math.abs(v) / scale);
        cell.style.background = v >= 0 ? `rgba(34,227,155,${a})` : `rgba(255,77,109,${a})`;
        cell.title = money.format(v);
    }
}

function update() {
    if (!report) return;
    const now = t0 + (t1 - t0) * playhead;
    const full = statsAt(selected, Infinity);
    const s = statsAt(selected, now);
    const start = report.options.startingBalance;
    $("galaxy-balance").textContent = money.format(s.equity);
    const profit = $("galaxy-profit");
    profit.textContent = (s.equity >= start ? "+" : "") + money.format(s.equity - start) + " (" + pct.format(s.equity / start - 1) + ")";
    profit.className = s.equity >= start ? "pos" : "neg";
    $("galaxy-trades").textContent = plain.format(s.trades);
    $("galaxy-wins").textContent = s.trades ? pct.format(s.wins / s.trades).replace("+", "") : "—";
    $("galaxy-drop").textContent = pct.format(s.drop);
    $("galaxy-date").textContent = new Date(now).toLocaleDateString("ar", { year: "numeric", month: "short", day: "numeric" });
    $("galaxy-scrub").value = String(Math.round(playhead * 1000));
    drawCurve(full, now);
    updateGrid(now);
    const rows = agents.map(agent => ({ agent, ...statsAt(agent, now) })).sort((a, b) => b.equity - a.equity);
    $("galaxy-top").replaceChildren(...rows.map((r, i) => {
        const li = document.createElement("li");
        li.style.setProperty("--c", ARM_COLORS[agents.indexOf(r.agent) % ARM_COLORS.length]);
        const name = document.createElement("span"); name.textContent = (i + 1) + ". " + (NAMES[r.agent] ?? r.agent);
        const value = document.createElement("b"); value.textContent = pct.format(r.equity / start - 1);
        value.className = r.equity >= start ? "pos" : "neg";
        li.append(name, value);
        if (r.agent === selected) li.className = "is-selected";
        return li;
    }));
}

function syncPlayButton() {
    $("galaxy-play").textContent = playing ? "إيقاف مؤقت" : "تشغيل";
}

$("galaxy-play").addEventListener("click", () => {
    if (!report) return;
    if (playhead >= 1) playhead = 0;
    playing = !playing;
    syncPlayButton();
});
$("galaxy-speed").addEventListener("change", e => { speed = Number(e.target.value); });
$("galaxy-scrub").addEventListener("input", e => { playhead = Number(e.target.value) / 1000; playing = false; syncPlayButton(); update(); });
$("galaxy-run").addEventListener("click", () => window.demoAccountUI?.run());
document.addEventListener("nexus:demo-report", e => build({ ...e.detail.report, __label: e.detail.label }));

// ---------- loop ----------
function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!renderer || !w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);
let visible = true;
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(stage);
const tmp = new THREE.Vector3();
let hudTimer = 0;

function frame() {
    requestAnimationFrame(frame);
    const nowMs = performance.now();
    const dt = Math.min((nowMs - lastFrame) / 1000, 0.05);
    lastFrame = nowMs;
    if (!renderer || !visible || document.hidden) return;
    if (playing && report) {
        playhead = Math.min(1, playhead + (dt * speed) / DURATION);
        if (playhead >= 1) { playing = false; syncPlayButton(); }
        hudTimer += dt;
        if (hudTimer > 0.15 || !playing) { hudTimer = 0; update(); }
    }
    if (stars) {
        const now = t0 + (t1 - t0) * playhead;
        const flight = (t1 - t0) * 0.02; // stars take 2% of the period to reach the core
        const pos = stars.geometry.attributes.position;
        starData.forEach((s, i) => {
            const k = s.time > now ? 0 : Math.min(1, (now - s.time) / flight);
            // curve inward: ease and lift slightly on the way to the core
            const e = k * k * (3 - 2 * k);
            tmp.copy(s.home).multiplyScalar(1 - e);
            tmp.y += Math.sin(e * Math.PI) * 2.5;
            if (k >= 1) tmp.set(0, 0, 0);
            pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
        });
        pos.needsUpdate = true;
        armLines.forEach((line, i) => { line.material.opacity = agents[i] === selected ? 0.55 : 0.16; });
    }
    core.material.rotation += dt * 0.2;
    coreRing.rotation.z += dt * 0.3;
    controls?.update();
    renderer.render(scene, camera);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const { label, anchor } of armLabels) {
        tmp.copy(anchor).project(camera);
        label.style.transform = `translate(-50%, -50%) translate(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px)`;
        label.style.visibility = tmp.z > 1 ? "hidden" : "visible";
    }
}
resize();
frame();

window.agentGalaxyUI = { clear() { clearGalaxy(); report = null; $("galaxy-empty").hidden = false; playing = false; syncPlayButton(); } };
