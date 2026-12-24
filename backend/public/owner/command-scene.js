// The room in 3D (three.js, vendored): the chief executive, a floating robot with a visible mind, above his gold reactor and seven hexagonal cells. Light follows the application's own state:
// a signal travels when a real cycle changes, and stops where the decision stopped.
import * as THREE from "./vendor/three.module.js";

const canvas = document.getElementById("cr-canvas"), stage = canvas.parentElement, tags = document.getElementById("cr-tags");
const reduce = matchMedia("(prefers-reduced-motion: reduce)"), small = matchMedia("(max-width:60rem)").matches, UI = window.commandRoomUI;
const TONE = { active: 0x4ad9f6, pass: 0x3fd893, wait: 0xf7b040, stop: 0xff6654, idle: 0x32467f, gold: 0xf0bd52 }, BLUE = 0x3d7bff;
const ANGLE = { market: -32, analysis: 14, liquidity: 60, strategy: 120, risk: 166, ledger: 212, monitor: 270 }, RING = 5.1, ORDER = UI.ORDER;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function build() {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
    if (!small) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; }
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 1, 90); scene.fog = new THREE.Fog(0x0a1430, 32, 52);
    // A small studio of soft boxes gives the polished metal something to reflect.
    { const studio = new THREE.Scene(), box = (c, k, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m); };
        studio.background = new THREE.Color(0x0b1636); box(0xffe2b0, 5, 0, 8, 3, 7, 4); box(0x6fa4ff, 4, -9, 3, 0, 5, 6); box(0x7fdcff, 3, 9, 3, 1, 4, 6); box(0xffffff, 2, 0, 4, 10, 9, 1.4);
        const gen = new THREE.PMREMGenerator(renderer); scene.environment = gen.fromScene(studio, 0.03).texture; gen.dispose(); }
    scene.add(new THREE.HemisphereLight(0x8fb0ff, 0x0a1022, 0.7));
    const key = new THREE.DirectionalLight(0xcfe0ff, 1.6); key.position.set(-6, 13, 8); key.castShadow = !small; key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 30 }); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03; scene.add(key);
    const warm = new THREE.PointLight(0xffc46a, 38, 9, 1.8); warm.position.set(0, 4.6, 3.2); scene.add(warm);

    const metal = (color, roughness = 0.32, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.9, ...extra }), glow = (color, k = 1.5) => new THREE.MeshStandardMaterial({ color: 0x05080f, emissive: color, emissiveIntensity: k, roughness: 0.5 });
    const M = { floor: metal(0x26335c, 0.46), base: metal(0x3a4a78, 0.34), frame: metal(0x9aa9cf, 0.24), dark: metal(0x101a38, 0.4), gold: metal(0xe0a93f, 0.22), glass: new THREE.MeshStandardMaterial({ color: 0x9cc4ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }) };
    const put = (g, m, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = !m.transparent && !small; parent.add(o); return o; };
    const hexShape = (r, hole) => { const s = new THREE.Shape(), ring = (path, k) => { for (let i = 0; i <= 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; path[i ? "lineTo" : "moveTo"](Math.cos(a) * k, Math.sin(a) * k); } }; ring(s, r); if (hole) { const h = new THREE.Path(); ring(h, hole); s.holes.push(h); } return s; };
    const hex = (r, depth, hole, bevel = 0.04) => { const g = new THREE.ExtrudeGeometry(hexShape(r, hole), { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: small ? 1 : 3 }); g.rotateX(-Math.PI / 2); return g; };

    /* Floor of hexagonal plates */
    { const g = hex(0.86, 0.12, 0, 0.03), list = []; for (let q = -8; q <= 8; q++) for (let r = -8; r <= 8; r++) { const x = Math.sqrt(3) * 0.94 * (q + r / 2), z = 1.5 * 0.94 * r; if (Math.hypot(x, z) < 9.4) list.push([x, z]); }
        const plates = new THREE.InstancedMesh(g, M.floor, list.length), m = new THREE.Matrix4(); list.forEach(([x, z], i) => plates.setMatrixAt(i, m.makeTranslation(x, -0.2 - ((i * 7) % 5) * 0.012, z))); plates.receiveShadow = !small; scene.add(plates); }
    const beams = put(new THREE.CylinderGeometry(9.6, 9.9, 0.3, 6), M.dark, scene, 0, -0.42, 0); beams.rotation.y = Math.PI / 6;

    /* Reactor */
    const reactor = new THREE.Group(); scene.add(reactor);
    put(hex(1.95, 0.22), M.base, reactor); put(hex(1.62, 0.16, 1.44), M.gold, reactor, 0, 0.24, 0); const coreRing = put(hex(1.36, 0.05, 1.26, 0), glow(TONE.gold, 2), reactor, 0, 0.3, 0); put(new THREE.CylinderGeometry(1.05, 1.2, 0.34, 6), M.dark, reactor, 0, 0.42, 0); put(new THREE.TorusGeometry(1.06, 0.04, 10, 60), M.gold, reactor, 0, 0.6, 0).rotation.x = Math.PI / 2;
    const rings = [1.72, 1.98].map((r, i) => { const g = new THREE.Group(); g.position.set(0, 1.95, -0.35); put(new THREE.TorusGeometry(r, i ? 0.035 : 0.06, 10, 90), i ? M.gold : M.frame, g); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; const lamp = put(new THREE.BoxGeometry(0.3, 0.1, 0.12), i ? M.frame : coreRing.material, g, Math.cos(a) * r, Math.sin(a) * r, 0); lamp.rotation.z = a + Math.PI / 2; } reactor.add(g); return g; });
    for (const s of [-1, 1]) { const pipe = new THREE.CatmullRomCurve3([V(s * 1.5, 0.3, -0.9), V(s * 1.75, 1.2, -0.8), V(s * 1.6, 2.4, -0.6), V(s * 1.1, 3.2, -0.45)]); put(new THREE.TubeGeometry(pipe, 40, 0.07, 10), M.frame, reactor); }
    /* The commander: no legs, he floats on his own light. A glass crown shows the mind that decides. */
    const add = THREE.AdditiveBlending, robot = new THREE.Group(); robot.position.set(0, 1.5, 0.1); robot.scale.setScalar(1.12); reactor.add(robot);
    const pearl = metal(0xdfe6fa, 0.2, { metalness: 0.55 }), navy = metal(0x1b2a5c, 0.26), eye = new THREE.MeshBasicMaterial({ color: 0x8df1ff, toneMapped: false }), heart = glow(TONE.gold, 2.4), ball = (r, m, parent, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = put(new THREE.SphereGeometry(r, small ? 24 : 44, small ? 16 : 30), m, parent, x, y, z); o.scale.set(sx, sy, sz); return o; };
    const lathe = (points, m, parent, y = 0) => put(new THREE.LatheGeometry(new THREE.SplineCurve(points.map(p => new THREE.Vector2(...p))).getPoints(40), small ? 32 : 56), m, parent, 0, y, 0);
    lathe([[0.02, -0.72], [0.12, -0.55], [0.24, -0.25], [0.31, 0], [0.44, 0.35], [0.56, 0.66], [0.5, 0.86], [0.24, 0.96], [0.15, 1.02]], pearl, robot).scale.z = 0.8;
    for (const [y, r] of [[-0.24, 0.25], [0, 0.325]]) { const o = put(new THREE.TorusGeometry(r, 0.022, 10, 48), M.gold, robot, 0, y, 0); o.rotation.x = Math.PI / 2; o.scale.y = 0.82; }
    const chest = hex(0.17, 0.05, 0, 0.015), plate = put(chest, heart, robot, 0, 0.56, 0.41); plate.rotation.x = Math.PI / 2 - 0.12; const trim = put(hex(0.235, 0.05, 0.19, 0.012), M.gold, robot, 0, 0.56, 0.4); trim.rotation.x = Math.PI / 2 - 0.12;
    put(new THREE.CylinderGeometry(0.1, 0.13, 0.16, 20), navy, robot, 0, 1.06, 0);
    const head = new THREE.Group(); head.position.set(0, 1.46, 0.02); robot.add(head);
    ball(0.42, pearl, head, 0, 0, 0, 1.06, 0.84, 0.94); ball(0.37, new THREE.MeshStandardMaterial({ color: 0x050a1c, roughness: 0.08, metalness: 0.6 }), head, 0, -0.015, 0.085, 1, 0.66, 0.92);
    const eyes = [-1, 1].map(x => { const e = put(new THREE.CapsuleGeometry(0.042, 0.07, 6, 16), eye, head, x * 0.135, 0.01, 0.415); e.rotation.set(-0.05, x * 0.3, 0); e.castShadow = false; return e; });
    for (const x of [-1, 1]) { const ear = put(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 6), M.gold, head, x * 0.445, 0, 0); ear.rotation.z = Math.PI / 2; const c = put(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 6), heart, head, x * 0.455, 0, 0); c.rotation.z = Math.PI / 2; }
    const crownBand = put(new THREE.TorusGeometry(0.33, 0.03, 12, 60), M.gold, head, 0, 0.23, -0.02); crownBand.rotation.x = Math.PI / 2;
    const mind = new THREE.Group(); mind.position.set(0, 0.42, -0.02); head.add(mind); const thought = glow(0xffb84a, 1), spark = [];
    const fold = (theta, phi, side) => { const x = Math.sin(phi) * Math.cos(theta), y = Math.cos(phi), z = Math.sin(phi) * Math.sin(theta), k = 1 + 0.06 * Math.sin(9 * z + 5 * Math.sin(5 * y + side)) + 0.045 * Math.sin(13 * y + 6 * Math.cos(4 * z)); return V((Math.abs(x) * 0.215 * k + 0.012) * side, y * 0.2 * k, z * 0.275 * k); };
    for (const side of [-1, 1]) { const U = small ? 44 : 84, W = small ? 30 : 56, pts = [], idx = []; for (let a = 0; a <= U; a++) for (let b = 0; b <= W; b++) pts.push(fold(-Math.PI / 2 + Math.PI * a / U, Math.PI * b / W, side)); for (let a = 0; a < U; a++) for (let b = 0; b < W; b++) { const n = a * (W + 1) + b, q = n + W + 1; idx.push(n, q, n + 1, q, q + 1, n + 1); } const g = new THREE.BufferGeometry().setFromPoints(pts); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, thought); mind.add(m); for (let i = 0; i < 60; i++) spark.push(fold(-Math.PI / 2 + Math.PI * ((i * 0.618) % 1), Math.acos(1 - 2 * (i + 0.5) / 60), side).multiplyScalar(1.07)); }
    thought.color.setHex(0x7a4a1c); thought.side = THREE.DoubleSide; thought.roughness = 0.4;
    const dot = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "#fff"); r.addColorStop(0.3, "rgba(255,255,255,.7)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    const points = (list, size, color, parent) => { const p = new THREE.Points(new THREE.BufferGeometry().setFromPoints(list), new THREE.PointsMaterial({ size, color, map: dot, transparent: true, depthWrite: false, blending: add, toneMapped: false })); parent.add(p); return p; };
    const nerves = points(spark, 0.05, 0xffe2a0, mind); const dome = ball(0.36, new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.2, depthWrite: false }), head, 0, 0.36, -0.02, 1, 0.92, 1.02); dome.castShadow = false;
    const arms = [-1, 1].map(x => { const arm = new THREE.Group(); arm.position.set(x * 0.56, 0.72, 0); robot.add(arm); ball(0.17, M.gold, arm, 0, 0, 0); const elbow = V(x * 0.34, -0.26, 0.16), wrist = V(x * 0.62, 0.12, 0.42); for (const [a, b, r] of [[V(0, 0, 0), elbow, 0.085], [elbow, wrist, 0.075]]) put(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, r, 18), pearl, arm); ball(0.1, navy, arm, elbow.x, elbow.y, elbow.z); ball(0.105, M.gold, arm, wrist.x, wrist.y, wrist.z);
        const dir = V(x * 0.35, 0.9, 0.3).normalize(); ball(0.1, pearl, arm, wrist.x + dir.x * 0.13, wrist.y + dir.y * 0.13, wrist.z + dir.z * 0.13, 1, 1, 0.6); for (let i = 0; i < 4; i++) { const f = put(new THREE.CapsuleGeometry(0.022, 0.1, 4, 10), pearl, arm, wrist.x + dir.x * 0.27 + (i - 1.5) * 0.055, wrist.y + dir.y * 0.27, wrist.z + dir.z * 0.27); f.rotation.z = -x * 0.25 - (i - 1.5) * 0.16; }
        const orb = new THREE.Group(); orb.position.copy(wrist).addScaledVector(dir, 0.62); arm.add(orb); const gem = put(new THREE.OctahedronGeometry(0.12, 0), glow(x < 0 ? TONE.gold : 0x4ad9f6, 2.2), orb); gem.castShadow = false; const ring = put(new THREE.TorusGeometry(0.2, 0.012, 8, 40), x < 0 ? M.gold : M.frame, orb); ring.rotation.x = 1.2; points([V(0, 0, 0)], 1.15, x < 0 ? 0xffc65a : 0x4ad9f6, orb); return { arm, orb }; });
    // Dust of light rising around him, and one arc of command to each cell.
    const DUST = small ? 90 : 220, dust = points(Array.from({ length: DUST }, () => V(0, 0, 0)), 0.17, 0xffd98a, reactor), seeds = Array.from({ length: DUST }, (_, i) => ({ a: i * 2.399, r: 0.85 + ((i * 0.618) % 1) * 1, y: (i * 0.377) % 1, s: 0.05 + ((i * 0.271) % 1) * 0.09 }));
    const drift = t => { const p = dust.geometry.attributes.position; seeds.forEach((d, i) => { const y = (d.y + t * d.s) % 1, a = d.a + y * 4 + t * 0.12, r = d.r * (1 - y * 0.45); p.setXYZ(i, Math.cos(a) * r, 0.5 + y * 3.9, Math.sin(a) * r); }); p.needsUpdate = true; }; drift(0); dust.frustumCulled = false;
    const beam = put(new THREE.ConeGeometry(0.75, 1.1, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0xffc65a, transparent: true, opacity: 0.16, blending: add, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), reactor, 0, 1.05, 0.1); beam.rotation.x = Math.PI; beam.castShadow = false;
    const pose = t => { robot.position.y = 1.62 + Math.sin(t * 1.1) * 0.06; head.rotation.set(Math.sin(t * 0.6) * 0.03, Math.sin(t * 0.42) * 0.2, 0); const blink = Math.max(0.12, Math.min(1, Math.abs((t % 4.6) - 4.4) * 9)); for (const e of eyes) e.scale.y = blink; arms.forEach(({ arm, orb }, i) => { arm.rotation.z = (i ? 1 : -1) * (Math.sin(t * 0.9 + i) * 0.05 + 0.03); orb.rotation.y = t * 0.9; }); thought.emissiveIntensity = 0.85 + Math.sin(t * 2.2) * 0.25; nerves.material.opacity = 0.65 + Math.sin(t * 3.1) * 0.35; heart.emissiveIntensity = 2.2 + Math.sin(t * 2.2) * 0.5; drift(t); }; pose(0);

    /* Cells: one shared frame, a different machine inside */
    const at = id => { const a = ANGLE[id] * Math.PI / 180; return V(Math.cos(a) * RING * (small ? 0.92 : 1.2), 0, -Math.sin(a) * RING * (small ? 1.05 : 0.95)); };
    function screenOf(parent, w, h, x, y, z) { const c = document.createElement("canvas"); c.width = 384; c.height = Math.round(384 * h / w); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; put(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.06), M.dark, parent, x, y, z - 0.04).rotation.x = -0.28; const p = put(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }), parent, x, y + 0.006, z + 0.005); p.rotation.x = -0.28; p.castShadow = false; return { c, t }; }
    const cells = {};
    for (const id of Object.keys(ANGLE)) {
        const g = new THREE.Group(); g.position.copy(at(id)); scene.add(g);
        put(hex(1.12, 0.2), M.base, g); put(hex(1.14, 0.1, 0.98), M.frame, g, 0, 0.22, 0); const lamp = glow(TONE.idle, 1.3); put(hex(0.95, 0.03, 0.87, 0), lamp, g, 0, 0.25, 0);
        for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3, back = Math.sin(a) > 0.2; put(new THREE.CylinderGeometry(0.045, 0.06, back ? 1.35 : 0.42, 8), M.frame, g, Math.cos(a) * 1.05, back ? 0.9 : 0.45, -Math.sin(a) * 1.05); }
        const pane = (a, h) => { const p = put(new THREE.PlaneGeometry(1.02, h), M.glass, g, Math.cos(a) * 0.92, 0.3 + h / 2, -Math.sin(a) * 0.92); p.rotation.y = a + Math.PI / 2; }; pane(Math.PI / 3, 1.2); pane(2 * Math.PI / 3, 1.2); pane(0, 0.3); pane(Math.PI, 0.3);
        const inner = new THREE.Group(); inner.position.y = 0.27; g.add(inner); const spin = [], screen = screenOf(inner, 1.12, 0.62, 0, 0.98, -0.6);
        if (id === "market") { const lens = put(new THREE.SphereGeometry(0.3, 32, 24), new THREE.MeshStandardMaterial({ color: 0x4d8bff, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55 }), inner, 0, 0.42, 0.1); put(new THREE.TorusGeometry(0.38, 0.035, 10, 40), M.frame, inner, 0, 0.42, 0.1).rotation.x = Math.PI / 2; put(new THREE.SphereGeometry(0.11, 20, 14), lamp, inner, 0, 0.42, 0.1); put(new THREE.CylinderGeometry(0.16, 0.26, 0.16, 6), M.dark, inner, 0, 0.08, 0.1); spin.push(lens); }
        if (id === "analysis") for (let i = 0; i < 4; i++) { const c = put(new THREE.BoxGeometry(0.34, 0.05, 0.3), M.dark, inner, i % 2 ? 0.24 : -0.24, 0.05, i < 2 ? -0.08 : 0.32); put(new THREE.BoxGeometry(0.2, 0.02, 0.16), lamp, c, 0, 0.035, 0); for (let k = 0; k < 4; k++) put(new THREE.BoxGeometry(0.02, 0.02, 0.36), M.gold, c, -0.12 + k * 0.08, -0.01, 0); }
        if (id === "liquidity") for (let i = 0; i < 3; i++) { const x = -0.38 + i * 0.38, h = [0.34, 0.5, 0.26][i]; put(new THREE.CylinderGeometry(0.12, 0.12, 0.56, 20, 1, true), M.glass, inner, x, 0.3, 0.2); put(new THREE.CylinderGeometry(0.085, 0.085, h, 18), lamp, inner, x, 0.03 + h / 2, 0.2); put(new THREE.TorusGeometry(0.125, 0.018, 8, 24), M.frame, inner, x, 0.58, 0.2).rotation.x = Math.PI / 2; }
        if (id === "strategy") { put(new THREE.BoxGeometry(0.96, 0.06, 0.56), M.dark, inner, 0, 0.26, 0.2); for (const x of [-0.4, 0.4]) put(new THREE.BoxGeometry(0.06, 0.24, 0.4), M.frame, inner, x, 0.12, 0.2); [[0x3fd893, 0.02], [0x6fa4ff, 0.2], [0xff6654, 0.38]].forEach(([c, z]) => put(new THREE.BoxGeometry(0.76, 0.02, 0.035), glow(c, 1.6), inner, 0, 0.3, z)); }
        if (id === "risk") { for (const x of [-0.42, 0.42]) put(new THREE.BoxGeometry(0.14, 0.72, 0.2), M.frame, inner, x, 0.36, 0.2); put(new THREE.BoxGeometry(1, 0.12, 0.22), M.frame, inner, 0, 0.74, 0.2); cells.doors = [-1, 1].map(s => { const d = put(new THREE.BoxGeometry(0.34, 0.62, 0.07), M.base, inner, s * 0.175, 0.34, 0.2); put(new THREE.BoxGeometry(0.04, 0.5, 0.08), lamp, d, -s * 0.13, 0, 0.01); d.userData.s = s; return d; }); }
        if (id === "ledger") { for (let i = 0; i < 4; i++) put(new THREE.BoxGeometry(0.72, 0.07, 0.42), i % 2 ? M.dark : M.frame, inner, 0, 0.05 + i * 0.1, 0.2); put(new THREE.BoxGeometry(0.5, 0.02, 0.05), lamp, inner, 0, 0.4, 0.38); }
        if (id === "monitor") { put(new THREE.CylinderGeometry(0.3, 0.36, 0.12, 6), M.dark, inner, 0, 0.06, 0.16); const dish = put(new THREE.TorusGeometry(0.3, 0.025, 8, 40), lamp, inner, 0, 0.36, 0.16), arm = put(new THREE.TorusGeometry(0.22, 0.02, 8, 36), M.gold, inner, 0, 0.36, 0.16); arm.rotation.x = 1.1; spin.push(dish, arm); }
        cells[id] = { g, lamp, screen, spin, light: null };
        if (!small) { const l = new THREE.PointLight(BLUE, 3, 3.2, 1.8); l.position.set(0, 1.1, 0.4); g.add(l); cells[id].light = l; }
    }
    // The front cell stays low so that it never hides the commander.
    cells.monitor.g.scale.setScalar(0.82);

    /* Channels */
    const spot = id => (id === "core" ? V(0, 0.16, 0) : at(id)), segments = ORDER.slice(1).map((to, i) => {
        const a = spot(ORDER[i]), b = spot(to), d = b.clone().sub(a).normalize(), p = a.clone().addScaledVector(d, ORDER[i] === "core" ? 1.85 : 0.98), q = b.clone().addScaledVector(d, to === "core" ? -1.85 : -0.98), mid = p.clone().lerp(q, 0.5); p.y = q.y = 0.12; mid.y = 0.12; if (ORDER[i] !== "core" && to !== "core") mid.multiplyScalar(1.07).setY(0.12);
        const curve = new THREE.CatmullRomCurve3([p, mid, q]); put(new THREE.TubeGeometry(curve, 30, 0.15, 12), M.glass, scene); for (const t of [0.04, 0.5, 0.96]) { const o = put(new THREE.TorusGeometry(0.16, 0.03, 8, 24), M.frame, scene); o.position.copy(curve.getPointAt(t)); o.quaternion.setFromUnitVectors(V(0, 0, 1), curve.getTangentAt(t)); }
        const lamp = glow(TONE.idle, 0.35); put(new THREE.TubeGeometry(curve, 30, 0.055, 10), lamp, scene).castShadow = false; return { curve, lamp };
    });
    const pulse = put(new THREE.SphereGeometry(0.17, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), scene); pulse.castShadow = false; const pulseLight = new THREE.PointLight(BLUE, 0, 3); pulse.add(pulseLight); pulse.visible = false;

    const commands = Object.keys(ANGLE).map(id => { const b = at(id).setY(0.75), curve = new THREE.QuadraticBezierCurve3(V(0, 3.1, 0.5), b.clone().multiplyScalar(0.55).setY(4), b), arc = put(new THREE.TubeGeometry(curve, 40, 0.022, 6), new THREE.MeshBasicMaterial({ color: 0xffcf73, transparent: true, opacity: 0, blending: add, depthWrite: false, toneMapped: false }), scene), head2 = points([V(0, 0, 0)], 0.7, 0xffe0a0, scene); arc.castShadow = false; arc.visible = head2.visible = false; return { curve, arc, tip: head2 }; });

    /* Real numbers on the cell screens */
    function paint(d, state) {
        const css = c => "#" + c.toString(16).padStart(6, "0"), coin = s => s.replace("-USDT", ""), n = v => Number(v.toPrecision(5)).toLocaleString("en-US"), c = d.completed, p = c?.proposal?.action === "buy" ? c.proposal : null, q = d.quotes[0], f = d.facts[0];
        const LINES = { market: q ? [coin(q.symbol), n(q.bid), new Date(q.time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })] : null, liquidity: f ? [coin(f.symbol), `$${Math.round(f.volume / 1e6)}M`, `${(f.spread * 100).toFixed(3)}%`] : null, strategy: p ? [`${coin(p.symbol)}  ${n(p.entry)}`, `↑ ${n(p.target)}`, `↓ ${n(p.stop)}`] : null, risk: c?.checks.length ? [`${c.checks.filter(x => x.pass).length} / ${c.checks.length}`, c.outcome === "accepted" ? "PASS" : "STOP"] : null, ledger: [`${d.open.length} OPEN`, `${d.account.closed} CLOSED`], monitor: [`$${n(Math.round(d.account.equity))}`, "PAPER"] };
        for (const id of Object.keys(ANGLE)) { const { c: k, t } = cells[id].screen, g = k.getContext("2d"), W = k.width, H = k.height, tone = css(TONE[state[id].tone]); g.fillStyle = "#07102b"; g.fillRect(0, 0, W, H); g.fillStyle = tone; g.fillRect(0, H - 9, W, 9);
            if (id === "analysis" && f?.candles) { const hi = Math.max(...f.candles.map(x => x[1])), lo = Math.min(...f.candles.map(x => x[2])), y = v => 18 + (hi - v) / (hi - lo || 1) * (H - 50); f.candles.forEach(([o, h, l, e], i) => { const x = 14 + i * (W - 28) / 24; g.fillStyle = e >= o ? "#3fd893" : "#ff7c6e"; g.fillRect(x + 5, y(h), 2, y(l) - y(h)); g.fillRect(x, y(Math.max(o, e)), 12, Math.max(2, Math.abs(y(o) - y(e)))); }); }
            else { const lines = LINES[id] ?? ["—"]; g.textAlign = "center"; g.textBaseline = "middle"; lines.forEach((text, i) => { g.fillStyle = i ? "#b9c9f2" : "#ffffff"; g.font = `700 ${lines.length > 2 ? 50 : 60}px system-ui, sans-serif`; g.fillText(text, W / 2, (H - 9) * (i + 0.5) / lines.length, W - 24); }); }
            t.needsUpdate = true; }
    }

    /* Signal, camera, loop */
    let state = null, route = null, routeKey = null, travel = 9, doors = 0, doorGoal = 0, order = 9, focus = null, clock = 0, before = 0, frame = 0, visible = false, needs = true;
    const HOME = { pos: small ? V(0, 19.5, 27) : V(0, 15.5, 22.5), look: V(0, 0.65, 0.1) }, cam = { pos: HOME.pos.clone(), look: HOME.look.clone() }, goal = { pos: HOME.pos.clone(), look: HOME.look.clone() }; let intro = reduce.matches ? 1 : 0;
    const tagOf = Object.fromEntries(ORDER.map(id => { const b = document.createElement("button"), i = document.createElement("i"); i.setAttribute("aria-hidden", "true"); b.type = "button"; b.tabIndex = -1; b.append(i, UI.NAMES[id]); b.onclick = () => UI.select(id); tags.append(b); return [id, b]; }));
    tags.setAttribute("aria-hidden", "true"); // the same cells are real buttons in the list under the room
    function light() {
        segments.forEach((s, i) => { const done = Math.min(travel, route.to), on = i < Math.floor(done + 0.001), color = i < 2 ? BLUE : i === 2 ? TONE.gold : route.tone === "pass" ? TONE.pass : route.tone === "stop" && i === route.to - 1 ? TONE.stop : TONE.gold; s.lamp.emissive.setHex(on ? color : TONE.idle); s.lamp.emissiveIntensity = on ? 1.7 : 0.35; });
        for (const id of Object.keys(ANGLE)) { const reached = ORDER.indexOf(id) <= travel, tone = TONE[reached ? state[id].tone : "idle"]; cells[id].lamp.emissive.setHex(tone); cells[id].lamp.emissiveIntensity = reached && state[id].tone !== "idle" ? 1.7 : 0.8; cells[id].light?.color.setHex(reached && state[id].tone !== "idle" ? tone : BLUE); }
        coreRing.material.emissive.setHex(TONE[state.core.tone === "wait" ? "wait" : "gold"]); doorGoal = route.to > 5 && travel >= 5 ? 1 : 0;
    }
    function resize() { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); const fit = Math.max(1, (small ? 0.98 : 1.5) / camera.aspect); HOME.pos.set(0, (small ? 15.5 : 12.7) * fit, (small ? 20 : 19.8) * fit); if (!focus) goal.pos.copy(HOME.pos); if (intro >= 1 && reduce.matches) cam.pos.copy(goal.pos); needs = true; wake(); }
    const world = new THREE.Vector3();
    function labels() { if (small) return; const w = stage.clientWidth, h = stage.clientHeight; for (const id of ORDER) { world.copy(id === "core" ? V(0, 4.85, 0) : at(id).setY(id === "monitor" ? -0.05 : 2.25)); if (id === "monitor") world.z += 1.2; world.project(camera); const b = tagOf[id], bw = b.offsetWidth / 2 + 6; b.style.transform = `translate(-50%,-50%) translate(${Math.min(w - bw, Math.max(bw, (world.x + 1) / 2 * w)).toFixed(1)}px,${Math.min(h - 22, Math.max(24, (1 - world.y) / 2 * h)).toFixed(1)}px)`; b.style.visibility = focus || intro < 0.75 ? "hidden" : "visible"; } }
    function draw(dt) {
        clock += dt; const ease = reduce.matches ? 1 : 1 - Math.exp(-dt * 2.6);
        if (intro < 1) { intro = Math.min(1, intro + dt / 5.5); const k = 1 - (1 - intro) ** 3; cam.pos.lerpVectors(V(-13, 7, 27), goal.pos, k); cam.look.lerpVectors(V(0, 2.4, 0), goal.look, k); for (const [i, id] of Object.keys(ANGLE).entries()) cells[id].g.position.y = -3 * (1 - Math.min(1, Math.max(0, intro * 2.6 - i * 0.16))) ** 2; }
        else { cam.pos.lerp(goal.pos, ease); cam.look.lerp(goal.look, ease); }
        camera.position.copy(cam.pos); camera.lookAt(cam.look);
        if (state) {
            if (travel < route.to) { const old = Math.floor(travel); travel = Math.min(route.to, travel + dt / 1.5); if (Math.floor(travel) !== old || travel === route.to) light(); const i = Math.min(segments.length - 1, Math.floor(travel)); if (travel < route.to) { pulse.visible = true; pulse.position.copy(segments[i].curve.getPointAt(travel - i)); pulse.position.y = 0.2; pulse.material.color.setHex(i < 2 ? 0x86aeff : i === 2 ? 0xffd98a : route.tone === "pass" ? 0x8ff5c4 : 0xffd98a); pulseLight.color.copy(pulse.material.color); pulseLight.intensity = 6; } else pulse.visible = false; }
            doors += (doorGoal - doors) * ease; for (const d of cells.doors) d.position.x = d.userData.s * (0.175 + doors * 0.3);
        }
        // Orders fly out once, when a new cycle really begins or its result arrives.
        if (order < 4) { order += dt; commands.forEach((c, i) => { const k = (order - i * 0.22) / 1.1, on = k > 0 && k < 2; c.arc.visible = on; c.tip.visible = k > 0 && k < 1; if (on) { c.arc.material.opacity = 0.75 * Math.min(1, k * 2) * Math.max(0, 1 - Math.max(0, k - 1)); c.tip.position.copy(c.curve.getPointAt(Math.min(1, Math.max(0, k)))); } }); }
        if (!reduce.matches) { rings[0].rotation.z = clock * 0.08; rings[1].rotation.z = -clock * 0.05; pose(clock); for (const id of Object.keys(ANGLE)) cells[id].spin.forEach((o, i) => { o.rotation.y = clock * (i ? -0.5 : 0.35); }); }
        renderer.render(scene, camera); labels();
    }
    function loop(now) { frame = 0; if (!visible || document.hidden) return; const dt = Math.min(0.05, (now - before) / 1000); if (now - before >= 30 || needs) { before = now; needs = false; draw(dt); } if (!reduce.matches) wake(); }
    function wake() { if (!frame && visible) frame = requestAnimationFrame(loop); }
    new ResizeObserver(resize).observe(stage); new IntersectionObserver(([e]) => { visible = e.isIntersecting; before = performance.now(); needs = true; wake(); }).observe(stage); document.addEventListener("visibilitychange", wake); reduce.addEventListener("change", () => { needs = true; wake(); });
    const ray = new THREE.Raycaster(), hit = e => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera); let best = null; for (const id of ORDER) { const g = id === "core" ? reactor : cells[id].g, h = ray.intersectObject(g, true)[0]; if (h && (!best || h.distance < best.d)) best = { id, d: h.distance }; } return best?.id; };
    canvas.addEventListener("click", e => { if (intro < 1) { intro = 0.999; return; } const id = hit(e); if (id) UI.select(id); });
    return {
        update(d, next, path) { state = next; route = path; if (path.key !== routeKey) { routeKey = path.key; travel = reduce.matches ? path.to : 0; if (!reduce.matches && /^(run|cycle)-/.test(path.key)) order = intro < 1 ? -3.5 : 0; } else travel = Math.min(travel, path.to); if (travel >= path.to) pulse.visible = false; for (const id of ORDER) { tagOf[id].dataset.tone = next[id].tone; tagOf[id].firstChild.textContent = { active: "◉", pass: "✓", wait: "◷", stop: "✕", idle: "○", gold: "✦" }[next[id].tone]; } paint(d, next); light(); needs = true; wake(); },
        focus(id) { focus = id; if (id) { const c = id === "core" ? V(0, 2.25, 0) : at(id).setY(0.85); goal.look.copy(c); goal.pos.copy(c).add(id === "core" ? V(0, 3.2, 12.6) : V(0, 4.6, 7.4)); } else { goal.look.copy(HOME.look); goal.pos.copy(HOME.pos); } if (reduce.matches) { cam.pos.copy(goal.pos); cam.look.copy(goal.look); } needs = true; wake(); },
        clear() { routeKey = null; focus = null; goal.pos.copy(HOME.pos); goal.look.copy(HOME.look); },
        settle() { intro = 1; order = 9; for (const c of commands) c.arc.visible = c.tip.visible = false; for (const id of Object.keys(ANGLE)) cells[id].g.position.y = 0; if (route) travel = route.to; cam.pos.copy(goal.pos); cam.look.copy(goal.look); if (state) { light(); doors = doorGoal; } pulse.visible = false; draw(0.03); }
    };
}
try {
    window.commandScene = build();
    const now = UI.state; if (now) window.commandScene.update(now.data, now.cells, now.path);
} catch (error) {
    console.warn("The 3D room is not available here:", error.message);
    canvas.hidden = true; const p = document.createElement("p"); p.className = "cr-none"; p.textContent = "المشهد الثلاثي الأبعاد غير متاح على هذا الجهاز. كل البيانات في البطاقات أدناه."; stage.append(p);
}
