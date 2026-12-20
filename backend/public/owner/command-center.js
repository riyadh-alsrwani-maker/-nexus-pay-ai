// NEXUS 3D command center: agents network + 3D candle field, driven by /control/technicals and /control/market-data.
import * as THREE from "./vendor/three.module.js";
import { OrbitControls } from "./vendor/OrbitControls.js";

const api = (...args) => globalThis.request(...args);
const $ = id => document.getElementById(id);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const num = new Intl.NumberFormat("ar", { maximumFractionDigits: 2 });
const priceFormat = p => new Intl.NumberFormat("ar", { maximumFractionDigits: p >= 1000 ? 2 : p >= 1 ? 4 : 8 }).format(p);
const pct = new Intl.NumberFormat("ar", { style: "percent", maximumFractionDigits: 2 });

const COLORS = { bull: 0x22e39b, bear: 0xff4d6d, neutral: 0x8aa4c8, pending: 0x33415c, info: 0x4cc9ff, warn: 0xffb020 };
const HMM_NAMES = { TREND_UP: "اتجاه صاعد", TREND_DOWN: "اتجاه هابط", CHOP: "تذبذب", SQUEEZE: "انضغاط" };
const REGIMES = {
    trending_up: ["اتجاه صاعد", COLORS.bull], trending_down: ["اتجاه هابط", COLORS.bear],
    ranging: ["تذبذب عرضي", COLORS.info], compression: ["انضغاط (تمهيد لحركة)", 0xb38cff],
    high_volatility: ["تقلب عالٍ", COLORS.warn]
};
// Mirrors the trading desk in agents/registry.js; the core sphere is TRADING_CHIEF_STRATEGIST.
const AGENTS = [
    { id: "TECHNICAL_ANALYST", name: "المحلل الفني", role: "EMA · Supertrend", votes: ["ema_trend", "supertrend"] },
    { id: "MOMENTUM_ANALYST", name: "محلل الزخم", role: "MACD · RSI (Wilder)", votes: ["macd", "rsi"] },
    { id: "VOLATILITY_REGIME_ANALYST", name: "محلل التقلب وحالة السوق", role: "ADX · Bollinger", votes: ["adx_direction", "bollinger"] },
    { id: "VOLUME_LIQUIDITY_ANALYST", name: "محلل السيولة والحجم", role: "OBV · VWAP", votes: ["obv", "vwap"] },
    { id: "REGIME_SWITCHING_STRATEGIST", name: "استراتيجي الحالات (HMM)", role: "ثقة ≥ 80% · نصف كيلي", hmm: true },
    { id: "RISK_MANAGER", name: "مدير المخاطر", role: "له حق الرفض (فيتو)", risk: true },
    { id: "NEWS_SENTIMENT_ANALYST", name: "محلل الأخبار والمشاعر", role: "قيد البناء", pending: true },
    { id: "MACRO_ANALYST", name: "المحلل الاقتصادي الكلي", role: "قيد البناء", pending: true },
    { id: "QUANT_BACKTEST_VALIDATOR", name: "مدقق الاختبار التاريخي", role: "قيد البناء", pending: true },
    { id: "PORTFOLIO_MANAGER", name: "مدير المحفظة", role: "قيد البناء", pending: true }
];

const stage = $("cc3d-stage");
const canvas = $("cc3d-canvas");
const labelsLayer = $("cc3d-labels");
const tooltip = $("cc3d-tooltip");

let renderer;
try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
} catch {
    stage.classList.add("cc3d-nogl");
    $("cc3d-status").textContent = "المتصفح لا يدعم WebGL، لذلك تظهر اللوحات بدون المشهد ثلاثي الأبعاد.";
}

// ---------- scene ----------
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x050a18, 0.016);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
camera.position.set(0, 7, 19);
let controls;
if (renderer) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 0.5, -2);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 9;
    controls.maxDistance = 32;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.autoRotate = !reduceMotion;
    controls.autoRotateSpeed = 0.35;
}
scene.add(new THREE.AmbientLight(0x6688cc, 0.6));
const key = new THREE.PointLight(0x88ccff, 60, 40);
key.position.set(0, 6, 4);
scene.add(key);

function glowTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.25, "rgba(255,255,255,.45)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
}
const glowMap = glowTexture();
const glow = (color, scale, opacity = 0.8) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color, transparent: true, opacity,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.setScalar(scale);
    return s;
};

// starfield
{
    const n = 1400, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        const r = 40 + Math.random() * 60, t = Math.random() * Math.PI * 2, p = Math.acos(2 * Math.random() - 1);
        pos.set([r * Math.sin(p) * Math.cos(t), r * Math.cos(p) * 0.6 + 10, r * Math.sin(p) * Math.sin(t)], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x9fc3ff, size: 0.12, transparent: true, opacity: 0.7 })));
}
// floor grid
{
    const grid = new THREE.GridHelper(70, 70, 0x1d3a6b, 0x0f2142);
    grid.position.y = -3.6;
    grid.material.transparent = true;
    grid.material.opacity = 0.55;
    scene.add(grid);
}

// core: executive brain
const core = new THREE.Group();
const coreMat = new THREE.MeshStandardMaterial({ color: 0x0b1530, emissive: COLORS.info, emissiveIntensity: 1.2, roughness: 0.3, metalness: 0.4 });
const coreSphere = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 3), coreMat);
const coreWire = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7, 1),
    new THREE.MeshBasicMaterial({ color: COLORS.info, wireframe: true, transparent: true, opacity: 0.35 }));
const coreGlow = glow(COLORS.info, 7, 0.55);
core.add(coreSphere, coreWire, coreGlow);
scene.add(core);
// risk shield rings
const shield = new THREE.Group();
const ringMat = new THREE.MeshBasicMaterial({ color: COLORS.info, transparent: true, opacity: 0.6 });
for (const [rx, ry] of [[Math.PI / 2, 0], [Math.PI / 2.6, 0.9], [Math.PI / 1.7, -0.9]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.025, 8, 128), ringMat);
    ring.rotation.set(rx, ry, 0);
    shield.add(ring);
}
scene.add(shield);

// agents
const ORBIT = 7.2;
const agentNodes = AGENTS.map((agent, i) => {
    const angle = (i / AGENTS.length) * Math.PI * 2 - Math.PI / 2;
    const group = new THREE.Group();
    group.position.set(Math.cos(angle) * ORBIT, 0.6 + Math.sin(i * 1.7) * 0.6, Math.sin(angle) * ORBIT * 0.75);
    const mat = new THREE.MeshStandardMaterial({ color: 0x0d1a33, emissive: agent.pending ? COLORS.pending : COLORS.neutral,
        emissiveIntensity: 1, roughness: 0.25, metalness: 0.6 });
    const body = new THREE.Mesh(agent.risk ? new THREE.DodecahedronGeometry(0.55) : new THREE.OctahedronGeometry(0.5), mat);
    body.userData.agent = agent;
    const halo = glow(agent.pending ? COLORS.pending : COLORS.neutral, 2.6, agent.pending ? 0.25 : 0.6);
    group.add(body, halo);
    scene.add(group);
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), group.position.clone().negate()]);
    const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: COLORS.neutral, transparent: true, opacity: agent.pending ? 0.12 : 0.35 }));
    group.add(line);
    const label = document.createElement("div");
    label.className = "cc3d-label" + (agent.pending ? " is-pending" : "");
    label.innerHTML = "<b></b><small></small>";
    label.querySelector("b").textContent = agent.name;
    label.querySelector("small").textContent = agent.role;
    labelsLayer.append(label);
    return { agent, group, body, mat, halo, line, label, state: 0, reasons: [] };
});

// pulses travelling from agents to the core
const pulses = [];
function spawnPulse(node, color) {
    if (reduceMotion || node.agent.pending) return;
    const sprite = glow(color, 0.7, 0.95);
    scene.add(sprite);
    pulses.push({ sprite, from: node.group.position.clone(), t: 0, speed: 0.6 + Math.random() * 0.4 });
}

// ---------- candle field ----------
let candleObjects = [];
function clearCandles() {
    for (const obj of candleObjects) {
        scene.remove(obj);
        obj.geometry?.dispose();
        obj.material?.dispose();
    }
    candleObjects = [];
}
function emaSeries(values, period) {
    const a = 2 / (period + 1);
    let prev = values.slice(0, period).reduce((s, v) => s + v / period, 0);
    return values.map((v, i) => (i < period - 1 ? null : i === period - 1 ? prev : (prev = a * v + (1 - a) * prev)));
}
function drawCandles(candles) {
    clearCandles();
    const view = candles.slice(-120);
    const closes = candles.map(c => c.close);
    const e20 = emaSeries(closes, 20).slice(-view.length);
    const e50 = emaSeries(closes, 50).slice(-view.length);
    const lo = Math.min(...view.map(c => c.low)), hi = Math.max(...view.map(c => c.high));
    const floor = -3.5, height = 9, width = 34, z = -7.5;
    const y = p => floor + ((p - lo) / (hi - lo || 1)) * height;
    const step = width / (view.length - 1);
    const x = i => -width / 2 + i * step;

    const box = new THREE.BoxGeometry(1, 1, 1);
    const bodies = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ emissiveIntensity: 0.9, roughness: 0.4, vertexColors: false }), view.length);
    const wicks = new THREE.InstancedMesh(box.clone(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8 }), view.length);
    const m = new THREE.Matrix4(), color = new THREE.Color();
    view.forEach((c, i) => {
        const open = c.open ?? (i > 0 ? view[i - 1].close : c.close);
        const top = Math.max(open, c.close), bottom = Math.min(open, c.close);
        const h = Math.max(y(top) - y(bottom), 0.03);
        m.compose(new THREE.Vector3(x(i), y(bottom) + h / 2, z), new THREE.Quaternion(), new THREE.Vector3(step * 0.62, h, step * 0.62));
        bodies.setMatrixAt(i, m);
        color.setHex(c.close >= open ? COLORS.bull : COLORS.bear);
        bodies.setColorAt(i, color);
        const wh = Math.max(y(c.high) - y(c.low), 0.03);
        m.compose(new THREE.Vector3(x(i), y(c.low) + wh / 2, z), new THREE.Quaternion(), new THREE.Vector3(step * 0.1, wh, step * 0.1));
        wicks.setMatrixAt(i, m);
        wicks.setColorAt(i, color);
    });
    bodies.material.emissive = new THREE.Color(0x111111);
    const line = (series, hex) => {
        const pts = series.map((v, i) => (v === null ? null : new THREE.Vector3(x(i), y(v), z + 0.4))).filter(Boolean);
        return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: 0.95 }));
    };
    candleObjects = [bodies, wicks, line(e20, 0xffd166), line(e50, 0x4cc9ff)];
    // last price beam
    const lastY = y(view.at(-1).close);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(width + 2, 0.02, 0.02), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }));
    beam.position.set(0, lastY, z + 0.3);
    candleObjects.push(beam);
    for (const obj of candleObjects) scene.add(obj);
}

// ---------- state from analysis ----------
function applyAnalysis(result, meta) {
    const { confluence, regime, indicators } = result;
    const votes = new Map(confluence.votes.map(v => [v.name, v]));
    const veto = regime === "high_volatility" || indicators.atrPercent > 0.05;
    for (const node of agentNodes) {
        let color = COLORS.pending;
        if (node.agent.risk) {
            node.state = veto ? -1 : 1;
            node.reasons = [veto ? "رفض: تقلب مرتفع (ATR " + pct.format(indicators.atrPercent) + ")" : "موافقة: التقلب ضمن الحدود (ATR " + pct.format(indicators.atrPercent) + ")"];
            color = veto ? COLORS.bear : COLORS.info;
        } else if (node.agent.hmm) {
            const h = result.hmm;
            const sure = h && h.confidence >= 0.8;
            node.state = !sure ? 0 : h.regime === "TREND_UP" ? 1 : h.regime === "TREND_DOWN" ? -1 : 0;
            node.reasons = h ? [HMM_NAMES[h.regime] + " بثقة " + pct.format(h.confidence),
                sure ? (h.regime === "CHOP" ? "سوق متذبذب: يقف جانباً" : h.regime === "SQUEEZE" ? "انضغاط: ينتظر كسر القناة" : "الثقة كافية للتداول")
                    : "الثقة أقل من 80%: لا تداول"] : ["يحتاج 200 شمعة على الأقل"];
            color = node.state > 0 ? COLORS.bull : node.state < 0 ? COLORS.bear : h?.regime === "SQUEEZE" && sure ? 0xb38cff : COLORS.neutral;
        } else if (!node.agent.pending) {
            const own = node.agent.votes.map(name => votes.get(name)).filter(Boolean);
            node.state = Math.sign(own.reduce((s, v) => s + v.value, 0));
            node.reasons = own.length ? own.map(v => (v.value > 0 ? "▲ " : v.value < 0 ? "▼ " : "• ") + v.reason) : ["لا تتوفر بيانات حجم"];
            color = node.state > 0 ? COLORS.bull : node.state < 0 ? COLORS.bear : COLORS.neutral;
        } else {
            node.reasons = ["هذا الوكيل في خطة البناء القادمة"];
        }
        node.mat.emissive.setHex(color);
        node.halo.material.color.setHex(color);
        node.line.material.color.setHex(color);
        node.label.dataset.state = node.agent.pending ? "pending" : node.state > 0 ? "bull" : node.state < 0 ? "bear" : "neutral";
        setTimeout(() => spawnPulse(node, color), Math.random() * 900);
    }
    const [regimeName, regimeColor] = REGIMES[regime] ?? ["غير محدد", COLORS.neutral];
    ringMat.color.setHex(veto ? COLORS.bear : regimeColor);
    const decisionColor = veto ? COLORS.warn : confluence.bias === "bullish" ? COLORS.bull : confluence.bias === "bearish" ? COLORS.bear : COLORS.info;
    coreMat.emissive.setHex(decisionColor);
    coreWire.material.color.setHex(decisionColor);
    coreGlow.material.color.setHex(decisionColor);
    if (meta.candles) drawCandles(meta.candles);
    renderHud(result, meta, { veto, regimeName });
}

function renderHud(result, meta, { veto, regimeName }) {
    const { confluence, indicators } = result;
    $("cc3d-symbol").textContent = meta.symbol;
    $("cc3d-price").textContent = priceFormat(result.price);
    $("cc3d-regime").textContent = regimeName;
    $("cc3d-regime").dataset.regime = result.regime;
    $("cc3d-score").textContent = (confluence.score > 0 ? "+" : "") + num.format(confluence.score);
    $("cc3d-gauge-marker").style.insetInlineStart = (50 - confluence.score / 2) + "%";
    const decision = $("cc3d-decision");
    decision.dataset.bias = veto ? "veto" : confluence.bias;
    decision.textContent = veto ? "مدير المخاطر يرفض: التقلب أعلى من الحد" :
        confluence.bias === "bullish" ? "قراءة إيجابية من أغلب الوكلاء" :
        confluence.bias === "bearish" ? "قراءة سلبية من أغلب الوكلاء" : "لا توافق كافٍ — انتظار";
    $("cc3d-agreement").textContent = "نسبة اتفاق الوكلاء: " + pct.format(confluence.agreement);
    const facts = [
        ["RSI 14", num.format(indicators.rsi14)],
        ["MACD hist", priceFormat(indicators.macd.histogram ?? 0)],
        ["ADX", num.format(indicators.adx14.adx ?? 0)],
        ["ATR %", pct.format(indicators.atrPercent)],
        ["Bollinger %B", num.format(indicators.bollinger.percentB ?? 0)],
        ["Stoch K", num.format(indicators.stochastic.k ?? 0)]
    ];
    $("cc3d-facts").replaceChildren(...facts.map(([k, v]) => {
        const row = document.createElement("div");
        const dt = document.createElement("dt"); dt.textContent = k;
        const dd = document.createElement("dd"); dd.textContent = v;
        row.append(dt, dd);
        return row;
    }));
    $("cc3d-source").textContent = meta.sourceLabel;
    const h = result.hmm;
    $("cc3d-hmm").textContent = h ? "نموذج HMM: " + HMM_NAMES[h.regime] + " بثقة " + pct.format(h.confidence) +
        (h.confidence >= 0.8 ? "" : " (أقل من حد 80%)") : "";
}

// ---------- data ----------
// Gold-like synthetic path (~$2,650) that switches between trend, chop and squeeze regimes.
function demoCandles(kind, length = 300) {
    let seed = { regimes: 5, up: 7, down: 11, range: 23 }[kind] ?? 3;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
    const regimes = { up: [0.0012, 0.004], down: [-0.0012, 0.004], chop: [0, 0.008], squeeze: [0, 0.0015] };
    const order = Object.keys(regimes);
    let price = 2650, left = 0, current = kind === "down" ? "down" : kind === "range" ? "chop" : "up";
    return Array.from({ length }, (_, i) => {
        if (kind === "regimes" && left-- <= 0) { current = order[Math.floor(rand() * order.length)]; left = 40 + Math.floor(rand() * 60); }
        const [mu, sd] = regimes[current];
        const open = price;
        price = price * Math.exp(mu + sd * gauss());
        const wick = sd * (0.5 + rand());
        return { time: new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString(), open,
            high: Math.max(open, price) * (1 + wick / 2), low: Math.min(open, price) * (1 - wick / 2),
            close: price, volume: Math.round(500 + rand() * 1500) };
    });
}

let busy = false;
async function analyze() {
    if (busy) return;
    busy = true;
    const status = $("cc3d-status");
    const source = $("cc3d-source-select").value;
    const interval = $("cc3d-interval").value;
    status.textContent = "الوكلاء يحللون…";
    try {
        if (source.startsWith("demo:")) {
            const kind = source.slice(5);
            const candles = demoCandles(kind, 300);
            const result = await api("agents/control/technicals", { body: { candles } });
            applyAnalysis(result, { candles, symbol: "ذهب تجريبي", sourceLabel: "بيانات ذهب تجريبية مولّدة — ليست سوقاً حقيقياً" });
        } else {
            const data = await api("agents/control/market-data?symbol=" + encodeURIComponent(source) + "&interval=" + encodeURIComponent(interval));
            applyAnalysis(data.analysis, { candles: data.candles, symbol: data.symbol + " · " + data.interval,
                sourceLabel: "Binance (بيانات عامة للقراءة فقط) — آخر تحديث " + new Date(data.retrievedAt).toLocaleTimeString("ar") });
        }
        status.textContent = "";
    } catch (error) {
        status.textContent = error.message;
    } finally {
        busy = false;
    }
}

let timer;
$("cc3d-form").addEventListener("submit", event => { event.preventDefault(); analyze(); });
$("cc3d-auto").addEventListener("change", event => {
    clearInterval(timer);
    if (event.target.checked) timer = setInterval(() => { if (!document.hidden) analyze(); }, 60_000);
});
$("cc3d-source-select").addEventListener("change", event => { $("cc3d-interval").disabled = event.target.value.startsWith("demo:"); });

// ---------- interaction ----------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hovered = null;
canvas.addEventListener("pointermove", event => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - r.left) / r.width) * 2 - 1, -((event.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(agentNodes.map(n => n.body))[0];
    hovered = hit ? agentNodes.find(n => n.body === hit.object) : null;
    if (!hovered) { tooltip.hidden = true; canvas.style.cursor = ""; return; }
    canvas.style.cursor = "pointer";
    tooltip.hidden = false;
    tooltip.style.left = (event.clientX - r.left + 14) + "px";
    tooltip.style.top = (event.clientY - r.top + 14) + "px";
    const title = document.createElement("strong"); title.textContent = hovered.agent.name;
    const list = document.createElement("ul");
    for (const reason of hovered.reasons.length ? hovered.reasons : ["اضغط «حلّل الآن» لتشغيل الوكلاء"]) {
        const li = document.createElement("li"); li.textContent = reason; list.append(li);
    }
    tooltip.replaceChildren(title, list);
});
canvas.addEventListener("pointerleave", () => { tooltip.hidden = true; hovered = null; });

// ---------- loop ----------
function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!renderer || !w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 700 ? 56 : 50;
    camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

let visible = true;
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(stage);
let last = performance.now(), elapsed = 0;
const tmp = new THREE.Vector3();
let idlePulse = 0;

function frame() {
    requestAnimationFrame(frame);
    if (!renderer || !visible || document.hidden) return;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const t = (elapsed += dt);
    if (!reduceMotion) {
        coreWire.rotation.y += dt * 0.25;
        coreWire.rotation.x += dt * 0.1;
        shield.rotation.y -= dt * 0.15;
        coreSphere.scale.setScalar(1 + Math.sin(t * 2) * 0.03);
        for (const [i, n] of agentNodes.entries()) {
            n.body.rotation.y += dt * 0.8;
            n.body.position.y = Math.sin(t * 1.3 + i) * 0.15;
            n.halo.material.opacity = (n.agent.pending ? 0.2 : 0.5) + Math.sin(t * 2 + i) * 0.1;
        }
        idlePulse += dt;
        if (idlePulse > 1.1) {
            idlePulse = 0;
            const n = agentNodes[Math.floor(Math.random() * agentNodes.length)];
            spawnPulse(n, n.mat.emissive.getHex());
        }
    }
    for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.t += dt * p.speed;
        p.sprite.position.lerpVectors(p.from, tmp.set(0, 0, 0), p.t);
        p.sprite.material.opacity = Math.sin(Math.PI * Math.min(p.t, 1));
        if (p.t >= 1) { scene.remove(p.sprite); p.sprite.material.dispose(); pulses.splice(i, 1); }
    }
    controls.update();
    renderer.render(scene, camera);
    // project labels
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const n of agentNodes) {
        n.group.getWorldPosition(tmp);
        tmp.y += 0.95;
        tmp.project(camera);
        const hidden = tmp.z > 1;
        n.label.style.transform = `translate(-50%, -100%) translate(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px)`;
        n.label.style.opacity = hidden ? 0 : 1;
    }
}
resize();
frame();

window.commandCenter3D = {
    start: () => analyze(),
    clear: () => { clearInterval(timer); $("cc3d-auto").checked = false; clearCandles(); }
};
