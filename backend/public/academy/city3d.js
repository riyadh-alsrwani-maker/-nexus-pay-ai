// MIRACLE agent city (three.js): one tower for each agent, and the room's own tower in the middle.
// Height counts the ideas that reached the agent today; the light shows the agent's latest decision from the desk engine. The towers are original designs, not copies of real buildings.
import * as THREE from "../owner/vendor/three.module.js";

const { t } = window.AcademyText;
export const SIGNALS = { idle: [0xbfae9f, t("ينتظر دوره")], work: [0xfff0d2, t("يعمل الآن")], go: [0xffc24a, t("اجتاز")], part: [0xff8a3c, t("دليل ناقص")], stop: [0xff3b36, t("منع")], calm: [0x9d8a94, t("لا جديد")] };
const FLOOR_H = 0.15, MIN = 26, MAX = 74;
const ease = x => x * x * (3 - 2 * x), TAU = Math.PI * 2;
// Each design says, for a share of the height, how wide a floor is, how far it has turned and how far it has slid.
const GULF = [
    { sides: 6, at: h => ({ w: 1.05 - Math.floor(h * 7) * 0.125, turn: Math.floor(h * 7) * 0.35 }), needle: 3.4 },
    { sides: 4, at: h => ({ w: 0.86 - h * 0.2, turn: h * 1.9 }), needle: 0.8 },
    { sides: 40, at: h => ({ w: 0.6 + 0.3 * Math.pow(2 * h - 1.05, 2) }), needle: 1.6 },
    { sides: 4, at: h => ({ w: 0.78, x: [0, 0.22, -0.18, 0.14][Math.floor(h * 7) % 4], z: [0.1, -0.16, 0.18, 0][Math.floor(h * 7) % 4] }), needle: 1.2 },
    { sides: 3, at: h => ({ w: 1.1 * (1 - h * 0.68), turn: h * 0.7 }), needle: 2.4 },
    { sides: 8, at: h => ({ w: 0.86 - Math.abs(Math.sin(h * Math.PI * 3)) * 0.14 - h * 0.16, turn: h * 0.9 }), needle: 1.8 }
];
const NORTH = [
    { sides: 4, at: h => ({ w: 1.22 - h * 0.34, turn: h * 2.5 }) },
    { sides: 4, at: h => (h < 0.62 ? { w: 1.3 } : { w: 0.95, x: 0.22, z: -0.22 }) },
    { sides: 5, at: h => ({ w: 1.18 - Math.pow(Math.max(0, h - 0.55), 1.3) * 1.5, turn: h * 0.35 }) },
    { sides: 40, at: h => ({ w: 1.22 * Math.sqrt(1 - Math.pow(h * 0.9, 3)) }), needle: 0.9 },
    { sides: 4, at: h => ({ w: 1.12, turn: Math.floor(h * 4) * 0.13, x: Math.floor(h * 4) * 0.09 }) },
    { sides: 6, at: h => ({ w: 1.2 - h * 0.2 - (h > 0.8 ? (h - 0.8) * 2.2 : 0), turn: 0.2 }), needle: 1.1 }
];
// Two moods: slender gold towers over an open bay, or a tight cluster of heavy facets in light snow.
const STYLES = {
    gulf: { designs: GULF, ring: 8.4, sky: [[0, "#0d0705"], [0.36, "#1f110b"], [0.46, "#5a2e18"], [0.5, "#b8602e"], [0.53, "#2a160c"], [1, "#140b07"]], fog: 0x2a160c, around: 1, blocks: 0xb08a68, gain: 0xffc766, loss: 0xe0553a, sun: 0xff9a5a, tall: 1.08,
        metals: [0xc9a06a, 0xb98a5e, 0x9c6b4a, 0xd8bd92, 0xa8785a, 0xc4a480], centre: 0xe3c48c },
    north: { designs: NORTH, ring: 6.9, sky: [[0, "#0b0809"], [0.34, "#171113"], [0.44, "#33262a"], [0.485, "#6e5250"], [0.5, "#b08a78"], [0.52, "#2b2122"], [1, "#120d0e"]], fog: 0x2b2122, around: 1.6, blocks: 0x8d8284, gain: 0xffe0ae, loss: 0xd8495a, sun: 0xffd0b4, tall: 1,
        // Pearl, graphite, rose bronze, champagne, garnet glass and taupe: one metal for each tower, one accent for the light.
        metals: [0xb9aaa4, 0x6f6568, 0xa87c6c, 0xc9b492, 0x7c4a50, 0x978784], centre: 0xe6d3b4 }
};
STYLES.north.towers = [...NORTH, GULF[2], GULF[5], GULF[3]]; STYLES.gulf.towers = [...GULF, NORTH[0], NORTH[3], NORTH[5]];
const CENTRE = { sides: 5, name: "MIRACLE", at: h => ({ w: 1.5 - ease(h) * 0.85, turn: h * 2.5 }), needle: 2.2 };

export function buildCity(renderer, agents) {
    let style = STYLES.north;
    const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0x2a160c, 26, 74);
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200), dummy = new THREE.Object3D(), tint = new THREE.Color();
    // Soft studio light for the metal and glass to reflect
    {
        const box = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer); box.background = new THREE.Color(0x1a1314);
        for (const [x, y, z, w, h, c, k] of [[0, 9, 0, 9, 9, 0xfff0e0, 1.6], [-9, 2, -3, 5, 9, 0xffc9a8, 3], [9, 3, 3, 4, 9, 0xffe6cc, 2], [0, 1, 10, 12, 2.4, 0xe6b8a0, 1.6]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); box.add(m); }
        scene.environment = pm.fromScene(box, 0.03).texture; scene.environmentIntensity = 0.75; pm.dispose();
    }
    const texture = (w, h, paint) => { const c = document.createElement("canvas"); c.width = w; c.height = h; paint(c.getContext("2d"), w, h); const m = new THREE.CanvasTexture(c); m.colorSpace = THREE.SRGBColorSpace; m.anisotropy = 4; return m; };
    let seed = 7; const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const add = (g, m, x = 0, y = 0, z = 0, parent = scene) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); parent.add(o); return o; };
    const glowMap = texture(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "#fff"); r.addColorStop(0.3, "rgba(255,255,255,.5)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    const halo = (color, size, x, y, z, opacity = 0.6, parent = scene) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.scale.setScalar(size); s.position.set(x, y, z); parent.add(s); return s; };

    /* Dusk */
    const skies = Object.fromEntries(Object.entries(STYLES).map(([id, k]) => [id, texture(16, 512, (g, w, h) => { const r = g.createLinearGradient(0, 0, 0, h); for (const [p, c] of k.sky) r.addColorStop(p, c); g.fillStyle = r; g.fillRect(0, 0, w, h); })]));
    const dome = add(new THREE.SphereGeometry(95, 40, 24), new THREE.MeshBasicMaterial({ map: skies.gulf, side: THREE.BackSide, fog: false, toneMapped: false }));
    const stars = new Float32Array(900); for (let i = 0; i < 300; i++) { const a = random() * TAU, e = 0.25 + random() * 1.1; stars.set([Math.cos(a) * Math.cos(e) * 88, Math.sin(e) * 88, Math.sin(a) * Math.cos(e) * 88], i * 3); }
    scene.add(new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(stars, 3)), new THREE.PointsMaterial({ color: 0xffe2b8, size: 0.28, transparent: true, opacity: 0.75, fog: false })));
    scene.add(new THREE.HemisphereLight(0xffd9ae, 0x2a160c, 1.1));
    const sun = new THREE.DirectionalLight(0xff9a5a, 2.4); sun.position.set(-20, 9, -18); const fill = new THREE.DirectionalLight(0xffe2b8, 1.3); fill.position.set(12, 16, 20); scene.add(sun, fill);

    /* Plaza: nine equal rays, rings and an avenue to every tower */
    const plaza = texture(1024, 1024, (g, w) => {
        g.fillStyle = "#1b100a"; g.fillRect(0, 0, w, w); g.translate(w / 2, w / 2);
        for (let r = 60; r < 720; r += 38) { g.strokeStyle = r % 114 < 38 ? "rgba(255,196,110,.5)" : "rgba(214,160,90,.14)"; g.lineWidth = r % 114 < 38 ? 3 : 1; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
        for (let i = 0; i < 72; i++) { g.rotate(TAU / 72); g.strokeStyle = i % 8 ? "rgba(214,160,90,.1)" : "rgba(255,206,130,.65)"; g.lineWidth = i % 8 ? 1 : 5; g.beginPath(); g.moveTo(80, 0); g.lineTo(720, 0); g.stroke(); }
    });
    const ground = add(new THREE.CircleGeometry(80, 96), new THREE.MeshStandardMaterial({ color: 0x1b100a, roughness: 0.9 })); ground.rotation.x = -Math.PI / 2;
    const disc = add(new THREE.CircleGeometry(13, 128), new THREE.MeshStandardMaterial({ map: plaza, roughness: 0.85, metalness: 0, emissive: 0xffffff, emissiveMap: plaza, emissiveIntensity: 0.55 }), 0, 0.02, 0); disc.rotation.x = -Math.PI / 2;

    const windows = texture(128, 128, (g, w) => { g.fillStyle = "#140b06"; g.fillRect(0, 0, w, w); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (random() < 0.36) { g.fillStyle = ["#ffd58a", "#f2a65a", "#8a5a34", "#ffe9c4"][Math.floor(random() * 4)]; g.fillRect(x * 8 + 2, y * 8 + 2, 4, 4); } });
    windows.wrapS = windows.wrapT = THREE.RepeatWrapping;
    // The rest of the city, in rings, low enough to leave the skyline to the towers
    const around = new THREE.Group(), blocks = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.25, emissive: 0xffffff, emissiveMap: windows, emissiveIntensity: 0.4 }); scene.add(around);
    {
        const N = 420, box = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), blocks, N); let n = 0;
        for (let ring = 0; n < N; ring++) { const R = 16.5 + ring * 3.3, count = Math.floor(TAU * R / 3.3); for (let i = 0; i < count && n < N; i++) { const a = i / count * TAU; dummy.position.set(Math.cos(a) * R, 0, Math.sin(a) * R); dummy.rotation.set(0, -a, 0); dummy.scale.set(1.5 + random() * 0.8, 0.8 + random() * random() * (2.2 + ring * 0.55), 1.5 + random() * 0.8); dummy.updateMatrix(); box.setMatrixAt(n, dummy.matrix); box.setColorAt(n++, tint.setScalar(0.22 + random() * 0.3)); } }
        around.add(box);
    }
    // Cars: two lanes round the plaza and one along every avenue
    const CARS = 150, cars = Array.from({ length: CARS }, (_, i) => (i < 90 ? { ring: i % 2 ? 13.7 : 14.3, dir: i % 2 ? 1 : -1, p: random() * TAU, v: 0.05 + random() * 0.035 } : { ray: i % 9, dir: i % 2 ? 1 : -1, p: random(), v: 0.07 + random() * 0.05 }));
    const carPlaces = new THREE.BufferAttribute(new Float32Array(CARS * 3), 3), carColours = new Float32Array(CARS * 3); cars.forEach((c, i) => tint.setHex(c.dir > 0 ? 0xffe2a8 : 0xff6a48).toArray(carColours, i * 3));
    scene.add(new THREE.Points(new THREE.BufferGeometry().setAttribute("position", carPlaces).setAttribute("color", new THREE.BufferAttribute(carColours, 3)), new THREE.PointsMaterial({ size: 0.3, map: glowMap, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));

    /* Towers */
    const glass = windows.clone(); glass.repeat.set(3, 0.0625); glass.needsUpdate = true;
    // Each floor reads its own row of windows, so the lights never line up into stripes.
    const facade = () => { const m = new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0.78, emissive: 0xffffff, emissiveMap: glass, emissiveIntensity: 0.42 }); m.onBeforeCompile = shader => { shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\n vEmissiveMapUv.y += float(gl_InstanceID) * 0.0625;"); }; return m; };
    function tower(design, x, z, id) {
        const group = new THREE.Group(); group.position.set(x, 0, z); scene.add(group);
        const shape = new THREE.CylinderGeometry(1, 1, FLOOR_H * 0.8, design.sides), edge = new THREE.CylinderGeometry(1.035, 1.035, FLOOR_H * 0.2, design.sides);
        const body = new THREE.InstancedMesh(shape, facade(), MAX + 20), rims = new THREE.InstancedMesh(edge, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX + 20);
        body.frustumCulled = rims.frustumCulled = false; group.add(body, rims);
        add(new THREE.CylinderGeometry(1.75, 1.95, 0.16, 64), new THREE.MeshStandardMaterial({ color: 0x5b3b25, roughness: 0.35, metalness: 0.5 }), 0, 0.08, 0, group);
        const ring = add(new THREE.TorusGeometry(1.78, 0.03, 10, 90), new THREE.MeshBasicMaterial({ color: style.gain }), 0, 0.18, 0, group); ring.rotation.x = Math.PI / 2;
        const aura = halo(0xffffff, 6.5, 0, 0.7, 0, 0.1, group);
        const top = new THREE.Group(); group.add(top);
        if (design.needle) add(new THREE.CylinderGeometry(0.012, 0.075, design.needle, 12), new THREE.MeshStandardMaterial({ color: 0xe6c48a, metalness: 0.9, roughness: 0.25 }), 0, design.needle / 2, 0, top);
        const beacon = halo(0xffb48c, 0.55, 0, design.needle ?? 0.2, 0, 0.9, top);
        const paint = document.createElement("canvas"); paint.width = 512; paint.height = 176; const map = new THREE.CanvasTexture(paint); map.colorSpace = THREE.SRGBColorSpace;
        const label = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, fog: false, toneMapped: false })); label.renderOrder = 5; label.scale.set(4.1, 1.41, 1); label.position.y = (design.needle ?? 0.2) + 1.15; top.add(label);
        return { id, design, group, body, rims, ring, aura, top, beacon, label, paint, map, floors: 0, goal: MIN, signal: "idle", light: new THREE.Color(SIGNALS.idle[0]), chosen: false, count: 0 };
    }
    const towers = [tower(CENTRE, 0, 0, "room"), ...Object.entries(STYLES).flatMap(([id, k]) => agents.map((agent, i) => { const a = i / agents.length * TAU; return Object.assign(tower(k.towers[i % k.towers.length], Math.sin(a) * k.ring, Math.cos(a) * k.ring, agent.id), { style: id, index: i, name: agent.name, own: agent.color }); }))];
    towers[0].name = "MIRACLE";
    const shown = () => towers.filter(tw => !tw.style || STYLES[tw.style] === style);
    // Snow for the northern city, a bright bay for the southern one
    const FLAKES = 700, flakes = new THREE.BufferAttribute(Float32Array.from({ length: FLAKES * 3 }, (_, i) => (i % 3 === 1 ? random() * 18 : (random() - 0.5) * 44)), 3), snow = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", flakes), new THREE.PointsMaterial({ color: 0xfff0e2, size: 0.13, map: glowMap, transparent: true, opacity: 0.75, depthWrite: false })); snow.frustumCulled = false; scene.add(snow);
    const bay = add(new THREE.RingGeometry(13.2, 15.4, 128), new THREE.MeshStandardMaterial({ color: 0x9a5f34, roughness: 0.12, metalness: 0.9 }), 0, 0.03, 0); bay.rotation.x = -Math.PI / 2;
    function setStyle(id) {
        style = STYLES[id] ?? STYLES.gulf; const gulf = style === STYLES.gulf; dome.material.map = skies[gulf ? "gulf" : "north"]; scene.fog.color.setHex(style.fog); ground.material.color.setHex(gulf ? 0x1b100a : 0x1d1617); blocks.color.setHex(style.blocks); disc.material.color.setHex(gulf ? 0xffffff : 0xd9c8c4); disc.material.emissive.setHex(gulf ? 0xffffff : 0xe6d2c8); sun.color.setHex(style.sun);
        around.scale.y = style.around; snow.visible = !gulf; bay.visible = gulf;
        for (const tw of towers) { tw.group.visible = !tw.style || STYLES[tw.style] === style; tw.metal = tw.style ? style.metals[tw.index % style.metals.length] : style.centre; tw.body.material.color.setHex(tw.metal).multiplyScalar(0.62); tw.floors = Math.min(tw.floors, 6); }
    }

    setStyle("north");

    function shapeTower(tw, time) {
        const total = Math.min(MAX + 20, Math.max(4, Math.round(tw.floors))), wave = (time * (tw.signal === "work" ? 26 : 9)) % (total + 26);
        for (let i = 0; i < total; i++) {
            const p = tw.design.at(i / total); dummy.position.set(p.x ?? 0, 0.16 + (i + 0.4) * FLOOR_H, p.z ?? 0); dummy.rotation.set(0, (p.turn ?? 0) + Math.PI / 4, 0); dummy.scale.set(p.w, 1, p.w); dummy.updateMatrix();
            tw.body.setMatrixAt(i, dummy.matrix); dummy.position.y += FLOOR_H * 0.5; dummy.updateMatrix(); tw.rims.setMatrixAt(i, dummy.matrix);
            // A pulse of light climbs the tower, faster while its agent works; a refusal runs down instead.
            const near = Math.max(0, 1 - Math.abs((tw.signal === "stop" ? total - i : i) - wave) / 6); const lit = i % 6 === 5 || i === total - 1; // a clean light line every sixth floor; the rest stays metal
            tw.rims.setColorAt(i, lit ? tint.copy(tw.light).multiplyScalar((tw.chosen ? 1.2 : 0.75) + near * 0.9) : tint.setHex(tw.metal).multiplyScalar(0.2 + near * 0.3).lerp(tw.light, tw.chosen ? 0.28 + near * 0.2 : near * 0.12));
        }
        tw.body.count = tw.rims.count = total; for (const m of [tw.body, tw.rims]) m.instanceMatrix.needsUpdate = true; tw.rims.instanceColor.needsUpdate = true;
        tw.top.position.y = 0.16 + total * FLOOR_H; tw.ring.material.color.copy(tw.light); tw.beacon.material.color.copy(tw.light); tw.aura.material.color.copy(tw.light); tw.aura.material.opacity = tw.chosen ? 0.34 + Math.sin(time * 4) * 0.08 : tw.signal === "idle" || tw.signal === "calm" ? 0.06 : 0.17; tw.ring.scale.setScalar(1 + (tw.chosen ? Math.abs(Math.sin(time * 3)) * 0.06 : 0));
    }
    function writeLabel(tw) {
        const g = tw.paint.getContext("2d"); g.clearRect(0, 0, 512, 176); g.fillStyle = tw.chosen ? "rgba(246,234,214,.97)" : "rgba(20,14,14,.8)"; g.beginPath(); g.roundRect(26, 8, 460, 160, 26); g.fill();
        const ink = tw.chosen ? "#21170d" : "#fbefd9"; g.textAlign = "center"; g.direction = "rtl"; g.fillStyle = ink; g.font = "bold 56px 'Segoe UI','Noto Sans Arabic',Tahoma,sans-serif"; g.fillText(tw.name, 256, 74);
        const [colour, word] = SIGNALS[tw.signal]; g.font = "bold 44px 'Segoe UI','Noto Sans Arabic',Tahoma,sans-serif"; g.fillStyle = tw.chosen ? "#6b4715" : "#" + new THREE.Color(colour).lerp(new THREE.Color(0xffffff), 0.3).getHexString();
        if (tw.id === "room") { g.direction = "ltr"; g.fillText((tw.change >= 0 ? "▲ " : "▼ ") + Math.abs(tw.change * 100).toFixed(1) + "%", 256, 142); } else g.fillText(`${word} · ${tw.count}`, 256, 142);
        tw.map.needsUpdate = true;
    }
    function setWork(counts, change) {
        const most = Math.max(1, ...Object.values(counts));
        for (const tw of towers) { if (tw.id === "room") { tw.change = change; tw.goal = 84; } else { tw.count = counts[tw.id] ?? 0; tw.goal = (MIN + tw.count / most * (MAX - MIN)) * style.tall; } writeLabel(tw); }
    }
    // The light of a tower is the agent's decision; a comet carries the idea from roof to roof.
    const arc = Array.from({ length: 16 }, (_, i) => halo(0xffd9a0, 0.8 - i * 0.035, 0, 0, 0, 0)), jump = { from: null, to: null, age: 9 };
    function signal(id, state, on) {
        for (const tw of towers) {
            const chosen = on ? tw.id === id : tw.chosen, next = tw.id === id ? state : tw.signal;
            if (chosen !== tw.chosen || next !== tw.signal) { tw.chosen = chosen; tw.signal = next; writeLabel(tw); }
        }
        const to = shown().find(tw => tw.id === id); if (on && to && jump.to?.id !== id) Object.assign(jump, { from: jump.to && shown().find(tw => tw.id === jump.to.id), to, age: 0 });
    }
    function reset() { for (const tw of towers) { tw.signal = "idle"; tw.chosen = false; writeLabel(tw); } }

    /* Flight: opens far and low, then circles; a drag turns it */
    let time = 0, turn = 0.5, spin = 0, age = 0, held = 9;
    const aim = new THREE.Vector3(0, 5, 0);
    return {
        scene, camera, setWork, setStyle, signal, reset,
        enter() { age = 0; for (const tw of towers) tw.floors = 0; },
        drag(x) { spin = x * 0.006; turn -= spin; held = 0; },
        update(dt, still) {
            time += dt; age += dt; const k = still ? 1 : 1 - Math.exp(-dt * 1.5);
            jump.age += dt; for (const tw of shown()) { tw.light.lerp(tint.setHex(tw.signal === "work" ? tw.own ?? SIGNALS.work[0] : SIGNALS[tw.signal][0]), still ? 1 : 1 - Math.exp(-dt * 5)); tw.floors += (tw.goal - tw.floors) * k; shapeTower(tw, time); tw.beacon.material.opacity = 0.35 + 0.6 * Math.max(0, Math.sin(time * 2.4 + tw.group.position.x)); }
            arc.forEach((h, i) => {
                const p = Math.min(1, Math.max(0, jump.age / 1.3 - i * 0.022)), a = jump.from, b = jump.to; h.material.opacity = a && b && jump.age < 1.75 ? (1 - i / 16) * 0.55 : 0; if (!a || !b) return;
                const q = ease(p), from = a.top.position.y + (a.design.needle ?? 0.2), to = b.top.position.y + (b.design.needle ?? 0.2); h.position.set(a.group.position.x + (b.group.position.x - a.group.position.x) * q, from + (to - from) * q + Math.sin(q * Math.PI) * 2.4, a.group.position.z + (b.group.position.z - a.group.position.z) * q);
            });
            cars.forEach((c, i) => { c.p += dt * c.v * c.dir; if (c.ring) carPlaces.setXYZ(i, Math.cos(c.p) * c.ring, 0.1, Math.sin(c.p) * c.ring); else { const a = c.ray / 9 * TAU, q = ((c.p % 1) + 1) % 1, r = 2 + q * 11, side = c.dir * 0.12; carPlaces.setXYZ(i, Math.sin(a) * r + Math.cos(a) * side, 0.1, Math.cos(a) * r - Math.sin(a) * side); } }); carPlaces.needsUpdate = true;
            if (snow.visible) { for (let i = 0; i < FLAKES; i++) { const y = flakes.getY(i) - dt * (0.7 + (i % 5) * 0.12); flakes.setY(i, y < 0 ? 18 : y); flakes.setX(i, flakes.getX(i) + Math.sin(time + i) * dt * 0.15); } flakes.needsUpdate = true; }
            // Left alone, the camera drifts round to the tower that is working; after a drag it waits a while.
            held += dt; const front = jump.to && jump.to.index !== undefined && held > 6 ? jump.to.index / agents.length * TAU - 0.42 : null;
            if (front === null) turn += dt * 0.07; else { const gap = Math.atan2(Math.sin(front - turn), Math.cos(front - turn)); turn += Math.max(-0.75, Math.min(0.75, gap * 1.1)) * dt; }
            const open = still ? 1 : ease(Math.min(1, age / 4.5)), tall = camera.aspect < 1, far = (tall ? 44 : 34) + (1 - open) * 14, high = (tall ? 17 : 14) - (1 - open) * 8;
            camera.position.set(Math.sin(turn) * far, high, Math.cos(turn) * far); aim.y = tall ? 8.2 : 7; camera.lookAt(aim);
            // Names at the back fade, so the ones in front stay readable.
            for (const tw of shown()) { const near = tw.index === undefined ? 0.75 : (Math.cos(tw.index / agents.length * TAU - turn) + 1) / 2; tw.label.material.opacity = tw.chosen ? 1 : near > 0.45 ? 0.96 : 0.12; tw.label.renderOrder = tw.chosen ? 9 : 5 + near; const size = tw.chosen ? 1.12 : 0.62 + near * 0.3; tw.label.scale.set(4.1 * size, 1.41 * size, 1); }
        },
        pick(ray) { const hit = shown().map(tw => ({ tw, d: ray.intersectObjects([tw.body, tw.label], false)[0]?.distance })).filter(x => x.d).sort((a, b) => a.d - b.d)[0]; return hit?.tw.id ?? null; }
    };
}
