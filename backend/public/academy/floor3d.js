// The cinematic trading room (three.js): the professor, nine walking agents, a hologram table and a wall of live screens.
// It plays the steps the desk engine produced; it never decides anything itself.
import * as THREE from "../owner/vendor/three.module.js";
import { buildProfessor } from "./professor3d.js";
import { buildCity } from "./city3d.js";
export { SIGNALS } from "./city3d.js";

const { t } = window.AcademyText;
// Ten equal places round the table: the professor stands at the back, the auditor faces him, four agents on each side.
const RING = 5.2, seat = k => [RING * Math.sin(k * Math.PI / 5), 3.9 - RING * Math.cos(k * Math.PI / 5)];
export const AGENTS = [
    { id: "MARKET_SCREENER", name: t("المنقّب"), color: 0xf0b64a, desk: seat(-4) },
    { id: "TRADE_ANALYST", name: t("المحلّل"), color: 0xf4844f, desk: seat(-3) },
    { id: "ENTRY_TIMER", name: t("المؤقّت"), color: 0xffd98a, desk: seat(-2) },
    { id: "MARKET_WATCHER", name: t("الراصد"), color: 0xe85d75, desk: seat(-1) },
    { id: "TIME_MACHINE", name: t("آلة الزمن"), color: 0xb98ad6, desk: seat(1) },
    { id: "BUDGET_PLANNER", name: t("المخطّط"), color: 0xd98cb0, desk: seat(2) },
    { id: "RISK_GATEKEEPER", name: t("الحارس"), color: 0xe2412f, desk: seat(3) },
    { id: "PAPER_BROKER", name: t("المنفّذ"), color: 0xf7dfae, desk: seat(4) },
    { id: "HONEST_AUDITOR", name: t("المراجع"), color: 0xc07a48, desk: seat(5) }
];
const FLOOR = -0.78, TABLE = new THREE.Vector3(0, FLOOR, 3.9), UP = 0xe0a83a, DOWN = 0xc8452f;
const still = matchMedia("(prefers-reduced-motion: reduce)");
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const smooth = t => t * t * (3 - 2 * t), clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createTradingFloor(canvas) {
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }); }
    catch { return null; }
    renderer.setPixelRatio(Math.min(1.75, devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1a100a); scene.fog = new THREE.Fog(0x1a100a, 14, 34);
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);

    /* Studio reflections from a tiny light-box scene */
    {
        const box = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer);
        box.background = new THREE.Color(0x150d08);
        for (const [x, y, z, w, h, c, k] of [[0, 6, 0, 7, 7, 0xffd9a0, 3], [-7, 1, 0, 5, 5, 0xff8a50, 2], [7, 1, 0, 5, 5, 0xd86a70, 1.4], [0, 1, 8, 9, 3, 0xffe9c8, 1.5]]) {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); box.add(m);
        }
        scene.environment = pm.fromScene(box, 0.04).texture; scene.environmentIntensity = 0.55; pm.dispose();
    }
    scene.add(new THREE.HemisphereLight(0xffeed6, 0x2a1c10, 0.95));
    const key = new THREE.DirectionalLight(0xffe2b8, 2.5); key.position.set(4, 7, 9);
    const rim = new THREE.DirectionalLight(0xff9b62, 2.2); rim.position.set(-6, 4, -5); scene.add(key, rim);
    const tableLight = new THREE.PointLight(0xffb84f, 14, 9); tableLight.position.set(0, 1.3, 3.9); scene.add(tableLight);

    const mat = (color, roughness = 0.6, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
    const add = (g, m, parent, x = 0, y = 0, z = 0) => { const item = new THREE.Mesh(g, m); item.position.set(x, y, z); parent.add(item); return item; };
    const canvasTexture = (w, h, paint) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); paint?.(g, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return { c, g, t }; };
    const spark = canvasTexture(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "#fff"); r.addColorStop(0.25, "rgba(255,255,255,.65)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }).t;
    const halo = (color, size, parent, x, y, z, opacity = 0.6) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: spark, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(size); s.position.set(x, y, z); parent.add(s); return s; };

    /* Hall */
    const floorTexture = canvasTexture(2048, 2048, (g, w) => {
        g.fillStyle = "#21160e"; g.fillRect(0, 0, w, w); g.translate(w / 2, w / 2); g.scale(2, 2);
        const m = 32; // pixels a metre
        for (let r = 1; r < 16; r++) { g.strokeStyle = "rgba(214,160,90,.09)"; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, r * m, 0, 7); g.stroke(); }
        // One sector for each place, tinted with the colour of the agent who sits there
        for (let k = -4; k <= 5; k++) {
            const agent = AGENTS.find((_, i) => [-4, -3, -2, -1, 1, 2, 3, 4, 5][i] === k), centre = Math.PI / 2 + Math.PI - k * -Math.PI / 5, colour = agent ? "#" + agent.color.toString(16).padStart(6, "0") : "#ffc56a";
            const shade = g.createRadialGradient(0, 0, 1.4 * m, 0, 0, 7.4 * m); shade.addColorStop(0, colour + "05"); shade.addColorStop(0.72, colour + "30"); shade.addColorStop(1, colour + "00");
            g.fillStyle = shade; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 7.4 * m, centre - Math.PI / 10 + 0.012, centre + Math.PI / 10 - 0.012); g.fill();
            g.strokeStyle = colour + "aa"; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 6.75 * m, centre - Math.PI / 10 + 0.05, centre + Math.PI / 10 - 0.05); g.stroke();
        }
        g.strokeStyle = "rgba(255,206,130,.55)"; for (const r of [1.5, 5.2]) { g.lineWidth = 2; g.beginPath(); g.arc(0, 0, r * m, 0, 7); g.stroke(); }
        for (let i = 0; i < 100; i++) { g.rotate(Math.PI / 50); g.strokeStyle = i % 10 ? "rgba(255,196,110,.22)" : "rgba(255,206,130,.6)"; g.lineWidth = i % 10 ? 1 : 2; g.beginPath(); g.moveTo(7 * m, 0); g.lineTo((i % 10 ? 7.15 : 7.4) * m, 0); g.stroke(); }
    }).t;
    const floor = add(new THREE.CircleGeometry(16, 96), mat(0xffffff, 0.32, 0.35, { map: floorTexture }), scene, 0, FLOOR, 3.9); floor.rotation.x = -Math.PI / 2;
    // Screen wall: seven panels on an arc behind the professor
    const screens = [];
    for (let i = 0; i < 7; i++) {
        const a = (i - 3) * 0.3, paint = canvasTexture(512, 320), g = new THREE.Group(); g.position.set(Math.sin(a) * 10.5, 2.55 + (i % 2) * 0.25, 3.9 - Math.cos(a) * 10.5); g.rotation.y = -a; scene.add(g);
        add(new THREE.BoxGeometry(2.98, 2.02, 0.1), mat(0x4a3120, 0.35, 0.6), g, 0, 0, -0.07);
        add(new THREE.PlaneGeometry(2.82, 1.86), basic(0xffffff, { map: paint.t, toneMapped: false, fog: false }), g);
        screens.push(paint);
    }
    // Columns with light strips
    for (let i = 0; i < 8; i++) { const a = (i - 3.5) * 0.3, x = Math.sin(a) * 10.9, z = 3.9 - Math.cos(a) * 10.9; add(new THREE.CylinderGeometry(0.17, 0.2, 7, 20), mat(0x3a2517, 0.4, 0.5), scene, x, 2.7, z); add(new THREE.BoxGeometry(0.035, 6.4, 0.035), basic(0xffc065), scene, x * 0.982, 2.6, z + 0.2); }
    const ringHigh = add(new THREE.TorusGeometry(4.6, 0.05, 12, 160), basic(0xffc874), scene, 0, 5.2, 3.9); ringHigh.rotation.x = Math.PI / 2;
    const ringLow = add(new THREE.TorusGeometry(3.2, 0.03, 12, 140), basic(0xe8704a), scene, 0, 5.7, 3.9); ringLow.rotation.x = Math.PI / 2;
    // Ticker belt
    const ticker = canvasTexture(2048, 64); ticker.t.wrapS = THREE.RepeatWrapping; ticker.t.repeat.set(-2, 1); // seen from inside the drum
    const belt = add(new THREE.CylinderGeometry(10.2, 10.2, 0.34, 120, 1, true, Math.PI - 1.15, 2.3), basic(0xffffff, { map: ticker.t, side: THREE.BackSide, toneMapped: false, fog: false }), scene, 0, 4.25, 3.9);
    // Light shafts
    for (const [x, z, c] of [[-4, 1, 0xffb055], [4, 1, 0xe8704a], [0, 3.9, 0xffd28a]]) { const s = add(new THREE.CylinderGeometry(0.25, 1.7, 6.4, 40, 1, true), basic(c, { transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), scene, x, 2.4, z); s.renderOrder = 2; }

    /* Professor on his stage */
    const professor = buildProfessor(); scene.add(professor.group);
    add(new THREE.CylinderGeometry(1.4, 1.55, 0.14, 96), mat(0x5b3b25, 0.35, 0.5), scene, 0, FLOOR + 0.05, 0);
    const stageRing = add(new THREE.TorusGeometry(1.42, 0.018, 12, 128), basic(0xffc56a), scene, 0, FLOOR + 0.12, 0); stageRing.rotation.x = Math.PI / 2;

    /* Hologram table */
    const table = new THREE.Group(); table.position.copy(TABLE); scene.add(table);
    add(new THREE.CylinderGeometry(0.98, 0.62, 0.72, 72), mat(0x3a2417, 0.3, 0.6), table, 0, 0.36, 0);
    add(new THREE.CylinderGeometry(1.02, 1.02, 0.05, 72), mat(0xd8a552, 0.25, 0.9), table, 0, 0.74, 0);
    add(new THREE.CylinderGeometry(0.92, 0.92, 0.02, 72), basic(0x2a1509), table, 0, 0.77, 0);
    const verdictRing = add(new THREE.TorusGeometry(0.95, 0.022, 12, 120), basic(0xffc56a), table, 0, 0.785, 0); verdictRing.rotation.x = Math.PI / 2;
    const beam = add(new THREE.CylinderGeometry(1.1, 0.85, 1.5, 64, 1, true), basic(0xffb84f, { transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), table, 0, 1.52, 0);
    const holo = new THREE.Group(); holo.position.y = 0.95; table.add(holo);
    const BARS = 36, holoBodies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), basic(0xffffff, { transparent: true, opacity: 0.9 }), BARS), holoWicks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), basic(0xffffff), BARS);
    holoBodies.frustumCulled = holoWicks.frustumCulled = false; holo.add(holoBodies, holoWicks);
    const levelRings = [0xc8452f, 0xffe3ad].map(c => { const r = add(new THREE.TorusGeometry(0.84, 0.007, 8, 120), basic(c), holo); r.rotation.x = Math.PI / 2; r.visible = false; return r; });
    let holoNow = [], holoGoal = [];
    const dummy = new THREE.Object3D(), tint = new THREE.Color();

    /* Agents */
    const agents = AGENTS.map((info, index) => {
        const g = new THREE.Group(), body = new THREE.Group(); scene.add(g); g.add(body);
        const shell = mat(0xe9dcc6, 0.32, 0.25), dark = mat(0x2a1b12, 0.4, 0.4), accent = mat(info.color, 0.35, 0.3, { emissive: info.color, emissiveIntensity: 0.25 }), light = basic(info.color);
        const coat = add(new THREE.LatheGeometry(new THREE.SplineCurve([[0.21, 0.6], [0.2, 0.8], [0.225, 1.02], [0.25, 1.2], [0.19, 1.31], [0.075, 1.36]].map(p => new THREE.Vector2(...p))).getPoints(30), 40), shell, body); coat.scale.z = 0.72;
        const sash = add(new THREE.TorusGeometry(0.235, 0.022, 10, 48), accent, body, 0, 1.02, 0); sash.rotation.set(Math.PI / 2, 0.55, 0); sash.scale.y = 0.76;
        const hips = add(new THREE.SphereGeometry(0.2, 28, 18), dark, body, 0, 0.64, 0); hips.scale.set(1, 0.55, 0.75);
        const core = add(new THREE.SphereGeometry(0.045, 18, 14), light, body, 0, 1.15, 0.165); halo(info.color, 0.32, body, 0, 1.15, 0.2, 0.5);
        const head = new THREE.Group(); head.position.y = 1.55; body.add(head);
        add(new THREE.CylinderGeometry(0.055, 0.065, 0.13, 18), dark, body, 0, 1.38, 0);
        const skull = add(new THREE.SphereGeometry(0.185, 40, 28), shell, head); skull.scale.set(0.95, 1.05, 0.98);
        const visor = add(new THREE.SphereGeometry(0.172, 40, 24, 0, Math.PI, 0.95, 1.15), mat(0x120b07, 0.08, 0.7), head, 0, 0.005, 0.028); visor.scale.set(0.97, 1, 1);
        const eyes = [-1, 1].map(s => { const e = add(new THREE.CapsuleGeometry(0.013, 0.03, 6, 12), light, head, s * 0.06, 0.012, 0.192); return e; });
        const crown = add(new THREE.TorusGeometry(0.15, 0.011, 10, 48), light, head, 0, 0.235, 0); crown.rotation.x = Math.PI / 2;
        for (const s of [-1, 1]) { const ear = add(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 24), accent, head, s * 0.18, 0, 0); ear.rotation.z = Math.PI / 2; }
        const limb = (x, y, upper, lower, r, m1, m2, foot) => {
            const root = new THREE.Group(); root.position.set(x, y, 0); body.add(root);
            add(new THREE.SphereGeometry(r * 1.25, 18, 14), accent, root); add(new THREE.CapsuleGeometry(r, upper - r, 8, 18), m1, root, 0, -upper / 2, 0);
            const joint = new THREE.Group(); joint.position.y = -upper; root.add(joint);
            add(new THREE.SphereGeometry(r * 1.05, 16, 12), dark, joint); add(new THREE.CapsuleGeometry(r * 0.85, lower - r, 8, 18), m2, joint, 0, -lower / 2, 0);
            if (foot) { const f = add(new THREE.CapsuleGeometry(0.052, 0.1, 8, 16), dark, joint, 0, -lower - 0.01, 0.05); f.rotation.x = Math.PI / 2; } else add(new THREE.SphereGeometry(r * 1.05, 16, 12), dark, joint, 0, -lower - 0.02, 0).scale.y = 1.3;
            return { root, joint };
        };
        const legs = [-1, 1].map(s => limb(s * 0.1, 0.6, 0.27, 0.27, 0.06, dark, shell, true)), arms = [-1, 1].map(s => limb(s * 0.285, 1.23, 0.25, 0.24, 0.048, shell, shell));
        const orb = new THREE.Group(); g.add(orb); add(new THREE.IcosahedronGeometry(0.075, 1), basic(0xfff0cf), orb); halo(info.color, 0.55, orb, 0, 0, 0, 0.9); orb.visible = false;
        const shade = add(new THREE.PlaneGeometry(0.9, 0.9), basic(0x000000, { map: spark, transparent: true, opacity: 0.55, depthWrite: false }), g, 0, 0.012, 0); shade.rotation.x = -Math.PI / 2;
        // Desk with three floating panes, facing the table
        const desk = new THREE.Group(), at = V(info.desk[0], FLOOR, info.desk[1]), toTable = TABLE.clone().sub(at).setY(0).normalize(), yaw = Math.atan2(toTable.x, toTable.z);
        desk.position.copy(at); desk.rotation.y = yaw; scene.add(desk);
        const top = add(new THREE.CylinderGeometry(0.95, 0.95, 0.05, 48, 1, false, -0.85, 1.7), mat(0x5b3b25, 0.35, 0.4), desk, 0, 0.8, -0.25); top.scale.z = 0.9;
        add(new THREE.CylinderGeometry(0.1, 0.22, 0.8, 24), mat(0x3a2417, 0.35, 0.5), desk, 0, 0.4, 0.38);
        const pad = add(new THREE.CylinderGeometry(1.24, 1.3, 0.05, 72), mat(0x3a2417, 0.3, 0.5), desk, 0, 0.02, 0); pad.receiveShadow = false;
        const padRing = add(new THREE.TorusGeometry(1.25, 0.02, 10, 96), basic(info.color), desk, 0, 0.05, 0); padRing.rotation.x = Math.PI / 2;
        const padGlow = add(new THREE.PlaneGeometry(3.6, 3.6), basic(info.color, { map: spark, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending }), desk, 0, 0.055, 0); padGlow.rotation.x = -Math.PI / 2;
        const edge = add(new THREE.TorusGeometry(0.95, 0.013, 8, 60, 1.7), light, desk, 0, 0.83, -0.25); edge.rotation.set(Math.PI / 2, 0, Math.PI / 2 - 0.85); edge.scale.y = 0.9;
        const pane = canvasTexture(256, 160);
        const panes = [-0.62, 0, 0.62].map((x, i) => { const p = add(new THREE.PlaneGeometry(0.54, 0.34), basic(0xffffff, { map: pane.t, transparent: true, opacity: i === 1 ? 0.95 : 0.6, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }), desk, x, 1.18, 0.66 - Math.abs(x) * 0.42); p.rotation.y = Math.PI - x * 0.8; return p; });
        const home = at.clone().addScaledVector(toTable, -0.12), meet = TABLE.clone().addScaledVector(toTable, -1.42).setY(FLOOR);
        // Walk around the desk, not through it
        const side = V(toTable.z, 0, -toTable.x).multiplyScalar(1.12), path = new THREE.CatmullRomCurve3([home.clone(), home.clone().add(side.clone().multiplyScalar(0.85)).addScaledVector(toTable, 0.05), at.clone().add(side.clone().multiplyScalar(0.9)).addScaledVector(toTable, 1.0), meet.clone()]);
        g.position.copy(home); g.rotation.y = yaw;
        return { ...info, index, padRing, padGlow, place3: at, g, body, head, legs, arms, eyes, crown, core, orb, accent, pane, panes, path, long: path.getLength(), yaw, home, place: 0, goal: 0, speed: 0, step: index, active: 0, on: false, talk: false, carry: false, heading: yaw };
    });

    // The work travels: light runs round the ring all the time, and from each agent to the next when a turn passes.
    const ringAngle = a => Math.atan2(a.desk[0], a.desk[1] - TABLE.z), FLOW = 60, flowPlaces = new THREE.BufferAttribute(new Float32Array(FLOW * 3), 3), flow = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", flowPlaces), new THREE.PointsMaterial({ color: 0xffc56a, size: 0.13, map: spark, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })); flow.frustumCulled = false; scene.add(flow);
    const comet = Array.from({ length: 12 }, (_, i) => halo(0xffe2a8, 0.62 - i * 0.04, scene, 0, 0, 0, 0)), SPOKE = 14, spokePlaces = new THREE.BufferAttribute(new Float32Array(SPOKE * 3), 3), spoke = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", spokePlaces), new THREE.PointsMaterial({ color: 0xffffff, size: 0.2, map: spark, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); spoke.frustumCulled = false; scene.add(spoke);
    const pass = { from: 0, sweep: 0, age: 9 };
    function drawFlow(dt, t) {
        const on = mode === "cinema"; flow.visible = on; spoke.visible = on && Boolean(active); pass.age += dt;
        for (let i = 0; i < FLOW; i++) { const a = i / FLOW * Math.PI * 2 + t * 0.16; flowPlaces.setXYZ(i, Math.sin(a) * RING, FLOOR + 0.05 + Math.sin(t * 2 + i) * 0.02, TABLE.z + Math.cos(a) * RING); } flowPlaces.needsUpdate = true;
        comet.forEach((c, i) => { const p = Math.min(1, Math.max(0, pass.age / 1.1 - i * 0.03)), a = pass.from + pass.sweep * smooth(p); c.position.set(Math.sin(a) * RING, FLOOR + 0.16 + Math.sin(p * Math.PI) * 0.7, TABLE.z + Math.cos(a) * RING); c.material.opacity = on && pass.age < 1.5 ? (1 - i / 12) * 0.9 : 0; });
        if (active) { spoke.material.color.setHex(active.color); for (let i = 0; i < SPOKE; i++) { const p = (i / SPOKE + t * 0.35) % 1; spokePlaces.setXYZ(i, active.place3.x + (TABLE.x - active.place3.x) * (0.2 + p * 0.6), FLOOR + 0.07, active.place3.z + (TABLE.z - active.place3.z) * (0.2 + p * 0.6)); } spokePlaces.needsUpdate = true; }
        for (const a of agents) { a.padRing.scale.setScalar(1 + a.active * Math.abs(Math.sin(t * 3)) * 0.05); a.padGlow.material.opacity = 0.1 + a.active * (0.4 + Math.sin(t * 4) * 0.12); }
    }
    function paintChart(g, w, h, candles, title, note) {
        g.fillStyle = "#1c110a"; g.fillRect(0, 0, w, h); g.strokeStyle = "rgba(255,205,130,.14)";
        for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(0, h * i / 5); g.lineTo(w, h * i / 5); g.stroke(); }
        const hi = Math.max(...candles.map(c => c.high)), lo = Math.min(...candles.map(c => c.low)), t = title ? 62 : 12, y = v => t + (hi - v) / (hi - lo || 1) * (h - t - 14), s = w / candles.length;
        candles.forEach((c, i) => { g.fillStyle = c.close >= c.open ? "#e0a83a" : "#c8452f"; g.fillRect(i * s + s / 2 - 0.7, y(c.high), 1.6, y(c.low) - y(c.high)); g.fillRect(i * s + s * 0.18, y(Math.max(c.open, c.close)), s * 0.64, Math.max(2, Math.abs(y(c.open) - y(c.close)))); });
        if (title) { g.fillStyle = "#fbefd9"; g.font = "bold 30px Tahoma,sans-serif"; g.textAlign = "right"; g.direction = "rtl"; g.fillText(title, w - 18, 40); g.textAlign = "left"; g.direction = "ltr"; g.font = "26px Tahoma,sans-serif"; g.fillStyle = "#ecc98d"; g.fillText(note, 18, 40); }
    }
    function setMarkets(markets, at) {
        screens.forEach((s, i) => {
            const m = markets[(i + markets.length * 7 - 3) % markets.length], list = m.candles.slice(at - 46, at), move = (list.at(-1).close / list[0].close - 1) * 100;
            paintChart(s.g, 512, 320, list, m.name, (move > 0 ? "+" : "") + move.toFixed(1) + "%"); s.t.needsUpdate = true;
        });
        const { g, t } = ticker; g.fillStyle = "#2a170c"; g.fillRect(0, 0, 2048, 64); g.font = "bold 34px Tahoma,sans-serif"; g.textAlign = "center"; g.direction = "rtl";
        markets.slice(0, 6).forEach((m, i) => { const list = m.candles, move = (list[at - 1].close / list[at - 6].close - 1) * 100; g.fillStyle = move >= 0 ? "#f3c25a" : "#f0785a"; g.fillText(`${m.name}  \u2066${move >= 0 ? "▲" : "▼"} ${Math.abs(move).toFixed(2)}%\u2069`, 2048 / 6 * (i + 0.5), 44); });
        t.needsUpdate = true;
        agents.forEach((a, i) => { const m = markets[i % markets.length]; paintChart(a.pane.g, 256, 160, m.candles.slice(at - 26, at)); a.pane.t.needsUpdate = true; });
    }
    function setHologram(candles, levels) {
        const list = candles.slice(-BARS), hi = Math.max(...list.map(c => c.high), ...(levels ?? [])), lo = Math.min(...list.map(c => c.low), ...(levels ?? [])), y = v => (v - lo) / (hi - lo || 1) * 1.05;
        holoGoal = list.map(c => ({ o: y(c.open), c: y(c.close), h: y(c.high), l: y(c.low), up: c.close >= c.open }));
        if (holoNow.length !== holoGoal.length) holoNow = holoGoal.map(c => ({ ...c, h: 0.02, l: 0, o: 0, c: 0.01 }));
        levelRings.forEach((r, i) => { r.visible = Boolean(levels); if (levels) r.position.y = y(levels[i]); });
    }

    const city = buildCity(renderer, AGENTS);

    /* Direction: which agent acts, and where the camera stands */
    let mode = "cinema", shot = "wide", shotTime = 0, active = null, verdict = null, clock = 0, running = true, visible = true, frame = 0, last = 0, cut = true;
    const eye = V(0, 3, 14), aim = V(0, 1, 2), toEye = V(0, 0, 0), toAim = V(0, 0, 0), mouse = { x: 0, y: 0 };
    const narrow = () => camera.aspect < 1;
    function frameShot(t) {
        const far = narrow() ? 1.5 : 1, a = active;
        if (mode === "professor") {
            professor.man.position.x += ((narrow() ? -0.25 : -1.15) - professor.man.position.x) * 1;
            toEye.set(0, 1.2, narrow() ? Math.max(6.6, 5 / camera.aspect) : Math.max(6, 10.4 / camera.aspect)); toAim.set(0, narrow() ? 0.95 : 0.72, 0); return;
        }
        if (shot === "wide") { const s = Math.sin(t * 0.18) * 4.2; toEye.set(s, 7.4 - Math.min(1, t * 0.1), (narrow() ? 31 : 18.4) - Math.min(1.6, t * 0.2)); if (narrow()) toEye.y += 7; toAim.set(0, narrow() ? 0 : -0.75, narrow() ? 3.2 : 3.6); }
        else if (shot === "desk" && a) { // slow push past the agent's shoulder
            const out = Math.sign(a.g.position.x), p = a.g.position;
            if (p.z > 8.6) { toEye.set(0.75 - t * 0.05, 1.25 + t * 0.03, p.z - (2.9 - t * 0.09) * (narrow() ? 1.3 : 1)); toAim.set(-0.1, 0.6, p.z); return; } // the auditor, seen from the table
            if (p.z < 0.5) { toEye.set(p.x + out * (0.55 - t * 0.04), 1.25 + t * 0.03, p.z + (3.1 - t * 0.1) * (narrow() ? 1.2 : 1)); toAim.set(p.x - out * 0.05, 0.5, p.z); return; } // beside the professor, not through him
            toEye.set(p.x - out * (2.5 - t * 0.08) * far, 1.25 + t * 0.03, p.z + (2.5 - t * 0.1) * far); toAim.set(p.x + out * 0.12, 0.52, p.z - 0.15); }
        else if (shot === "walk" && a) { const p = a.g.position, out = Math.abs(a.desk[0]) < 0.1 ? 1 : Math.sign(a.desk[0]); toEye.set(p.x * 0.4 - out * 2.1, 0.85, p.z + 4 * far); toAim.set(p.x * 0.75, 0.5, (p.z + TABLE.z) / 2); }
        else if (shot === "table") { const r = 4.3 * far, w = 0.5 + t * 0.09; toEye.set(Math.sin(w) * r, 1.5, TABLE.z + Math.cos(w) * r); toAim.set(0, 0.72, TABLE.z - 0.5); }
        else if (shot === "mentor") { toEye.set(1.5 - t * 0.1, 1.65, 6.6 * far - t * 0.08); toAim.set(0.12, 1.25, 0); }
    }
    function setShot(name) { if (shot !== name) { shot = name; shotTime = 0; cut = name !== "walk"; } }
    // Work at the desk, or bring the finding to the table.
    function act(id, stage, result) {
        const before = active; active = agents.find(a => a.id === id) ?? null;
        if (active && before && before !== active) { const from = ringAngle(before), turn = ringAngle(active) - from; Object.assign(pass, { from, sweep: Math.atan2(Math.sin(turn), Math.cos(turn)), age: 0 }); } verdict = result ?? null;
        for (const a of agents) { a.on = a === active; a.goal = a === active && stage === "deliver" ? 1 : 0; a.carry = a === active && stage === "deliver"; a.talk = a === active; }
        professor.speak(id === "TRADING_PROFESSOR");
        setShot(id === "TRADING_PROFESSOR" ? "mentor" : id === null ? "wide" : stage === "work" ? "desk" : stage === "deliver" ? "walk" : "table");
        if (still.matches) { for (const a of agents) a.place = a.goal; draw(0); }
    }

    function moveAgent(a, dt, t) {
        const gap = a.goal - a.place, max = 1.15 / a.long; // metres a second along the path
        a.speed += (clamp(gap * 2.2, -max, max) - a.speed) * Math.min(1, dt * 4);
        a.place = clamp(a.place + a.speed * dt, 0, 1);
        const pace = Math.min(1, Math.abs(a.speed) / max), walking = pace > 0.08;
        a.step += dt * 6.4 * pace;
        a.path.getPointAt(a.place, a.g.position);
        const tangent = a.path.getTangentAt(a.place), facing = walking ? Math.atan2(tangent.x * Math.sign(a.speed), tangent.z * Math.sign(a.speed)) : a.place > 0.5 ? a.yaw : a.yaw;
        a.heading += Math.atan2(Math.sin(facing - a.heading), Math.cos(facing - a.heading)) * Math.min(1, dt * 6);
        a.g.rotation.y = a.heading;
        a.active += ((a.on ? 1 : 0) - a.active) * Math.min(1, dt * 3);
        const swing = Math.sin(a.step), typing = !walking && a.place < 0.2 ? 1 : 0, idle = Math.sin(t * 1.4 + a.index);
        a.body.position.y = Math.abs(Math.cos(a.step)) * 0.028 * pace + idle * 0.006; a.body.rotation.set(0.05 * pace, swing * 0.05 * pace, 0);
        a.legs.forEach((l, i) => { const s = i ? -swing : swing; l.root.rotation.x = -s * 0.52 * pace; l.joint.rotation.x = Math.max(0, i ? Math.cos(a.step) : -Math.cos(a.step)) * 0.85 * pace; });
        a.arms.forEach((m, i) => {
            const s = i ? swing : -swing, tap = typing * Math.sin(t * (a.on ? 11 : 6) + i * 2.1 + a.index) * 0.07, present = !walking && a.place > 0.8 && i ? 1 : 0, carrying = a.carry && !i ? 1 : 0;
            const upper = -s * 0.42 * pace * (1 - carrying) - typing * 0.72 - present * (1.05 + Math.sin(t * 2.2) * 0.14) - carrying * 0.7, lower = -0.22 * pace - typing * 0.72 - tap - present * 0.45 - carrying * 1.05;
            m.root.rotation.x += (upper - m.root.rotation.x) * Math.min(1, dt * 9 || 1); m.joint.rotation.x += (lower - m.joint.rotation.x) * Math.min(1, dt * 9 || 1); m.root.rotation.z = (i ? 1 : -1) * 0.1;
        });
        // Every few seconds the others glance at whoever has the floor.
        const other = active && active !== a ? active : null, glance = other && Math.sin(t * 0.5 + a.index * 1.7) > 0.1 ? Math.atan2(other.g.position.x - a.g.position.x, other.g.position.z - a.g.position.z) - a.heading : 0;
        a.look = (a.look ?? 0) + (clamp(Math.atan2(Math.sin(glance), Math.cos(glance)), -0.95, 0.95) - (a.look ?? 0)) * Math.min(1, dt * 2.6); const look = a.look;
        a.head.rotation.set(typing * 0.1 + (a.on ? Math.sin(t * 2.6) * 0.05 : 0), look + Math.sin(t * 0.55 + a.index * 1.9) * (typing ? 0.2 : 0.1), a.on ? 0 : Math.sin(t * 0.8 + a.index * 1.3) * 0.045);
        const blink = (t + a.index * 0.9) % 3.7 > 3.58 ? 0.15 : 1; for (const e of a.eyes) e.scale.y = blink * (a.talk ? 0.85 + Math.abs(Math.sin(t * 8)) * 0.4 : 1);
        a.crown.position.y = 0.24 + Math.sin(t * 2 + a.index) * 0.012; a.crown.scale.setScalar(1 + a.active * 0.18);
        a.accent.emissiveIntensity = 0.22 + a.active * (0.75 + Math.sin(t * 4) * 0.2);
        a.orb.visible = a.carry && a.place < 0.97; if (a.orb.visible) a.orb.position.set(-0.2, 1.06 + Math.sin(t * 5) * 0.02, 0.36);
        a.panes.forEach((p, i) => { p.position.y = 1.18 + Math.sin(t * 1.1 + i + a.index) * 0.015; });
    }
    function draw(dt) {
        clock += dt; shotTime += dt;
        if (mode === "city") { city.update(dt, still.matches); renderer.render(city.scene, city.camera); return; }
        const t = clock;
        if (mode === "cinema") professor.man.position.x = 0;
        professor.board.visible = mode === "professor"; professor.board.position.set(narrow() ? 0.35 : 1.3, narrow() ? 1.75 : 1.45, narrow() ? -2 : -0.85); professor.board.rotation.y = narrow() ? -0.1 : -0.24;
        stageRing.position.x = professor.man.position.x;
        if (mode === "professor") professor.lookAt({ x: mouse.x * 5 + 1 }); else if (active) professor.lookAt(active.g.position); else professor.lookAt({ x: Math.sin(t * 0.3) * 3 });
        professor.update(dt);
        for (const a of agents) { a.g.visible = mode === "cinema"; moveAgent(a, dt, t); }
        drawFlow(dt, t);
        table.visible = tableLight.visible = mode === "cinema"; levelRings.forEach(r => { r.scale.setScalar(shot === "mentor" ? 0.001 : 1); });
        const e = still.matches ? 1 : Math.min(1, dt * 3.2);
        holoNow.forEach((c, i) => {
            const goal = holoGoal[i]; for (const k of "ochl") c[k] += (goal[k] - c[k]) * e; c.up = goal.up;
            const angle = i / BARS * Math.PI * 1.75, x = Math.sin(angle) * 0.72, z = Math.cos(angle) * 0.72; tint.setHex(c.up ? UP : DOWN);
            dummy.rotation.y = angle; dummy.position.set(x, (c.o + c.c) / 2, z); dummy.scale.set(0.075, Math.max(0.012, Math.abs(c.c - c.o)), 0.05); dummy.updateMatrix(); holoBodies.setMatrixAt(i, dummy.matrix); holoBodies.setColorAt(i, tint);
            dummy.position.y = (c.h + c.l) / 2; dummy.scale.set(0.012, Math.max(0.01, c.h - c.l), 0.012); dummy.updateMatrix(); holoWicks.setMatrixAt(i, dummy.matrix); holoWicks.setColorAt(i, tint);
        });
        for (const m of [holoBodies, holoWicks]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
        holo.rotation.y = t * 0.22; ringHigh.rotation.z = t * 0.05; ringLow.rotation.z = -t * 0.07; ticker.t.offset.x = t * 0.012; beam.material.opacity = 0.06 + Math.sin(t * 2) * 0.015;
        verdictRing.material.color.setHex(verdict === "BLOCK" ? 0xff3b22 : verdict === "PASS" ? 0xfff1cc : 0xffc56a); verdictRing.scale.setScalar(1 + (verdict === "BLOCK" || verdict === "PASS" ? Math.abs(Math.sin(t * 4)) * 0.05 : 0));
        tableLight.color.setHex(verdict === "BLOCK" ? 0xff5a38 : 0xffb84f);
        scene.fog.near = narrow() && shot === "wide" ? 30 : 14; scene.fog.far = narrow() && shot === "wide" ? 58 : 34;
        frameShot(shotTime); if (narrow() && mode === "cinema") toAim.y += 0.32; // keep heads clear of the phone header
        const follow = cut || still.matches ? 1 : 1 - Math.exp(-dt * 2.4); cut = false;
        eye.lerp(toEye, follow); aim.lerp(toAim, follow);
        camera.position.set(eye.x + mouse.x * 0.18 + Math.sin(t * 0.7) * 0.02, eye.y - mouse.y * 0.1 + Math.sin(t * 0.9) * 0.015, eye.z); camera.lookAt(aim);
        renderer.render(scene, camera);
    }
    function layout() { const { clientWidth: w, clientHeight: h } = canvas; if (!w || !h) return; renderer.setSize(w, h, false); for (const c of [camera, city.camera]) { c.aspect = w / h; c.updateProjectionMatrix(); } cut = true; draw(0); }
    function loop(now) { frame = 0; if (!visible || document.hidden || !running || still.matches) return; draw(Math.min(0.05, (now - last) / 1000 || 0)); last = now; frame = requestAnimationFrame(loop); }
    const wake = () => { if (!frame && visible && !document.hidden && running && !still.matches) { last = performance.now(); frame = requestAnimationFrame(loop); } };
    new ResizeObserver(layout).observe(canvas);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(canvas);
    document.addEventListener("visibilitychange", wake); still.addEventListener("change", () => { draw(0); wake(); });
    addEventListener("pointermove", event => { mouse.x = event.clientX / innerWidth * 2 - 1; mouse.y = event.clientY / innerHeight * 2 - 1; }, { passive: true });
    const ray = new THREE.Raycaster();
    let grip = null, dragged = 0;
    canvas.addEventListener("pointerdown", event => { grip = event.clientX; dragged = 0; });
    addEventListener("pointerup", () => { grip = null; });
    canvas.addEventListener("pointermove", event => { if (grip === null || mode !== "city") return; const by = event.clientX - grip; grip = event.clientX; dragged += Math.abs(by); city.drag(by); if (still.matches || !running) draw(0); });
    canvas.addEventListener("click", event => {
        const box = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2), mode === "city" ? city.camera : camera);
        if (mode === "city") { const id = dragged < 8 && city.pick(ray); if (id) canvas.dispatchEvent(new CustomEvent("tower", { detail: id })); return; }
        const region = professor.regionAt(ray); if (region) return canvas.dispatchEvent(new CustomEvent("region", { detail: region }));
        const hit = mode === "cinema" && agents.find(a => ray.intersectObject(a.g, true).length); if (hit) canvas.dispatchEvent(new CustomEvent("agent", { detail: hit.id }));
    });
    return {
        professor, city, act, setMarkets, setHologram, setShot, wake,
        setMode(value) { if (value === "city" && mode !== "city") city.enter(); mode = value; cut = true; if (still.matches || !running) draw(0); },
        setRunning(value) { running = value; wake(); },
        redraw() { if (still.matches || !running) draw(0); },
        // For checks only: jump the scene forward without waiting for frames.
        advance(seconds) { const render = renderer.render; renderer.render = () => {}; for (let i = 1; i < seconds * 30; i++) draw(1 / 30); renderer.render = render; draw(1 / 30); }
    };
}
