// Talent Scout Tower: 4 open floors x 25 agents, all visible. Agents ride between floors when their rank changes.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { createPerson } from "/people.js?v=book2";
import * as SCN from "/scenery.js";
import { SKILLS, skillTip } from "/skills.js";
import { drawBal } from "/balchart.js";

const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%";
const FLOORS = { 4: { name: "ELITE", c: "#C9A24B", d: "Peringkat 1–25" }, 3: { name: "PRO", c: "#8B7CF6", d: "Peringkat 26–50" }, 2: { name: "CHALLENGER", c: "#38BDF8", d: "51–75 · zona rawan dicoret" }, 1: { name: "ROOKIE", c: "#34D399", d: "76–100 · masa percobaan" } };
const H = 7, W = 26, SP = 4.6;
const yOf = f => (f - 1) * H;
const slot = (rank) => { const i = (rank - 1) % 25, r = Math.floor(i / 5), c = i % 5; return new THREE.Vector3((c - 2) * SP, 0, (r - 2) * SP); };

/* ---------- scene ---------- */
const canvas = $("c"), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.8; renderer.shadowMap.enabled = false;
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0x070b1c, 160, 600);
const cam = new THREE.PerspectiveCamera(42, 1, 0.5, 600); cam.position.set(60, 36, 60);
const ctl = new OrbitControls(cam, canvas); ctl.target.set(0, 11, 0); ctl.enableDamping = true; ctl.autoRotate = true; ctl.autoRotateSpeed = 0.35; ctl.maxPolarAngle = Math.PI; ctl.minDistance = 14; ctl.maxDistance = 140;
const lab = new CSS2DRenderer(); lab.domElement.style.cssText = "position:fixed;inset:0;pointer-events:none"; document.body.appendChild(lab.domElement);
const comp = new EffectComposer(renderer); comp.addPass(new RenderPass(scene, cam)); const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.4, 0.97); comp.addPass(bloom); comp.addPass(new OutputPass());

// sky: bright gradient dome + soft floating light motes (no dark night look)
{ const g = new THREE.SphereGeometry(500, 32, 16), m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: "varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: "varying vec3 v;void main(){float h=clamp(v.y*.5+.5,0.,1.);vec3 c=mix(vec3(.05,.08,.18),vec3(.01,.015,.05),smoothstep(.5,1.,h));c=mix(vec3(.10,.12,.26),c,smoothstep(.45,.6,h));gl_FragColor=vec4(c,1.);}" });
  scene.add(new THREE.Mesh(g, m));
  const sg = new THREE.BufferGeometry(), pts = []; for (let i = 0; i < 260; i++) { const t = Math.random() * Math.PI * 2, r = 20 + Math.random() * 45; pts.push(Math.cos(t) * r, Math.random() * 40, Math.sin(t) * r); }
  sg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); const motes = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.28, color: 0xffffff, transparent: true, opacity: 0.85 })); scene.add(motes); window.__motes = motes;
}
scene.add(new THREE.HemisphereLight(0xb8ccff, 0x10162c, 0.85));
const sun = new THREE.DirectionalLight(0xfff6e0, 1.5); sun.position.set(30, 60, 20); scene.add(sun);
const rim = new THREE.DirectionalLight(0x7fc8ff, 2.2); rim.position.set(-40, 30, -35); scene.add(rim);
const fill = new THREE.PointLight(0xffffff, 30, 140, 1.8); fill.position.set(0, 24, 0); scene.add(fill);

// ground plaza: light deck, cyan grid, glowing rings, corner light beams, slow holo rings
const holoRings = [];
{ const m = new THREE.Mesh(new THREE.CircleGeometry(260, 72), new THREE.MeshStandardMaterial({ color: 0x0d1428, metalness: 0.5, roughness: 0.45 })); m.rotation.x = -Math.PI / 2; m.position.y = -0.6; scene.add(m);
  const grid = new THREE.GridHelper(240, 80, 0xc9a24b, 0x2a3a66); grid.position.y = -0.57; grid.material.transparent = true; grid.material.opacity = 0.35; scene.add(grid);
  for (const [r, c] of [[44, 0xc9a24b], [58, 0xffffff]]) { const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.45, 96), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.75, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = -0.54; scene.add(ring); }
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 46, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0x5aa8ff, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false })); beam.position.set(x * 19, 22, z * 19); scene.add(beam); }
  for (const [r, y, tilt, c] of [[21, 9, 0.22, 0xc9a24b], [23, 19, -0.18, 0x7cc4f5]]) { const h = new THREE.Mesh(new THREE.TorusGeometry(r, 0.07, 8, 120), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, toneMapped: false })); h.rotation.x = Math.PI / 2 + tilt; h.position.y = y; scene.add(h); holoRings.push(h); } }

// scenery: horizon city, reflecting pool, trees, courier drones, clouds, rooftop spire with holo globe
const scenery = [SCN.skyline(scene, { inner: 130, outer: 240, count: 80 }), SCN.clouds(scene), SCN.pool(scene, { ring: [26, 40], pos: [0, -0.56, 0] }),
  SCN.trees(scene, Array.from({ length: 18 }, (_, i) => { const a = i / 18 * Math.PI * 2 + 0.17; return [Math.cos(a) * 52, Math.sin(a) * 52, 1.1 + (i % 3) * 0.25]; }), 1),
  SCN.lamps(scene, Array.from({ length: 12 }, (_, i) => { const a = i / 12 * Math.PI * 2; return [Math.cos(a) * 42.5, Math.sin(a) * 42.5]; }), 4),
  SCN.drones(scene, { count: 7, radius: 34, y: 10 })];
{ const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.3, 9, 10), new THREE.MeshStandardMaterial({ color: 0x2a3550, metalness: 0.6, roughness: 0.2 })); spire.position.set(0, (4 - 1) * 7 + 7 + 4, 0); scene.add(spire);
  scenery.push(SCN.holoGlobe(scene, { pos: [0, (4 - 1) * 7 + 7 + 10.5, 0], r: 2.2 })); }
// bridges from the plaza to the tower across the pool (4 sides)
for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(4, 0.12, 16), new THREE.MeshPhysicalMaterial({ color: 0x141b30, metalness: 0.3, roughness: 0.2, clearcoat: 1 })); const a = k * Math.PI / 2; b.position.set(Math.sin(a) * 33, -0.48, Math.cos(a) * 33); b.rotation.y = a; scene.add(b); }

// tower floors
const deskGeo = new THREE.BoxGeometry(2.5, 0.08, 1.25), legGeo = new THREE.BoxGeometry(0.08, 0.96, 1.1), kbGeo = new THREE.BoxGeometry(0.95, 0.025, 0.3), stripGeo = new THREE.BoxGeometry(2.5, 0.03, 0.02), bezGeo = new THREE.BoxGeometry(1.96, 0.94, 0.04), standGeo = new THREE.BoxGeometry(0.1, 0.32, 0.06);
const seatGeo = new THREE.BoxGeometry(0.85, 0.12, 0.8), backGeo = new THREE.BoxGeometry(0.8, 0.6, 0.1), chairStripGeo = new THREE.BoxGeometry(0.12, 0.5, 0.01);
const deskMat = new THREE.MeshStandardMaterial({ color: 0x2a3142, metalness: 0.45, roughness: 0.35 }), chairMat = new THREE.MeshStandardMaterial({ color: 0x475a86, roughness: 0.5 }), kbMat = new THREE.MeshStandardMaterial({ color: 0x26324d, roughness: 0.4, metalness: 0.3 });
const scrGeo = new THREE.PlaneGeometry(1.88, 0.86);
const podGeo = new THREE.CylinderGeometry(1.95, 1.95, 0.08, 48), haloGeo = new THREE.RingGeometry(1.9, 2.02, 64), poolGeo = new THREE.CircleGeometry(1.6, 40), bulbGeo = new THREE.SphereGeometry(0.09, 10, 8);
const poolMat = new THREE.MeshBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0.07, depthWrite: false, toneMapped: false }), bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, toneMapped: false });
const screens = {};   // screens[floor][rank] = { ctx, tex } — live position monitor of the agent at that desk
const floorObjs = {};
for (const f of [1, 2, 3, 4]) {
  const F = FLOORS[f], col = new THREE.Color(F.c), y = yOf(f), g = new THREE.Group(); g.position.y = y; scene.add(g);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(W, 0.5, W), new THREE.MeshPhysicalMaterial({ color: 0x141c34, metalness: 0.3, roughness: 0.15, transparent: true, opacity: 0.8, clearcoat: 1, clearcoatRoughness: 0.1, emissive: col, emissiveIntensity: 0.1 }));
  slab.position.y = -0.25; g.add(slab);
  const accent = new THREE.PointLight(col, 25, 30, 1.8); accent.position.set(0, 4.2, 0); g.add(accent);
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, 0.5, W)), new THREE.LineBasicMaterial({ color: col })); edge.position.y = -0.25; g.add(edge);
  const glow = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.12, W + 0.3), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, toneMapped: false })); glow.position.y = -0.52; g.add(glow);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, H, 10), new THREE.MeshStandardMaterial({ color: 0x1e2640, metalness: 0.4, roughness: 0.25, emissive: col, emissiveIntensity: 0.35 })); p.position.set(x * (W / 2 - 0.4), H / 2 - 0.5, z * (W / 2 - 0.4)); if (f < 4 || true) g.add(p); }
  const podMat = new THREE.MeshPhysicalMaterial({ color: 0x2a3350, metalness: 0.3, roughness: 0.25, clearcoat: 1 }), haloMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: 0.9 });
  for (let i = 1; i <= 25; i++) { const s = slot(i);
    // pod: glossy disc + neon halo + soft light pool + warm desk lamp (arena-style workstation)
    const pod = new THREE.Mesh(podGeo, podMat); pod.position.set(s.x, 0.02, s.z + 0.45); g.add(pod);
    const halo = new THREE.Mesh(haloGeo, haloMat); halo.rotation.x = -Math.PI / 2; halo.position.set(s.x, 0.075, s.z + 0.45); g.add(halo);
    const poolL = new THREE.Mesh(poolGeo, poolMat); poolL.rotation.x = -Math.PI / 2; poolL.position.set(s.x, 0.08, s.z + 0.45); g.add(poolL);
    const lampB = new THREE.Mesh(bulbGeo, bulbMat); lampB.position.set(s.x - 1.05, 1.32, s.z + 1.25); g.add(lampB);
    const top = new THREE.Mesh(deskGeo, deskMat); top.position.set(s.x, 1.0, s.z + 0.95); g.add(top);   // surface 1.04 = where the seated agent's hands rest
    const kb = new THREE.Mesh(kbGeo, kbMat); kb.position.set(s.x, 1.052, s.z + 0.62); g.add(kb);
    for (const k of [-1, 1]) { const leg = new THREE.Mesh(legGeo, deskMat); leg.position.set(s.x + k * 1.05, 0.48, s.z + 0.95); g.add(leg); }
    const edge = new THREE.Mesh(stripGeo, new THREE.MeshBasicMaterial({ color: col })); edge.position.set(s.x, 0.97, s.z + 0.33); g.add(edge);
    const cv = document.createElement("canvas"); cv.width = 384; cv.height = 176; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const smat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const sc = new THREE.Mesh(scrGeo, smat); sc.position.set(s.x, 1.78, s.z + 1.3); sc.rotation.y = Math.PI; g.add(sc);          // faces the agent
    const sb = new THREE.Mesh(scrGeo, smat); sb.position.set(s.x, 1.78, s.z + 1.4); g.add(sb);                                // back face for viewers
    const bez = new THREE.Mesh(bezGeo, deskMat); bez.position.set(s.x, 1.78, s.z + 1.35); g.add(bez);
    const st = new THREE.Mesh(standGeo, deskMat); st.position.set(s.x, 1.2, s.z + 1.35); g.add(st);
    (screens[f] ||= {})[i] = { ctx: cv.getContext("2d"), tex, col: F.c };
    const seat = new THREE.Mesh(seatGeo, chairMat); seat.position.set(s.x, 0.7, s.z - 0.05); g.add(seat);
    const back = new THREE.Mesh(backGeo, chairMat); back.position.set(s.x, 1.08, s.z - 0.48); g.add(back);
    const strip = new THREE.Mesh(chairStripGeo, new THREE.MeshBasicMaterial({ color: col })); strip.position.set(s.x, 1.08, s.z - 0.535); g.add(strip); }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 8), new THREE.MeshBasicMaterial({ color: col })); pole.position.set(-W / 2 + 0.3, 0.55, W / 2 - 0.3); g.add(pole);
  const el = document.createElement("div"); el.className = "flab"; el.style.setProperty("--c", F.c); el.textContent = `L${f} · ${F.name}`;
  const lo = new CSS2DObject(el); lo.position.set(-W / 2 + 0.3, 1.45, W / 2 - 0.3); g.add(lo);
  floorObjs[f] = { g, glow, accent };
}
// roof crown
{ const crown = new THREE.Mesh(new THREE.TorusGeometry(9, 0.18, 12, 80), new THREE.MeshBasicMaterial({ color: 0xc9a24b, toneMapped: false })); crown.rotation.x = Math.PI / 2; crown.position.y = yOf(4) + H - 0.5; scene.add(crown); floorObjs.crown = crown; }
// elevator shaft: slim glass column with glowing corner rails + a floor label, instead of a lone flat box
const shaftGroup = new THREE.Group(); shaftGroup.position.set(W / 2 + 2, H * 2 - 0.5, 0); scene.add(shaftGroup);
{ const shaft = new THREE.Mesh(new THREE.BoxGeometry(2.1, H * 4, 2.1), new THREE.MeshPhysicalMaterial({ color: 0x3a5a8a, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1 })); shaftGroup.add(shaft);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, H * 4, 6), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, toneMapped: false })); rail.position.set(x * 1.03, 0, z * 1.03); shaftGroup.add(rail); }
  const el = document.createElement("div"); el.className = "flab"; el.style.cssText += "font-size:11px;letter-spacing:2px"; el.style.setProperty("--c", "#0284c7"); el.textContent = "LIFT"; const lo = new CSS2DObject(el); lo.position.set(0, H * 2 + 0.6, 0); shaftGroup.add(lo); }
// ambient promotion particles: small glowing orbs drifting up the shaft, looping
const promoParticles = []; for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, toneMapped: false })); m.position.set(W / 2 + 2 + (Math.random() - 0.5) * 1.6, Math.random() * H * 4, (Math.random() - 0.5) * 1.6); scene.add(m); promoParticles.push({ m, spd: 0.9 + Math.random() * 0.6, ph: Math.random() * 6 }); }

/* ---------- agents: arena-style people, but in TOWER uniforms (tier colour) + holo visor ---------- */
const lampGeo = new THREE.OctahedronGeometry(0.14, 0);
const LAMP = { win: 0x22c55e, loss: 0xf43f5e, open: 0xf59e0b, scan: 0x60a5fa, full: 0xa855f7, idle: 0x3a3f5c };
const SKIN = ["#f1c9a5", "#e8b48f", "#d9a37a", "#b98058", "#8d5a3b", "#6b4226", "#f6d7bf"], HAIR = ["#1b1410", "#3b2414", "#6b4a2b", "#b8893b", "#d9d2c5", "#c0392b", "#2b3a67", "#7c3aed", "#0ea5e9"];
const HS = { male: ["short", "spiky", "undercut", "messy", "side", "curly", "streak", "bald", "dreads", "backcap"], female: ["bob", "long", "ponytail", "bun", "braids", "spacebuns", "hijab", "streak"] };
const UNI = {  // per floor: bright uniforms in the floor colour
  4: { outfit: "blazer", jacket: "#e0b23a", shirt: "#fffbe8", pants: "#5b4a14", accent: "#f5b301", visor: 0xf5b301 },
  3: { outfit: "techwear", top: "#9b5cf0", sleeve: "#b98bff", shirt: "#f5edff", pants: "#4c2f8a", accent: "#A855F7", visor: 0x9333ea },
  2: { outfit: "track", top: "#19b7d6", sleeve: "#6fdcf0", shirt: "#f0fdff", accent2: "#0891b2", pants: "#155e75", accent: "#22D3EE", visor: 0x0891b2 },
  1: { outfit: "hoodie", top: "#2fbf68", shirt: "#effff4", pants: "#166534", accent: "#22C55E", graphic: null, visor: 0x16a34a } };
function rng(seed) { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507), h = Math.imul(h ^ (h >>> 13), 3266489909), (h ^= h >>> 16) >>> 0) / 4294967296); }
function lookFor(a, floor) {
  const r = rng(a.id), F = r() < 0.45, pk = xs => xs[Math.floor(r() * xs.length)], U = UNI[floor];
  const L = { gender: F ? "female" : "male", skin: pk(SKIN), hair: pk(HAIR), hair2: pk(HAIR), style: pk(HS[F ? "female" : "male"]), hijab: pk(["#151518", "#3b1d63", "#0e3a46", "#e7e2d8"]),
    shoes: "#0c0c10", ...U, capColor: U.accent, eyes: "#1a1a1f", headScale: 1.16 };
  if (F && r() < 0.35 && floor !== 2) L.skirt = U.pants;
  return L;
}
const agents = new Map(), pickables = [];
function dress(o, floor) {
  if (o.P) o.g.remove(o.P.p);
  const P = createPerson(lookFor(o.data, floor)); P.p.scale.setScalar(1.55); o.g.add(P.p); o.P = P; o.floorLook = floor;
  // signature: holographic visor + collar ring in tier colour (arena agents don't have these)
  const vm = new THREE.MeshBasicMaterial({ color: UNI[floor].visor, transparent: true, opacity: 0.85, toneMapped: false });
  const visor = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, 24, Math.PI * 0.9), vm); visor.rotation.set(Math.PI / 2, 0, Math.PI * 0.05 + Math.PI); visor.position.set(0, 0.17, -0.02); P.bones.Head.add(visor);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.035, 0.02), vm); band.position.set(0, 0.17, -0.205); P.bones.Head.add(band);
  o.vm = vm;
}
function makeAgent(a) {
  const g = new THREE.Group(); scene.add(g);
  const lamp = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: LAMP.idle, toneMapped: false })); lamp.position.set(0, 3.0, 0); g.add(lamp);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.6, 1.1), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 1.3; hit.userData.id = a.id; g.add(hit); pickables.push(hit);
  const el = document.createElement("div"); el.className = "lbl"; const lb = new CSS2DObject(el); lb.position.y = 3.45; g.add(lb);
  const o = { g, lamp, el, lb, hit, path: [], data: a, ph: Math.random() * 6 }; agents.set(a.id, o); dress(o, a.floor); return o;
}
function target(a) { const s = slot(a.rank); return new THREE.Vector3(s.x, yOf(a.floor), s.z); }
function routeTo(o, to) {
  const from = o.g.position.clone();
  if (Math.abs(from.y - to.y) < 0.1) { o.path = [to]; return; }
  const sx = W / 2 + 2; o.path = [new THREE.Vector3(sx, from.y, 0), new THREE.Vector3(sx, to.y, 0), to];   // walk to the lift, ride, walk to the new desk
}

let data = null, focus = 0, selected = null;
async function load() {
  const r = await fetch("/api/scout"); if (!r.ok) { if (r.status === 401) location.href = "/login"; return; } data = await r.json();
  const seen = new Set();
  for (const a of data.agents) {
    seen.add(a.id); let o = agents.get(a.id);
    if (!o) { o = makeAgent(a); const t = target(a); o.g.position.copy(agents.size > 100 ? t : t); if (data._loaded) { o.g.position.set(W / 2 + 2, -0.5, 0); routeTo(o, t); } }
    else if (o.data.rank !== a.rank || o.data.floor !== a.floor) routeTo(o, target(a));
    o.data = a; o.lamp.material.color.setHex(LAMP[a.act] || LAMP.idle);
    o.el.innerHTML = `<div class="plate" style="--c:${FLOORS[a.floor].c}"><b>#${a.rank}</b>${esc(a.name.replace(/-\d+$/, ""))}<i>${a.judged ? P(a.wr) : "n " + a.n}</i></div>`;
    if (o.floorLook !== a.floor && !o.path.length) dress(o, a.floor);
  }
  for (const [id, o] of agents) if (!seen.has(id)) { scene.remove(o.g); agents.delete(id); }
  data._loaded = true; drawScreens(); panel();
}

/* ---------- live monitors: each desk shows its agent's REAL open positions (live mark price, unrealised PnL) ---------- */
const fmtPx = p => p == null ? "—" : p >= 100 ? p.toFixed(1) : p >= 1 ? p.toFixed(3) : p.toPrecision(3);
function drawScreen(sc, a) {
  const c = sc.ctx, W2 = 384, H2 = 176, en = window.qfLang && qfLang() === "en";
  const gr = c.createLinearGradient(0, 0, 0, H2); gr.addColorStop(0, "#0b1530"); gr.addColorStop(1, "#111f44"); c.fillStyle = gr; c.fillRect(0, 0, W2, H2);
  c.fillStyle = sc.col; c.fillRect(0, 0, W2, 30);
  c.fillStyle = "#0b1020"; c.font = "700 19px Rajdhani, Inter, sans-serif"; c.textBaseline = "middle";
  c.fillText(`#${a.rank} ${a.name.replace(/-\d+$/, "")}`.slice(0, 22), 10, 16);
  c.textAlign = "right"; c.font = "700 15px Rajdhani, Inter, sans-serif"; c.fillText(`${a.g.skill.toUpperCase()} · ${a.g.lev}x`, W2 - 10, 16); c.textAlign = "left";
  const pos = (a.pos || []).filter(p => p.filled), pend = (a.pos || []).filter(p => !p.filled);
  c.font = "600 21px 'JetBrains Mono', monospace";
  if (!pos.length) {
    c.fillStyle = "rgba(226,236,255,.7)"; c.font = "600 20px Inter, sans-serif";
    c.fillText(a.act === "scan" ? (en ? "Scanning market…" : "Memindai pasar…") : (en ? "No open position" : "Tidak ada posisi"), 12, 66);
  }
  pos.slice(0, 3).forEach((p, i) => { const y = 54 + i * 34, up = p.upnl >= 0;
    c.fillStyle = p.side === "L" ? "#34d399" : "#fb7185"; c.font = "700 20px 'JetBrains Mono', monospace"; c.fillText(`${p.side === "L" ? "▲" : "▼"} ${p.base}`.slice(0, 11), 12, y);
    c.fillStyle = "rgba(226,236,255,.75)"; c.font = "600 16px 'JetBrains Mono', monospace"; c.fillText(`${p.lev}x ${fmtPx(p.px)}`, 160, y);
    c.textAlign = "right"; c.fillStyle = up ? "#4ade80" : "#fb7185"; c.font = "700 20px 'JetBrains Mono', monospace"; c.fillText(`${up ? "+" : ""}${(p.roe * 100).toFixed(1)}%`, W2 - 12, y); c.textAlign = "left"; });
  if (pos.length > 3) { c.fillStyle = "rgba(226,236,255,.6)"; c.font = "600 14px Inter"; c.fillText(`+${pos.length - 3} ${en ? "more" : "lagi"}`, 12, 150); }
  // footer: pending orders + equity
  c.fillStyle = "rgba(255,255,255,.08)"; c.fillRect(0, H2 - 28, W2, 28);
  c.font = "600 15px Inter, sans-serif"; c.fillStyle = "rgba(226,236,255,.8)";
  c.fillText(pend.length ? `⏳ ${pend.length} ${en ? "pending order" : "order menunggu"}` : `n ${a.n} · WR ${a.wr == null ? "—" : (a.wr * 100).toFixed(0) + "%"}`, 10, H2 - 14);
  c.textAlign = "right"; c.fillStyle = a.eq >= 1000 ? "#4ade80" : "#fb7185"; c.font = "700 16px 'JetBrains Mono', monospace"; c.fillText(`EQ ${a.eq.toFixed(0)}`, W2 - 10, H2 - 14); c.textAlign = "left";
  sc.tex.needsUpdate = true;
}
function drawScreens() { if (!data) return; for (const a of data.agents) { const sc = screens[a.floor] && screens[a.floor][(a.rank - 1) % 25 + 1]; if (sc) drawScreen(sc, a); } }
addEventListener("qf-lang", () => { drawScreens(); if (selected) select(selected, true); });
const skillSpan = k => `<span class="wq">${esc(k)}<span class="tip">${esc(skillTip(k))}</span></span>`;

/* ---------- panels ---------- */
function floorsUi() {
  $("floors").innerHTML = [[0, "SEMUA LANTAI", "#fff", "Lihat gedung penuh"], ...[4, 3, 2, 1].map(f => [f, `L${f} · ${FLOORS[f].name}`, FLOORS[f].c, FLOORS[f].d])]
    .map(([f, n, c, d]) => `<button data-f="${f}" style="--c:${c}" class="${focus === f ? "on" : ""}"><b>${n}</b><small>${d}</small></button>`).join("");
  for (const b of $("floors").querySelectorAll("button")) b.onclick = () => go(+b.dataset.f);
}
function go(f) {
  focus = f; floorsUi();
  if (!f) { camGoal = { pos: new THREE.Vector3(60, 36, 60), tgt: new THREE.Vector3(0, 11, 0) }; ctl.autoRotate = true; }
  else { const y = yOf(f); camGoal = { pos: new THREE.Vector3(20, y + 19, 34), tgt: new THREE.Vector3(0, y + 1, 0) }; ctl.autoRotate = false; }
}
let camGoal = null;
function row(a) { return `<tr data-id="${a.id}" style="cursor:pointer"><td>#${a.rank}</td><td><span class="sw" style="background:hsl(${a.hue},70%,55%)"></span>${esc(a.name)}</td><td class="v">${a.judged ? P(a.lo) : '<span class="dim">n ' + a.n + "</span>"}</td><td class="v">${P(a.wr)}</td></tr>`; }
function panel() {
  const d = data; $("wk").textContent = d.week; $("jd").textContent = d.judged; $("tt").textContent = d.totalTrades;
  { const eq = d.agents.reduce((s, a) => s + a.eq, 0), start = d.agents.length * 1000, ch = eq - start;   // every agent (incl. new draftees) starts at $1,000
    $("tb").innerHTML = `$${Math.round(eq).toLocaleString("en-US")} <span style="color:${ch >= 0 ? "#2bd67b" : "#ff5d6c"}">${ch >= 0 ? "▲ +" : "▼ "}${(ch / start * 100).toFixed(2)}%</span>`; }
  $("lead").innerHTML = `<table><tr class="dim"><td></td><td>Agent</td><td class="v">Win rate teruji</td><td class="v">WR</td></tr>${d.agents.slice(0, 10).map(row).join("")}</table>` + (d.judged ? "" : `<p class="dim" style="margin:6px 0 0">Belum ada agent dengan n ≥ ${d.minN}: urutan sementara berdasar jumlah trade (n kecil).</p>`);
  for (const tr of $("lead").querySelectorAll("tr[data-id]")) tr.onclick = () => select(tr.dataset.id);
  const L = d.drafts[0];
  if (L) $("draft").innerHTML = `<div>Minggu ${L.week} · ${new Date(L.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</div><div>Dinilai: ${L.judged} · dicoret ${L.cut.length} · masuk ${L.added.length}</div>` +
    (L.cut.length ? `<div style="margin-top:6px" class="down">✂ ${L.cut.map(c => esc(c.name) + " (" + P(c.wr) + ", n " + c.n + ")").join(", ")}</div>` : `<div class="dim">Tidak ada yang dicoret (belum cukup data).</div>`) +
    (L.added.length ? `<div style="margin-top:4px" class="up">＋ ${L.added.map(c => esc(c.name) + (c.parent ? " ← " + esc(c.parent) : " (acak)")).join(", ")}</div>` : "");
  if (d.hof.length) $("hof").innerHTML = d.hof.map(h => `<div>⭐ <b class="gold">${esc(h.name)}</b> <span class="dim">WR ${P(h.wr)} · n ${h.n} · win rate teruji ${P(h.lo)}</span></div>`).join("");
  $("note").textContent = d.note + ` Tiap draft mencoret maks ${d.cutPerDraft} agent yang sudah dinilai dan ada di separuh bawah; 70% pengganti mutasi agent terbaik, 30% acak.`;
  if (selected) select(selected, true);
}
function select(id, quiet) {
  selected = id; const a = data && data.agents.find(x => x.id === id); if (!a) { $("det").style.display = "none"; return; }
  const g = a.g, F = FLOORS[a.floor];
  $("det").style.display = "block";
  $("det").innerHTML = `<h3 style="color:${F.c}">L${a.floor} · ${F.name} · #${a.rank}</h3><div style="font:700 18px Rajdhani,sans-serif;letter-spacing:1px"><span class="sw" style="background:hsl(${a.hue},70%,55%)"></span>${esc(a.name)} <a href="#" id="xdet" class="dim" style="float:right;font-size:12px">tutup</a></div>
    <table><tr><td>Trade selesai</td><td class="v">${a.n}${a.judged ? "" : ' <span class="gold">n kecil</span>'}</td></tr><tr><td>Win rate</td><td class="v">${P(a.wr)}</td></tr><tr><td>Win rate teruji</td><td class="v">${P(a.lo)}</td></tr>
    <tr><td>Profit factor</td><td class="v">${a.pf == null ? "—" : a.pf.toFixed(2)}</td></tr><tr><td>Saldo (modal $1000)</td><td class="v ${(a.balance ?? a.eq) >= 1000 ? "up" : "down"}">$${(a.balance ?? a.eq).toFixed(2)}</td></tr><tr><td>Equity + posisi</td><td class="v ${a.eq >= 1000 ? "up" : "down"}">$${a.eq.toFixed(2)}</td></tr>
    <tr><td>Academy</td><td class="v">${a.academy ? `${esc(a.academy.verdict)}${a.academy.ipk != null ? ` · IPK <b class="${a.academy.ipk >= 3.85 ? "up" : "down"}">${a.academy.ipk.toFixed(2)}</b>` : ""}` : '<span class="dim">belum masuk</span>'}</td></tr><tr><td>Posisi / order</td><td class="v">${a.open} / ${a.pending}</td></tr>
    <tr><td>Skill · lev</td><td class="v">${skillSpan(g.skill)} · ${g.lev}x</td></tr><tr><td>Entry · exit · SL</td><td class="v">${g.entry} · ${g.exit} · ${g.sl === "atr" ? "ATR×" + g.atrK : "sinyal"}</td></tr><tr><td>Skor min · scan</td><td class="v">${g.minScore} · ${g.scanMin}m</td></tr>
    <tr><td>Asal</td><td class="v">${a.origin}${a.parent ? " ← " + esc(a.parent.name) : ""} · mg ${a.week}</td></tr></table>
    <h3 style="margin:10px 0 4px">📈 Saldo Tower → Academy</h3><canvas id="balcv" style="width:100%;height:92px;display:block"></canvas>
    <h3 style="margin:10px 0 4px">📺 Posisi terbuka (live)</h3>${(a.pos || []).filter(p => p.filled).map(p => `<div style="display:flex;justify-content:space-between;font:600 12px 'JetBrains Mono',monospace"><span class="${p.side === "L" ? "up" : "down"}">${p.side === "L" ? "▲ LONG" : "▼ SHORT"} ${esc(p.base)} ${p.lev}x</span><span class="dim">${fmtPx(p.entry)} → ${fmtPx(p.px)}</span><span class="${p.upnl >= 0 ? "up" : "down"}">${p.upnl >= 0 ? "+" : ""}${p.upnl.toFixed(2)} (${(p.roe * 100).toFixed(1)}%)</span></div>`).join("") || '<div class="dim">Tidak ada posisi terbuka.</div>'}
    <div style="margin-top:6px">${a.last.map(t => `<span class="${t.net >= 0 ? "up" : "down"}" style="margin-right:8px">${esc(t.base)}${t.side === "S" ? "↓" : "↑"} ${t.why}</span>`).join("") || '<span class="dim">Belum ada trade selesai.</span>'}</div>`;
  requestAnimationFrame(() => drawBal($("balcv"), a.bal, a.academy && a.academy.curve));
  $("xdet").onclick = e => { e.preventDefault(); selected = null; $("det").style.display = "none"; };
  if (!quiet) { const o = agents.get(id); if (o) { const p = o.g.position; camGoal = { pos: new THREE.Vector3(p.x + 9, p.y + 7, p.z + 11), tgt: new THREE.Vector3(p.x, p.y + 1.5, p.z) }; ctl.autoRotate = false; } }
}

/* ---------- interaction ---------- */
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
function hit(e) { mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mouse, cam); const h = ray.intersectObjects(pickables, false)[0]; return h && h.object.userData.id; }
canvas.addEventListener("pointermove", e => { const id = hit(e), a = id && data && data.agents.find(x => x.id === id), t = $("tip");
  if (!a) { t.style.display = "none"; canvas.style.cursor = ""; return; } canvas.style.cursor = "pointer";
  t.style.display = "block"; t.style.left = e.clientX + 14 + "px"; t.style.top = e.clientY + 14 + "px";
  t.innerHTML = `<b>#${a.rank} ${esc(a.name)}</b><br>${esc(a.g.skill)} · ${a.g.lev}x · ${a.open} pos<br>n ${a.n} · WR ${P(a.wr)}${a.judged ? "" : " · n kecil"}<br><span style="opacity:.75">${esc(skillTip(a.g.skill))}</span>`; });
canvas.addEventListener("click", e => { const id = hit(e); if (id) select(id); });
canvas.addEventListener("pointerdown", () => { camGoal = null; });
addEventListener("keydown", e => { if (/^[0-4]$/.test(e.key)) go(+e.key); });

/* ---------- loop ---------- */
function resize() { renderer.setSize(innerWidth, innerHeight, false); comp.setSize(innerWidth, innerHeight); lab.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();
const clock = new THREE.Clock(); let frameNo = 0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  frameNo++;
  for (const o of agents.values()) {
    const moving = o.path.length > 0;
    if (moving) { const to = o.path[0], p = o.g.position, d = to.clone().sub(p), L = d.length(), riding = Math.abs(d.y) > 0.05, sp = (riding ? 7 : 4.5) * dt;
      if (L <= sp) { p.copy(to); o.path.shift(); if (!o.path.length && o.floorLook !== o.data.floor) dress(o, o.data.floor); } else { p.add(d.multiplyScalar(sp / L)); if (!riding) o.g.lookAt(to.x, p.y, to.z); }
      o.walk = (o.walk || 0) + dt * (riding ? 0 : 8); }
    else o.g.rotation.y += (Math.PI - o.g.rotation.y) * 0.08;
    // pose at ~20 fps per agent (staggered) to keep 100 rigs cheap
    if (o.P && (moving || (frameNo + o.data.rank) % 3 === 0)) {
      const act = o.data.act, ph = o.ph;
      if (moving) o.P.pose(o.path.length && Math.abs(o.path[0].y - o.g.position.y) > 0.05 ? "stand" : "walk", t, { phase: o.walk });
      else if (act === "win" && o.data.last[0] && Date.now() - o.data.last[0].at < 90000) o.P.pose("cheer", t, { seatY: 0.55 });
      else o.P.pose("sitType", t, { typing: act === "scan" ? 16 : 6, seatY: 0.49, headYaw: act === "scan" ? Math.sin(t * 2.2 + ph) * 0.45 : Math.sin(t * 0.5 + ph) * 0.15, headPitch: act === "loss" ? 0.25 : -0.05 });
    }
    o.lamp.rotation.y = t * 2; o.lamp.position.y = 3.0 + Math.sin(t * 2 + o.ph) * 0.06;
    if (o.vm) o.vm.opacity = 0.65 + Math.sin(t * 3 + o.ph) * 0.25;
    if (!moving) o.g.position.y = yOf(o.data.floor) + Math.sin(t * 1.3 + o.ph) * 0.008; // tiny breathing bob, hands stay on the desk
  }
  for (const o of agents.values()) o.lb.visible = (focus && o.data.floor === focus) || o.data.id === selected;
  for (const f of [1, 2, 3, 4]) { const fo = floorObjs[f]; fo.glow.material.opacity = 0.75 + Math.sin(t * 1.5 + f) * 0.15; if (fo.accent) fo.accent.intensity = 22 + Math.sin(t * 1.1 + f * 1.7) * 7; }
  floorObjs.crown.rotation.z = t * 0.3;
  floorObjs.crown.scale.setScalar(1 + Math.sin(t * 0.8) * 0.015); // smoother breathing halo on L4
  for (const u of scenery) u(t);
  holoRings[0].rotation.z = t * 0.15; holoRings[1].rotation.z = -t * 0.12; if (window.__motes) window.__motes.rotation.y = t * 0.02;
  for (const p of promoParticles) { p.m.position.y = ((t * p.spd + p.ph) % (H * 4)); p.m.material.opacity = 0.55 + Math.sin(t * 4 + p.ph) * 0.35; }
  if (camGoal) { cam.position.lerp(camGoal.pos, 0.05); ctl.target.lerp(camGoal.tgt, 0.05); if (cam.position.distanceTo(camGoal.pos) < 0.3) camGoal = null; }
  if (data) { const s = Math.max(0, data.nextDraftAt - Date.now()) / 1000; $("cd").textContent = `${Math.floor(s / 86400)}h ${Math.floor(s % 86400 / 3600)}j ${Math.floor(s % 3600 / 60)}m`; }
  ctl.update(); comp.render(); lab.render(scene, cam); requestAnimationFrame(frame);
}
/* auto camera tour (presentation): Elite → Pro → Challenger → Rookie → whole tower, 9 s each; any drag/click stops it */
let tourT = null;
function setTour(on) {
  clearInterval(tourT); tourT = null; $("btn-tour").classList.toggle("on", on); $("btn-tour").textContent = on ? "⏹ STOP TUR" : "🎥 TUR OTOMATIS";
  if (!on) return; const seq = [4, 3, 2, 1, 0]; let i = 0; const step = () => { go(seq[i++ % seq.length]); if (focus === 0) ctl.autoRotate = true; }; step(); tourT = setInterval(step, 9000);
}
$("btn-tour").onclick = () => setTour(!tourT);
canvas.addEventListener("pointerdown", () => { if (tourT) setTour(false); });
addEventListener("keydown", e => { if ((e.key === "t" || e.key === "T") && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) setTour(!tourT); });
function toggleTV() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.();
}
document.addEventListener("fullscreenchange", () => { const on = !!document.fullscreenElement; $("btn-tv").classList.toggle("on", on); $("btn-tv").textContent = on ? "⛶ KELUAR" : "⛶ LAYAR PENUH"; });
addEventListener("keydown", e => { if ((e.key === "f" || e.key === "F") && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) toggleTV(); });
$("btn-tv").onclick = toggleTV;
window.__tower = { agents, cam, ctl, go, select, step: frame };
floorsUi(); load(); setInterval(load, 15000); frame();
