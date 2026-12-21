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

    // MIRACLE agents: each team orbits its city hub; status colours come from the owner's task queue.
    const AGENT_COLORS = { idle: 0xbfae98, queued: 0xc79bb3, running: 0xf7d38e, done: 0xf7f3ee, failed: 0xe0796b, paused: 0x6f6151 };
    const agentsUI = () => window.liveAgentsUI;
    const labels = document.getElementById("la-labels");
    const teamLayer = new THREE.Group();
    globe.add(teamLayer);
    const agentSprites = new Map();
    const teamNodes = [];
    const commandPos = toVector(24.71, 46.68, R * 1.004);
    function buildAgents() {
        const ui = agentsUI();
        if (!ui || teamNodes.length) return;
        for (const team of ui.TEAMS) {
            const center = toVector(team.lat, team.lon, R * 1.004);
            const normal = center.clone().normalize();
            const tangent = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
            const bitangent = normal.clone().cross(tangent).normalize();
            const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0xe8c48a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
            glow.position.copy(center);
            glow.scale.setScalar(0.07);
            teamLayer.add(glow);
            const radius = team.agents.length === 1 ? 0.05 : 0.055 + team.agents.length * 0.007;
            const ringPts = [];
            for (let i = 0; i <= 64; i++) {
                const a = i / 64 * Math.PI * 2;
                ringPts.push(center.clone().add(tangent.clone().multiplyScalar(Math.cos(a) * radius)).add(bitangent.clone().multiplyScalar(Math.sin(a) * radius)).normalize().multiplyScalar(R * 1.03));
            }
            teamLayer.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), new THREE.LineBasicMaterial({ color: 0xd2aa79, transparent: true, opacity: 0.28, depthWrite: false })));
            if (team.id !== "command") {
                const mid = center.clone().add(commandPos).multiplyScalar(0.5).normalize().multiplyScalar(R + 0.05 + center.distanceTo(commandPos) * 0.3);
                const curve = new THREE.QuadraticBezierCurve3(center, mid, commandPos);
                const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)), new THREE.LineBasicMaterial({ color: 0xd2aa79, transparent: true, opacity: 0.22, depthWrite: false }));
                teamLayer.add(line);
                team.curve = curve;
            }
            const label = document.createElement("div");
            label.className = "la-label";
            labels?.append(label);
            teamNodes.push({ team, center, tangent, bitangent, radius, label });
            team.agents.forEach((id, index) => {
                const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: AGENT_COLORS.idle, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
                sprite.scale.setScalar(0.04);
                sprite.userData = { id, index, count: team.agents.length };
                const courier = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0xf7d38e, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
                courier.scale.setScalar(0.025);
                courier.visible = false;
                teamLayer.add(sprite, courier);
                agentSprites.set(id, { sprite, courier, team: teamNodes[teamNodes.length - 1], status: "idle" });
            });
        }
        const selection = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
        selection.visible = false;
        teamLayer.add(selection);
        teamLayer.userData.selection = selection;
    }
    window.addEventListener("miracle:view", event => {
        for (const node of teamNodes) node.label.hidden = event.detail.view === "mena";
        if (event.detail.view !== "mena") render(performance.now());
    });
    window.addEventListener("miracle:agents", event => {
        buildAgents();
        for (const [id, entry] of agentSprites) {
            entry.status = event.detail.agents.get(id)?.status ?? "idle";
            entry.sprite.material.color.setHex(AGENT_COLORS[entry.status]);
        }
        if (reduce) render(performance.now());
    });
    function placeAgents(t) {
        for (const [id, entry] of agentSprites) {
            const { sprite, courier, team, status } = entry;
            const { index, count } = sprite.userData;
            const speed = status === "running" ? 0.9 : 0.2;
            const a = index / count * Math.PI * 2 + (reduce ? 0 : t * speed);
            sprite.position.copy(team.center).add(team.tangent.clone().multiplyScalar(Math.cos(a) * team.radius))
                .add(team.bitangent.clone().multiplyScalar(Math.sin(a) * team.radius)).normalize().multiplyScalar(R * 1.03);
            const pulse = status === "running" && !reduce ? Math.sin(t * 6 + index) * 0.012 : 0;
            sprite.scale.setScalar((status === "running" ? 0.07 : status === "idle" || status === "paused" ? 0.045 : 0.055) + pulse);
            sprite.material.opacity = status === "paused" ? 0.45 : status === "idle" ? 0.75 : 1;
            courier.visible = status === "running" && Boolean(team.team.curve);
            if (courier.visible) courier.position.copy(team.team.curve.getPoint(reduce ? 0.5 : (t * 0.45 + index * 0.13) % 1));
        }
        const selection = teamLayer.userData.selection;
        const chosen = agentSprites.get(agentsUI()?.selected);
        if (selection) {
            selection.visible = Boolean(chosen);
            if (chosen) {
                selection.position.copy(chosen.sprite.position);
                selection.lookAt(chosen.sprite.position.clone().multiplyScalar(2));
                selection.scale.setScalar(0.03 + (reduce ? 0 : Math.sin(t * 4) * 0.004));
            }
        }
    }
    const labelPos = new THREE.Vector3();
    function placeLabels() {
        if (!labels) return;
        for (const node of teamNodes) {
            labelPos.copy(node.center).applyMatrix4(globe.matrixWorld);
            const facing = labelPos.clone().sub(camera.position).dot(labelPos) < -0.25;
            labelPos.project(camera);
            const running = node.team.agents.filter(id => agentSprites.get(id)?.status === "running").length;
            const text = node.team.name + (running ? " · " + running + " يعمل" : "");
            if (node.label.textContent !== text) node.label.textContent = text;
            node.label.hidden = !facing || stage.dataset.view === "mena";
            const [dx, dy] = node.team.label ?? [0, 18];
            node.label.style.transform = `translate(${Math.round((labelPos.x + 1) / 2 * stage.clientWidth + dx)}px, ${Math.round((1 - labelPos.y) / 2 * stage.clientHeight + dy)}px) translate(-50%, -50%)`;
        }
    }
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    function pickAgent(event) {
        const rect = stage.getBoundingClientRect();
        pointerNdc.set((event.clientX - rect.left) / rect.width * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects([...agentSprites.values()].map(entry => entry.sprite), false);
        for (const hit of hits) {
            const toCamera = camera.position.clone().sub(hit.point);
            if (hit.point.clone().dot(toCamera) > 0) return hit.object.userData.id;
        }
        return null;
    }

    // Interaction: drag to rotate, click an agent, gentle parallax
    let drag = null, userYaw = 0, userPitch = 0, pointerX = 0, pointerY = 0;
    stage.addEventListener("pointerdown", event => {
        if (stage.dataset.view === "mena") return;
        drag = { x: event.clientX, y: event.clientY, yaw: userYaw, pitch: userPitch };
        stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener("pointerup", event => {
        if (!drag || stage.dataset.view === "mena") return;
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) {
            const id = pickAgent(event);
            if (id) agentsUI()?.select(id);
        }
    });
    stage.addEventListener("pointermove", event => {
        const rect = stage.getBoundingClientRect();
        pointerX = (event.clientX - rect.left) / rect.width - 0.5;
        pointerY = (event.clientY - rect.top) / rect.height - 0.5;
        if (!drag) {
            if (!reduce && stage.dataset.view !== "mena" && agentSprites.size) stage.style.cursor = pickAgent(event) ? "pointer" : "";
            return;
        }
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
        camera.position.z = w / h < 0.9 ? 4.7 : 3.85;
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
        placeAgents(t);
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
        placeLabels();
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
        if (stage.dataset.view !== "mena") render(now);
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
        for (const node of teamNodes) node.label.hidden = true;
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
