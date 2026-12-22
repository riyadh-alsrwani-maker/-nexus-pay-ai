// The MIRACLE trading professor in 3D (three.js): a scholar whose glass crown shows a working brain.
// Six brain regions match the six readings of the engine; the board behind him draws the candles being read.
import * as THREE from "../owner/vendor/three.module.js";

const REGIONS = ["trend", "momentum", "structure", "volume", "volatility", "risk"];
const UP = 0xc4942b, DOWN = 0xb8402f;
const still = matchMedia("(prefers-reduced-motion: reduce)");

export const REGION_IDS = REGIONS;
export function buildProfessor() {
    const scene = new THREE.Group();
    const glow = new THREE.PointLight(0xffc56a, 5, 6); glow.position.set(0, 2.75, 0.7);

    const mat = (color, roughness = 0.7, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    const M = {
        skin: mat(0xb98055, 0.62), robe: mat(0x2f2118, 0.86, 0, { side: THREE.DoubleSide }), fold: mat(0x231811, 0.9), gold: mat(0xd6aa55, 0.3, 0.85), silk: mat(0xe9dcc4, 0.55),
        beard: mat(0xd9d2c7, 0.95), dark: mat(0x17100b, 0.35), white: mat(0xf8f3ea, 0.25), iris: mat(0x4a2c17, 0.25), lip: mat(0x8c4a39, 0.7)
    };
    const mesh = (geometry, material, parent, x = 0, y = 0, z = 0) => {
        const item = new THREE.Mesh(geometry, material); item.position.set(x, y, z); parent.add(item); return item;
    };
    const ball = (r, material, parent, x, y, z, sx = 1, sy = 1, sz = 1) => {
        const item = mesh(new THREE.SphereGeometry(r, 40, 28), material, parent, x, y, z); item.scale.set(sx, sy, sz); return item;
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const tube = (points, r, material, parent, segments = 40) =>
        mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, r, 12), material, parent);

    /* Professor */
    const man = new THREE.Group(); scene.add(man); man.add(glow);
    const profile = [[0.98, -0.75], [0.93, -0.3], [0.86, 0.15], [0.83, 0.55], [0.8, 0.82], [0.68, 1.02], [0.46, 1.15], [0.25, 1.22], [0.21, 1.3]].map(p => new THREE.Vector2(...p));
    const robe = mesh(new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(50), 72), M.robe, man); robe.scale.z = 0.66;
    // V-shaped inner shirt and academic stole
    const front = (x, y) => {
        const p = profile; let r = 0.21;
        for (let i = 1; i < p.length; i++) if (y >= p[i - 1].y && y <= p[i].y) r = p[i - 1].x + (p[i].x - p[i - 1].x) * (y - p[i - 1].y) / (p[i].y - p[i - 1].y);
        return Math.sqrt(Math.max(0, r * r - x * x)) * 0.66;
    };
    function panel(left, right, from, to, material, lift) {
        const rows = 30, cols = 6, position = [], index = [];
        for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
            const y = from + (to - from) * i / rows, a = left(y), b = right(y), x = a + (b - a) * j / cols;
            position.push(x, y, front(x, y) + lift);
            if (i && j) { const n = i * (cols + 1) + j; index.push(n - cols - 2, n - cols - 1, n - 1, n - cols - 1, n, n - 1); }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); g.setIndex(index); g.computeVertexNormals();
        const m = material.clone(); m.side = THREE.DoubleSide;
        return mesh(g, m, man);
    }
    panel(y => -0.02 - Math.max(0, y - 0.55) * 0.26, y => 0.02 + Math.max(0, y - 0.55) * 0.26, 0.55, 1.2, M.silk, 0.012);
    for (const side of [-1, 1]) {
        const inner = y => side * (0.06 + Math.max(0, y - 0.5) * 0.2), outer = y => side * (0.25 + Math.max(0, y - 0.9) * 0.05);
        panel(inner, outer, -0.75, 1.17, mat(0x7c2f22, 0.6), 0.02);
        panel(outer, y => outer(y) + side * 0.02, -0.75, 1.17, M.gold, 0.024);
        panel(y => inner(y) - side * 0.018, inner, -0.75, 1.17, M.gold, 0.024);
    }
    mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.3, 32), M.skin, man, 0, 1.32, 0);

    /* Head */
    const head = new THREE.Group(); head.position.set(0, 1.78, 0.02); man.add(head);
    ball(0.4, M.skin, head, 0, 0, 0, 0.92, 1.03, 0.95);
    for (const side of [-1, 1]) {
        ball(0.085, M.skin, head, side * 0.375, -0.02, -0.02, 0.5, 1.1, 0.8);
        ball(0.17, M.beard, head, side * 0.29, 0.02, -0.12, 0.6, 1.25, 1);
        ball(0.12, M.beard, head, side * 0.3, -0.18, 0.08, 0.55, 1.2, 1);
    }
    ball(0.33, M.beard, head, 0, -0.04, -0.13, 1.08, 1, 0.92);
    ball(0.052, M.skin, head, 0, -0.045, 0.4, 0.95, 1, 1); ball(0.034, M.skin, head, 0, 0.03, 0.375, 0.8, 2, 1);
    // Beard: overlapping locks that follow the jaw
    for (let i = 0; i < 46; i++) {
        const t = (i % 23) / 22 * 2 - 1, row = i < 23 ? 0 : 1, a = t * 1.35;
        const lock = ball(0.07, M.beard, head, Math.sin(a) * (0.32 - row * 0.07), -0.235 - Math.cos(a) * (0.05 + row * 0.1), Math.cos(a) * (0.31 - row * 0.03) - 0.015, 0.95, 1.55, 0.7);
        lock.rotation.z = a * 0.35;
    }
    for (const side of [-1, 1]) { const m = ball(0.085, M.beard, head, side * 0.075, -0.125, 0.365, 1.05, 0.42, 0.55); m.rotation.z = -side * 0.28; }
    const mouth = ball(0.055, M.lip, head, 0, -0.178, 0.36, 1.05, 0.24, 0.5);
    const lids = [], pupils = [], brows = [];
    for (const side of [-1, 1]) {
        const eye = new THREE.Group(); eye.position.set(side * 0.145, 0.055, 0.315); head.add(eye);
        ball(0.062, M.white, eye, 0, 0, 0, 1.1, 0.82, 0.7);
        const pupil = new THREE.Group(); eye.add(pupil); pupils.push(pupil);
        ball(0.03, M.iris, pupil, 0, 0, 0.032, 1, 1, 0.5); ball(0.016, M.dark, pupil, 0, 0, 0.044, 1, 1, 0.4); ball(0.007, new THREE.MeshBasicMaterial({ color: 0xffffff }), pupil, 0.01, 0.012, 0.051);
        const lid = ball(0.069, M.skin, eye, 0, 0.05, 0, 1.12, 0.5, 0.78); lids.push(lid);
        mesh(new THREE.TorusGeometry(0.105, 0.0095, 12, 48), M.gold, head, side * 0.145, 0.05, 0.405);
        tube([V(side * 0.25, 0.06, 0.4), V(side * 0.34, 0.06, 0.28), V(side * 0.385, 0.03, 0)], 0.008, M.gold, head);
        const brow = ball(0.06, M.beard, head, side * 0.15, 0.175, 0.352, 1.35, 0.3, 0.5); brow.rotation.z = -side * 0.12; brows.push(brow);
    }
    tube([V(-0.045, 0.07, 0.41), V(0, 0.085, 0.425), V(0.045, 0.07, 0.41)], 0.008, M.gold, head, 12);

    /* Brain under the glass crown */
    const crown = new THREE.Group(); crown.position.set(0, 0.36, -0.03); head.add(crown);
    const glass = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
        vertexShader: "varying vec3 n; varying vec3 v; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); n = normalize(normalMatrix*normal); v = normalize(-p.xyz); gl_Position = projectionMatrix*p; }",
        fragmentShader: "varying vec3 n; varying vec3 v; void main(){ float f = pow(1.-abs(dot(n,v)),2.2); float s = pow(max(0.,dot(reflect(-v,n),normalize(vec3(.4,.8,.6)))),40.); gl_FragColor = vec4(mix(vec3(.95,.72,.4),vec3(1.,.95,.85),f), .05+f*.55+s*.7); }" });
    mesh(new THREE.SphereGeometry(0.5, 56, 40), glass, crown, 0, 0.08, 0).scale.set(1, 0.88, 1);
    const band = mesh(new THREE.TorusGeometry(0.372, 0.024, 16, 72), M.gold, head, 0, 0.235, -0.015); band.rotation.x = Math.PI / 2; band.scale.y = 0.99;

    // Two folded hemispheres give the brain its body; neurons sit on that surface.
    const surface = (theta, phi, side) => {
        const x = Math.sin(phi) * Math.cos(theta), y = Math.cos(phi), z = Math.sin(phi) * Math.sin(theta);
        const fold = 1 + 0.055 * Math.sin(9 * z + 5 * Math.sin(5 * y + side)) + 0.04 * Math.sin(13 * y + 6 * Math.cos(4 * z));
        return V((Math.abs(x) * 0.29 * fold + 0.014) * side, y * 0.265 * fold, z * 0.39 * fold);
    };
    const brain = new THREE.Group(); brain.position.y = 0.09; crown.add(brain);
    const regionOf = p => (p.x < 0 ? 0 : 3) + (p.z > 0.12 ? 0 : p.z > -0.12 ? 1 : 2);
    const lobeMaterials = REGIONS.map(() => mat(0xa8683f, 0.5, 0, { emissive: 0xffa94a, emissiveIntensity: 0.12, side: THREE.DoubleSide }));
    for (const side of [-1, 1]) {
        const U = 90, W = 60, points = [], faces = REGIONS.map(() => []);
        for (let i = 0; i <= U; i++) for (let j = 0; j <= W; j++) points.push(surface(-Math.PI / 2 + Math.PI * i / U, Math.PI * j / W, side));
        const at = (i, j) => i * (W + 1) + j;
        for (let i = 0; i < U; i++) for (let j = 0; j < W; j++) {
            const quad = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
            faces[regionOf(points[at(i, j)])].push(...quad);
        }
        const g = new THREE.BufferGeometry().setFromPoints(points);
        g.setIndex(faces.flat()); g.computeVertexNormals();
        let start = 0; faces.forEach((f, i) => { if (f.length) g.addGroup(start, f.length, i); start += f.length; });
        brain.add(new THREE.Mesh(g, lobeMaterials));
    }
    const dot = (() => {
        const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
        const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.3, "rgba(255,220,150,.8)"); grad.addColorStop(1, "rgba(255,190,90,0)");
        g.fillStyle = grad; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
    })();
    const neurons = [];
    for (let i = 0; i < 190; i++) {
        const p = surface(-Math.PI / 2 + Math.PI * ((i * 0.618) % 1), Math.acos(1 - 2 * ((i + 0.5) / 190)), i % 2 ? 1 : -1).multiplyScalar(1.06);
        neurons.push({ p, region: regionOf(p), phase: (i * 1.7) % 6.28 });
    }
    const neuronGeometry = new THREE.BufferGeometry().setFromPoints(neurons.map(n => n.p));
    const neuronColor = new Float32Array(neurons.length * 3);
    neuronGeometry.setAttribute("color", new THREE.BufferAttribute(neuronColor, 3));
    brain.add(new THREE.Points(neuronGeometry, new THREE.PointsMaterial({ size: 0.055, map: dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    const links = [];
    neurons.forEach((a, i) => neurons.slice(i + 1).forEach(b => { if (a.p.distanceTo(b.p) < 0.095) links.push(a.p, b.p); }));
    brain.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(links), new THREE.LineBasicMaterial({ color: 0xffcf85, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false })));

    /* Arms: one holds the pointer, the other rests on a book */
    const sleeve = (from, bend, to, parent) => {
        const curve = new THREE.CatmullRomCurve3([from, bend, to]);
        const g = new THREE.TubeGeometry(curve, 36, 0.17, 24), p = g.attributes.position;
        for (let i = 0; i <= 36; i++) { const c = curve.getPointAt(i / 36), k = 1.05 - 0.28 * Math.sin(Math.PI * i / 36 * 0.75) + (i > 30 ? (i - 30) * 0.03 : 0);
            for (let j = 0; j <= 24; j++) { const n = i * 25 + j; p.setXYZ(n, c.x + (p.getX(n) - c.x) * k, c.y + (p.getY(n) - c.y) * k, c.z + (p.getZ(n) - c.z) * k); } }
        g.computeVertexNormals(); mesh(g, M.robe, parent);
        const cuff = mesh(new THREE.TorusGeometry(0.175, 0.02, 12, 40), M.gold, parent, to.x, to.y, to.z);
        cuff.quaternion.setFromUnitVectors(V(0, 0, 1), curve.getTangentAt(1));
        return curve.getTangentAt(1);
    };
    const hand = (parent, at, along, curl) => {
        const g = new THREE.Group(); g.position.copy(at); g.quaternion.setFromUnitVectors(V(0, 1, 0), along); parent.add(g);
        ball(0.09, M.skin, g, 0, 0.08, 0, 0.95, 1.15, 0.6);
        for (let i = 0; i < 4; i++) { const f = mesh(new THREE.CapsuleGeometry(0.021, 0.1, 6, 12), M.skin, g, -0.057 + i * 0.038, 0.19 - Math.abs(i - 1.5) * 0.012, curl * 0.035); f.rotation.x = curl * 0.75; }
        const thumb = mesh(new THREE.CapsuleGeometry(0.024, 0.08, 6, 12), M.skin, g, 0.09, 0.1, 0.02); thumb.rotation.z = -0.7;
        return g;
    };
    const pointing = new THREE.Group(); pointing.position.set(0.66, 0.92, 0); man.add(pointing);
    const wrist = V(0.55, 0.12, 0.42);
    const along = sleeve(V(0, 0, 0), V(0.34, -0.32, 0.2), wrist, pointing);
    const right = hand(pointing, wrist, along, 1);
    const stick = mesh(new THREE.CylinderGeometry(0.008, 0.016, 0.85, 12), M.gold, right, 0.02, 0.42, 0.07); stick.rotation.x = -0.12;
    const tip = ball(0.026, new THREE.MeshBasicMaterial({ color: 0xffe2a8 }), right, 0.02, 0.845, 0.018);
    const resting = new THREE.Group(); man.add(resting);
    const hold = V(-0.3, 0.28, 0.68);
    sleeve(V(-0.66, 0.9, 0), V(-0.86, 0.36, 0.26), hold, resting);
    hand(resting, V(-0.26, 0.3, 0.71), V(0.8, 0.25, 0.15).normalize(), 0.4);
    const book = new THREE.Group(); book.position.set(-0.13, 0.28, 0.79); book.rotation.set(-0.12, 0.12, -0.1); resting.add(book);
    mesh(new THREE.BoxGeometry(0.5, 0.62, 0.03), mat(0x7c2f22, 0.55), book, 0, 0, 0.055); mesh(new THREE.BoxGeometry(0.5, 0.62, 0.03), mat(0x7c2f22, 0.55), book, 0, 0, -0.055);
    mesh(new THREE.BoxGeometry(0.47, 0.59, 0.09), M.silk, book, 0.01, 0, 0);
    [0.12, 0.2, 0.09, 0.26].forEach((h, i) => mesh(new THREE.BoxGeometry(0.035, h, 0.012), M.gold, book, -0.11 + i * 0.075, -0.1 + h / 2 + (i % 2) * 0.03, 0.074));

    /* Board with solid candles */
    const board = new THREE.Group(); scene.add(board);
    const BW = 3.3, BH = 1.9;
    mesh(new THREE.BoxGeometry(BW + 0.24, BH + 0.24, 0.07), mat(0x5a3d26, 0.5), board, 0, 0, -0.1);
    mesh(new THREE.BoxGeometry(BW + 0.1, BH + 0.1, 0.05), mat(0x1c140e, 0.92), board, 0, 0, -0.07);
    for (let i = 1; i < 5; i++) mesh(new THREE.PlaneGeometry(BW - 0.1, 0.005), new THREE.MeshBasicMaterial({ color: 0x5b4836 }), board, 0, -BH / 2 + BH * i / 5, -0.04);
    const COUNT = 38;
    const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat(0xffffff, 0.42, 0.15), COUNT);
    const wicks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat(0xffffff, 0.6), COUNT);
    bodies.frustumCulled = wicks.frustumCulled = false; board.add(bodies, wicks);
    const average = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xf4e6cc })); board.add(average);
    let target = [], shown = [];
    const dummy = new THREE.Object3D(), color = new THREE.Color();
    function drawCandles() {
        shown.forEach((c, i) => {
            const x = -BW / 2 + 0.13 + i * (BW - 0.26) / (COUNT - 1);
            color.setHex(c.up ? UP : DOWN);
            dummy.position.set(x, (c.o + c.c) / 2, 0.03); dummy.scale.set(0.055, Math.max(0.012, Math.abs(c.c - c.o)), 0.1); dummy.updateMatrix(); bodies.setMatrixAt(i, dummy.matrix); bodies.setColorAt(i, color);
            dummy.position.set(x, (c.h + c.l) / 2, 0.03); dummy.scale.set(0.011, c.h - c.l, 0.011); dummy.updateMatrix(); wicks.setMatrixAt(i, dummy.matrix); wicks.setColorAt(i, color);
        });
        for (const m of [bodies, wicks]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    }
    function setCandles(candles, ema) {
        const list = candles.slice(-COUNT), line = ema.slice(-COUNT);
        const hi = Math.max(...list.map(c => c.high)), lo = Math.min(...list.map(c => c.low));
        const y = v => ((v - lo) / (hi - lo || 1) - 0.5) * (BH - 0.24);
        target = list.map(c => ({ o: y(c.open), c: y(c.close), h: y(c.high), l: y(c.low), up: c.close >= c.open }));
        if (shown.length !== target.length) shown = target.map(c => ({ o: 0, c: 0, h: 0.01, l: 0, up: c.up }));
        const points = line.map((v, i) => (v === null ? null : V(-BW / 2 + 0.13 + i * (BW - 0.26) / (COUNT - 1), Math.max(-BH / 2, Math.min(BH / 2, y(v))), 0.1))).filter(Boolean);
        average.geometry.dispose();
        average.geometry = points.length > 2 ? new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 120, 0.011, 6) : new THREE.BufferGeometry();
        if (still.matches) { shown = target.map(c => ({ ...c })); drawCandles(); }
    }

    let selected = 0, speaking = false, clock = 0;
    const strength = REGIONS.map(() => 0.4), look = { x: 0, y: 0, tx: 0, ty: 0 };

    function draw(dt) {
        clock += dt;
        const t = clock, ease = 1 - Math.exp(-dt * 5);
        look.x += (look.tx - look.x) * ease; look.y += (look.ty - look.y) * ease;
        head.rotation.set(look.y * 0.16 + (speaking ? Math.sin(t * 2.3) * 0.025 : 0), 0.13 + look.x * 0.42 + Math.sin(t * 0.5) * 0.03, Math.sin(t * 0.7) * 0.015);
        for (const p of pupils) p.position.set(look.x * 0.016, -look.y * 0.01, 0);
        const blink = Math.max(0, 1 - Math.abs((t % 4.3) - 4.1) * 12);
        for (const lid of lids) { lid.position.y = 0.05 - blink * 0.045; lid.scale.y = 0.5 + blink * 0.4; }
        for (const brow of brows) brow.position.y = 0.175 + (speaking ? Math.max(0, Math.sin(t * 1.7)) * 0.018 : 0);
        mouth.scale.y = speaking ? 0.24 + Math.abs(Math.sin(t * 9) * Math.sin(t * 3.7)) * 0.55 : 0.24;
        robe.scale.x = 1 + Math.sin(t * 1.3) * 0.004;
        pointing.rotation.set(Math.sin(t * 0.9) * 0.02, 0, Math.sin(t * 0.8) * 0.035 + (speaking ? Math.sin(t * 2.1) * 0.05 : 0));
        glow.intensity = 5 + Math.sin(t * 2) * 0.7;
        lobeMaterials.forEach((m, i) => {
            const goal = i === selected ? 1.15 + Math.sin(t * 3) * 0.2 : 0.08 + strength[i] * 0.22;
            m.emissiveIntensity += (goal - m.emissiveIntensity) * (dt ? ease : 1);
        });
        neurons.forEach((n, i) => {
            const pulse = 0.5 + 0.5 * Math.sin(t * (1.5 + strength[n.region] * 2.5) - n.p.z * 9 + n.phase * 0.35), power = (n.region === selected ? 1 : 0.42) * (0.35 + pulse * 0.75);
            neuronColor.set([power, power * 0.82, power * 0.5], i * 3);
        });
        neuronGeometry.attributes.color.needsUpdate = true;
        shown.forEach((c, i) => { for (const k of "ochl") c[k] += (target[i][k] - c[k]) * Math.min(1, ease * (0.6 + i / COUNT)); c.up = target[i].up; });
        if (shown.length) drawCandles();
        tip.scale.setScalar(1 + Math.sin(t * 4) * 0.15);
    }
    const forward = new THREE.Vector3();
    return {
        group: scene, man, head, board, update: draw,
        lookAt(point) { head.parent.getWorldPosition(forward); look.tx = Math.max(-1, Math.min(1, (point.x - forward.x) / 5)); look.ty = 0; },
        regionAt(ray) { const hit = ray.intersectObjects(brain.children.filter(c => c.isMesh))[0]; return hit ? REGIONS[regionOf(brain.worldToLocal(hit.point.clone()))] : null; },
        setCandles,
        select(id) { selected = REGIONS.indexOf(id); },
        setStrength(lobes) { lobes.forEach(l => { const i = REGIONS.indexOf(l.id); if (i >= 0) strength[i] = Math.min(1, Math.abs(l.score) / 100); }); },
        speak(on) { speaking = on; }
    };
}
