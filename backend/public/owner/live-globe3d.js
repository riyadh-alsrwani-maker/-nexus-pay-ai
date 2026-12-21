// Live View 3D globe (three.js, vendored). Falls back to the 2D canvas globe when WebGL is unavailable.
import * as THREE from "./vendor/three.module.js";

const stage = document.querySelector(".live-stage");
const canvas = document.getElementById("live-globe3d");
const pin = document.getElementById("live-pin");
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const HUB = { lat: 24.71, lon: 46.68 }; // Riyadh: where the arcs start
const R = 1;

function toVector(lat, lon, radius = R) {
    const phi = (90 - lat) * Math.PI / 180;
    const theta = (lon + 180) * Math.PI / 180;
    return new THREE.Vector3(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta));
}

function dotTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,.9)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function init() {
    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch { return null; }
    if (!renderer.getContext()) return null;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(0, 0.2, 4.3);
    const world = new THREE.Group();
    const globe = new THREE.Group();
    world.add(globe);
    scene.add(world);
    world.rotation.z = THREE.MathUtils.degToRad(-8);

    // Stars
    const starGeo = new THREE.BufferGeometry();
    const stars = new Float32Array(1500 * 3);
    for (let i = 0; i < 1500; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(18 + Math.random() * 14);
        stars.set([v.x, v.y, v.z], i * 3);
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(stars, 3));
    const starField = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 0.06, color: 0xe7d1b7, transparent: true, opacity: 0.7, map: dotTexture(), depthWrite: false }));
    scene.add(starField);

    // Ocean sphere with a fresnel rim
    const ocean = new THREE.Mesh(new THREE.SphereGeometry(R * 0.995, 96, 96), new THREE.ShaderMaterial({
        uniforms: { deep: { value: new THREE.Color(0x15100c) }, rim: { value: new THREE.Color(0x8a6240) } },
        vertexShader: `varying vec3 vN; varying vec3 vV;
            void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `uniform vec3 deep; uniform vec3 rim; varying vec3 vN; varying vec3 vV;
            void main(){ float f = pow(1.0 - max(dot(vN, vV), 0.0), 2.2); float light = max(dot(vN, normalize(vec3(-0.4,0.5,0.8))),0.0);
            gl_FragColor = vec4(deep * (0.65 + 0.5*light) + rim * f * 0.9, 1.0); }`
    }));
    globe.add(ocean);

    // Atmosphere glow
    const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(R * 1.18, 64, 64), new THREE.ShaderMaterial({
        side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        vertexShader: `varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `varying vec3 vN; void main(){ float i = pow(0.68 - dot(vN, vec3(0.0,0.0,1.0)), 3.0); gl_FragColor = vec4(0.95,0.72,0.46,1.0) * i * 0.85; }`
    }));
    world.add(atmosphere);

    // Land dots; Gulf, Levant and Africa glow brighter
    const land = window.NEXUS_LAND ?? [];
    const count = land.length / 2;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const base = new THREE.Color(0x9c8a76), focus = new THREE.Color(0xe6c999), gold = new THREE.Color(0xf7d38e);
    for (let i = 0; i < count; i++) {
        const lat = land[i * 2], lon = land[i * 2 + 1];
        const v = toVector(lat, lon, R * 1.002);
        positions.set([v.x, v.y, v.z], i * 3);
        const inGulf = lat > 12 && lat < 32 && lon > 34 && lon < 60;
        const inRegion = lon > -20 && lon < 62 && lat > -36 && lat < 38;
        const c = inGulf ? gold.clone().lerp(focus, 0.35) : inRegion ? focus : base;
        colors.set([c.r, c.g, c.b], i * 3);
    }
    const landGeo = new THREE.BufferGeometry();
    landGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    landGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    globe.add(new THREE.Points(landGeo, new THREE.PointsMaterial({ size: 0.027, vertexColors: true, map: dotTexture(), transparent: true,
        opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending })));

    // Latitude/longitude grid, very faint
    const grid = new THREE.Group();
    const gridMat = new THREE.LineBasicMaterial({ color: 0x896d4a, transparent: true, opacity: 0.18 });
    for (let lat = -60; lat <= 60; lat += 30) {
        const pts = []; for (let lon = -180; lon <= 180; lon += 4) pts.push(toVector(lat, lon, R * 1.001));
        grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
    }
    for (let lon = -180; lon < 180; lon += 30) {
        const pts = []; for (let lat = -90; lat <= 90; lat += 4) pts.push(toVector(lat, lon, R * 1.001));
        grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
    }
    globe.add(grid);

    // Hub beacon
    const hubPos = toVector(HUB.lat, HUB.lon, R * 1.004);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.22, 8), new THREE.MeshBasicMaterial({ color: 0xe8c48a, transparent: true, opacity: 0.85 }));
    beacon.position.copy(hubPos.clone().multiplyScalar(1 + 0.11));
    beacon.lookAt(new THREE.Vector3(0, 0, 0));
    beacon.rotateX(Math.PI / 2);
    globe.add(beacon);
    const hubGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0xe8c48a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    hubGlow.position.copy(hubPos);
    hubGlow.scale.setScalar(0.09);
    globe.add(hubGlow);

    // Decorative orbit ring with a satellite
    const orbit = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 1.42, 0.0025, 8, 200), new THREE.MeshBasicMaterial({ color: 0xd2aa79, transparent: true, opacity: 0.35 }));
    orbit.add(ring);
    const satellite = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0xe7d1b7, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    satellite.scale.setScalar(0.07);
    orbit.add(satellite);
    orbit.rotation.set(THREE.MathUtils.degToRad(72), THREE.MathUtils.degToRad(18), 0);
    world.add(orbit);

    // Orders: an arc from the hub to the order city, a travelling comet and a landing ring.
    const arcs = [];
    const ringGeo = new THREE.RingGeometry(0.84, 1, 64);
    function ping(order) {
        if (!Number.isFinite(order.lat) || !Number.isFinite(order.lon)) return;
        const end = toVector(order.lat, order.lon, R * 1.004);
        const start = hubPos.clone();
        const distance = start.distanceTo(end);
        const mid = start.clone().add(end).multiplyScalar(0.5).normalize().multiplyScalar(R + 0.12 + distance * 0.35);
        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const points = curve.getPoints(80);
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        geometry.setDrawRange(0, 0);
        const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xe8c48a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
        const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0xf6e6c8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        head.scale.setScalar(0.06);
        const landing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xe8c48a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
        landing.position.copy(end);
        landing.lookAt(end.clone().multiplyScalar(2));
        landing.scale.setScalar(0.001);
        const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0xe8c48a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        dot.position.copy(end);
        dot.scale.setScalar(0.05);
        globe.add(line, head, landing, dot);
        arcs.push({ order, curve, line, head, landing, dot, end, born: performance.now() });
        while (arcs.length > 10) dispose(arcs.shift());
        if (reduce) render(performance.now());
    }
    function dispose(arc) {
        globe.remove(arc.line, arc.head, arc.landing, arc.dot);
        arc.line.geometry.dispose();
        for (const o of [arc.line, arc.head, arc.landing, arc.dot]) o.material.dispose();
    }

    // Interaction: drag to rotate, gentle parallax
    let drag = null, userYaw = 0, userPitch = 0, pointerX = 0, pointerY = 0;
    stage.addEventListener("pointerdown", event => { drag = { x: event.clientX, y: event.clientY, yaw: userYaw, pitch: userPitch }; stage.setPointerCapture(event.pointerId); });
    stage.addEventListener("pointermove", event => {
        const rect = stage.getBoundingClientRect();
        pointerX = (event.clientX - rect.left) / rect.width - 0.5;
        pointerY = (event.clientY - rect.top) / rect.height - 0.5;
        if (!drag) return;
        userYaw = drag.yaw + (event.clientX - drag.x) * 0.008;
        userPitch = THREE.MathUtils.clamp(drag.pitch + (event.clientY - drag.y) * 0.005, -0.6, 0.6);
    });
    const release = () => { drag = null; };
    stage.addEventListener("pointerup", release);
    stage.addEventListener("pointercancel", release);

    function resize() {
        const w = Math.max(200, stage.clientWidth), h = Math.max(200, stage.clientHeight);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.position.z = w / h < 0.9 ? 5.1 : 4.3;
        camera.updateProjectionMatrix();
    }
    new ResizeObserver(resize).observe(stage);
    resize();

    // Face the Gulf: longitude 40E toward the camera.
    const baseYaw = -THREE.MathUtils.degToRad(36 + 90);
    const t0 = performance.now();
    let frame = 0, visible = true, running = false;
    const projected = new THREE.Vector3();

    function render(now) {
        const t = (now - t0) / 1000;
        const drift = reduce || drag ? 0 : Math.sin(t / 10) * 0.32;
        globe.rotation.y = baseYaw + drift + userYaw;
        globe.rotation.x = 0.22 + userPitch;
        atmosphere.rotation.copy(globe.rotation);
        if (!reduce) {
            world.position.x += (pointerX * 0.08 - world.position.x) * 0.05;
            world.position.y += (-pointerY * 0.06 - world.position.y) * 0.05;
            starField.rotation.y = t * 0.01;
            ring.rotation.z = t * 0.05;
            const a = t * 0.35;
            satellite.position.set(Math.cos(a) * R * 1.42, Math.sin(a) * R * 1.42, 0);
            hubGlow.scale.setScalar(0.08 + Math.sin(t * 3) * 0.02);
        }
        let latest = null;
        for (let i = arcs.length - 1; i >= 0; i--) {
            const arc = arcs[i];
            const age = (now - arc.born) / 1000;
            const travel = reduce ? 1 : Math.min(1, age / 1.4);
            arc.line.geometry.setDrawRange(0, Math.max(2, Math.floor(travel * 81)));
            arc.head.position.copy(arc.curve.getPoint(travel));
            arc.head.visible = travel < 1;
            const after = Math.max(0, age - 1.4);
            const pulse = (after % 1.6) / 1.6;
            arc.landing.material.opacity = travel < 1 ? 0 : (1 - pulse) * 0.9;
            arc.landing.scale.setScalar(travel < 1 ? 0.001 : 0.015 + pulse * 0.07);
            const fade = age > 7 ? Math.max(0, 1 - (age - 7) / 2) : 1;
            arc.line.material.opacity = 0.9 * fade;
            arc.dot.material.opacity = fade;
            if (age > 9) { dispose(arc); arcs.splice(i, 1); continue; }
            if (!latest && travel >= 1) latest = arc;
        }
        renderer.render(scene, camera);
        if (latest) {
            projected.copy(latest.end).applyMatrix4(globe.matrixWorld);
            const facing = projected.clone().sub(camera.position).dot(projected) < 0;
            projected.project(camera);
            const x = (projected.x + 1) / 2 * stage.clientWidth, y = (1 - projected.y) / 2 * stage.clientHeight;
            pin.hidden = !facing;
            pin.style.left = Math.round(x + 14) + "px";
            pin.style.top = Math.round(y - 34) + "px";
            pin.textContent = window.liveViewUI?.label(latest.order) ?? "";
        } else pin.hidden = true;
    }
    function loop(now) {
        render(now);
        if (running && visible && !document.hidden && !reduce) frame = requestAnimationFrame(loop);
    }
    function start() {
        if (running) return;
        running = true;
        frame = requestAnimationFrame(loop);
    }
    function stop() {
        running = false;
        cancelAnimationFrame(frame);
        while (arcs.length) dispose(arcs.pop());
        pin.hidden = true;
        renderer.render(scene, camera);
    }
    new IntersectionObserver(entries => {
        visible = entries[0].isIntersecting;
        if (visible && running) { cancelAnimationFrame(frame); frame = requestAnimationFrame(loop); }
    }).observe(stage);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && running) { cancelAnimationFrame(frame); frame = requestAnimationFrame(loop); } });
    renderer.render(scene, camera);
    return { ok: true, ping, start, stop };
}

const globe3d = init();
if (globe3d) {
    window.liveGlobe3D = globe3d;
    stage.classList.add("webgl");
    window.dispatchEvent(new Event("nexus:globe3d"));
} else {
    canvas.hidden = true;
}
