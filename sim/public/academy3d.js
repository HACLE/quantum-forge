// Academy 3D campus (bright, futuristic). Facilities: gate from the Scout Tower -> classroom -> skill library -> exam hall -> graduation stage.
// People shown are ONLY real Academy candidates from /api/academy (Tower agents with >= 5 days + passed). No fake agents or numbers.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { createPerson } from "/people.js?v=book2";
import * as SCN from "/scenery.js";

const canvas = document.getElementById("campus3d"), wrap = canvas.parentElement, emptyEl = document.getElementById("campusEmpty");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.8;
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0x070b1c, 60, 240);
const cam = new THREE.PerspectiveCamera(44, 1, 0.5, 600); cam.position.set(-2, 15, 33);
const ctl = new OrbitControls(cam, canvas); ctl.target.set(-2, 1.5, -2); ctl.enableDamping = true; ctl.autoRotate = true; ctl.autoRotateSpeed = 0.18; ctl.maxPolarAngle = Math.PI; ctl.minDistance = 9; ctl.maxDistance = 60;
const lab = new CSS2DRenderer(); lab.domElement.style.cssText = "position:absolute;inset:0;pointer-events:none"; wrap.appendChild(lab.domElement);
// phone: the campus is ~4x narrower, so 3D labels collided — shrink them there (desktop unchanged)
document.head.insertAdjacentHTML("beforeend", "<style>.lbl-sm>div{font-size:7px!important;letter-spacing:.4px!important;padding:1px 5px!important;gap:3px!important}.lbl-sm>div>i{width:4px!important;height:4px!important}.lbl-md>[data-minor]{display:none!important}</style>");

// bright sky dome
scene.add(new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: "varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: "varying vec3 v;void main(){float h=clamp(v.y*.5+.5,0.,1.);vec3 c=mix(vec3(.05,.08,.18),vec3(.01,.015,.05),smoothstep(.5,1.,h));c=mix(vec3(.10,.12,.26),c,smoothstep(.45,.6,h));gl_FragColor=vec4(c,1.);}" })));
scene.add(new THREE.HemisphereLight(0xb8ccff, 0x10162c, 0.85));
const sun = new THREE.DirectionalLight(0xfff6e0, 1.5); sun.position.set(20, 40, 25); scene.add(sun);
const rim = new THREE.DirectionalLight(0x7fc8ff, 2.2); rim.position.set(-25, 18, -25); scene.add(rim);

// ground: light deck + cyan grid
{ const g = new THREE.Mesh(new THREE.CircleGeometry(150, 72), new THREE.MeshStandardMaterial({ color: 0x0d1428, metalness: 0.5, roughness: 0.45 })); g.rotation.x = -Math.PI / 2; g.position.y = -0.03; scene.add(g);
  const grid = new THREE.GridHelper(160, 80, 0xc9a24b, 0x2a3a66); grid.position.y = 0; grid.material.transparent = true; grid.material.opacity = 0.3; scene.add(grid); }

const glow = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, toneMapped: false });
const ZONES = { gate: { x: -25, c: 0x7cc4f5, hex: "#38bdf8", t: "GERBANG · dari Scout Tower (≥ 5 hari)" }, kelas: { x: -14.5, c: 0x6f9bf2, hex: "#6f9bf2", t: "RUANG KELAS" },
  lib: { x: -3.5, c: 0x8b7cf6, hex: "#8b7cf6", t: "PERPUSTAKAAN SKILL" }, exam: { x: 7.5, c: 0xc9a24b, hex: "#c9a24b", t: "RUANG UJIAN" }, podium: { x: 18.5, c: 0x34d399, hex: "#34d399", t: "PANGGUNG WISUDA" } };
const spinners = [];
// elegant label: dark glass pill, white text, one small colour dot
function pill(text, hex, size = 12) { const el = document.createElement("div"); el.style.cssText = `font:700 ${size}px Rajdhani,sans-serif;letter-spacing:1.6px;color:#fff;background:rgba(13,20,40,.86);border:1px solid rgba(255,255,255,.22);padding:3px 11px 3px 9px;border-radius:999px;white-space:nowrap;box-shadow:0 6px 16px -8px rgba(13,20,40,.8);display:flex;align-items:center;gap:6px`;
  el.innerHTML = `<i style="width:7px;height:7px;border-radius:50%;background:${hex};box-shadow:0 0 8px ${hex}"></i>`; el.append(text); return new CSS2DObject(el); }
// black marble with gold veins (same family as the Arena floor), procedural: no image download
function marbleTex(base = "#0b0c0f", vein = "rgba(214,178,94,", n = 30, size = 1024) {
  const c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d"); x.fillStyle = base; x.fillRect(0, 0, size, size);
  for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.025})`; const r = Math.random() * 40 + 8; x.beginPath(); x.arc(Math.random() * size, Math.random() * size, r, 0, 7); x.fill(); }
  for (let i = 0; i < n; i++) { x.strokeStyle = vein + (0.25 + Math.random() * 0.45) + ")"; x.lineWidth = 0.6 + Math.random() * 1.8; x.beginPath(); let px = Math.random() * size, py = Math.random() * size; x.moveTo(px, py);
    for (let k = 0; k < 10; k++) { px += (Math.random() - 0.5) * 160; py += (Math.random() - 0.3) * 120; x.lineTo(px, py); } x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const MARBLE = marbleTex(); MARBLE.repeat.set(1.2, 1.2);
const marbleMat = new THREE.MeshPhysicalMaterial({ map: MARBLE, roughness: 0.3, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.2 });
function facility(z, W = 9.6, D = 10) {
  const g = new THREE.Group(); g.position.set(z.x, 0, -2); scene.add(g);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(W, 0.35, D), marbleMat); deck.position.y = 0.17; g.add(deck);
  // room lighting: warm ceiling light + 4 glowing ceiling bulbs so the room isn't dark
  const lamp = new THREE.PointLight(0xffe6c0, 45, 16, 1.6); lamp.position.set(0, 5.2, 0); g.add(lamp);
  const fill = new THREE.PointLight(z.c, 14, 12, 1.8); fill.position.set(0, 3, D / 2 - 1); g.add(fill);
  for (const [bx, bz] of [[-W / 4, -D / 4], [W / 4, -D / 4], [-W / 4, D / 4], [W / 4, D / 4]]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), glow(0xfff0c8)); b.position.set(bx, 4.6, bz); g.add(b);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.4, 4), glow(0xc9a24b, 0.8)); cord.position.set(bx, 5.35, bz); g.add(cord); }
  const edge = new THREE.Mesh(new THREE.BoxGeometry(W + 0.25, 0.1, D + 0.25), glow(z.c, 0.9)); edge.position.y = 0.02; g.add(edge);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(W, 4.2), new THREE.MeshBasicMaterial({ color: z.c, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })); wall.position.set(0, 2.45, -D / 2); g.add(wall);
  const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(W, 4.2)), new THREE.LineBasicMaterial({ color: z.c })); frame.position.copy(wall.position); g.add(frame);
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.6, 10), glow(z.c, 0.85)); p.position.set(sx * W / 2, 2.3, -D / 2); g.add(p); }
  const holo = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.05, 8, 40), glow(z.c, 0.9)); holo.position.set(0, 5.6, -D / 2); g.add(holo); spinners.push(holo);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), glow(z.c)); core.position.copy(holo.position); g.add(core); spinners.push(core);
  const l = pill(z.t, z.hex); l.position.set(0, 6.9, -D / 2); g.add(l);
  return g;
}
const G = { kelas: facility(ZONES.kelas), lib: facility(ZONES.lib), exam: facility(ZONES.exam), podium: facility(ZONES.podium) };
// entry gate (the only way in is from the Scout Tower)
{ const z = ZONES.gate, g = new THREE.Group(); g.position.set(z.x, 0, 3); scene.add(g);
  const arch = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.14, 10, 48, Math.PI), glow(z.c)); arch.rotation.y = Math.PI / 2; g.add(arch);
  const arch2 = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.05, 8, 48, Math.PI), glow(z.c, 0.6)); arch2.rotation.y = Math.PI / 2; g.add(arch2);
  const l = pill(z.t, z.hex, 11); l.position.set(0, 3.6, 0); g.add(l); }
// glowing walkway from the gate past every facility
{ const w = new THREE.Mesh(new THREE.BoxGeometry(50, 0.06, 1.6), glow(0xffffff, 0.8)); w.position.set(-3, 0.04, 5); scene.add(w);
  for (let i = 0; i < 12; i++) { const a = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 3), glow(0xc9a24b, 0.9)); a.rotation.z = -Math.PI / 2; a.position.set(-26 + i * 4, 0.12, 5); a.scale.y = 1; scene.add(a); spinners.push({ arrow: a, base: -26 + i * 4 }); } }

/* scenery: horizon city, clouds, reflecting pool with a holo globe, trees, lamp posts, drones */
const scenery = [SCN.skyline(scene, { inner: 130, outer: 230, count: 70, seed: 11 }), SCN.clouds(scene, { y: 60, spread: 220, seed: 5 }),
  SCN.pool(scene, { rect: [30, 7], pos: [-3, 0, 11] }), SCN.holoGlobe(scene, { pos: [-3, 3.4, 11], r: 1.7 }),
  SCN.trees(scene, [[-27, -9, 1.3], [-21, -10, 1.6], [24, -10, 1.5], [28, -4, 1.2], [-30, 9, 1.4], [25, 9, 1.5], [-20, 16, 1.2], [14, 16, 1.3], [-3, -12, 1.7], [9, -12, 1.4], [-14, -12, 1.4]]),
  SCN.lamps(scene, [-24, -18, -12, -6, 0, 6, 12, 18].flatMap(x => [[x, 6.3], [x, 3.7]])), SCN.drones(scene, { count: 5, radius: 26, y: 9, center: [-3, 0, 0] })];
{ const col = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 1.2, 24), new THREE.MeshPhysicalMaterial({ color: 0x161d33, metalness: 0.3, roughness: 0.2, clearcoat: 1 })); col.position.set(-3, 0.6, 11); scene.add(col); }

/* desks (classroom + exam hall): always there, people only when real candidates exist */
const deskMat = new THREE.MeshStandardMaterial({ color: 0x2a3142, metalness: 0.45, roughness: 0.35 }), chairMat = new THREE.MeshStandardMaterial({ color: 0x475a86, roughness: 0.5 });
const deskGeo = new THREE.BoxGeometry(1.7, 0.08, 0.9), legGeo = new THREE.BoxGeometry(0.07, 0.75, 0.8), scrGeo = new THREE.PlaneGeometry(0.95, 0.5), seatGeo = new THREE.BoxGeometry(0.7, 0.1, 0.65), backGeo = new THREE.BoxGeometry(0.66, 0.5, 0.08);
const seatPos = i => new THREE.Vector3(((i % 4) - 1.5) * 2.15, 0.35, -2.6 + Math.floor(i / 4) * 2.6);
const podGeo = new THREE.CylinderGeometry(1.05, 1.05, 0.06, 40), haloGeo = new THREE.RingGeometry(1.0, 1.08, 56), podMat = new THREE.MeshPhysicalMaterial({ color: 0x2a3350, metalness: 0.3, roughness: 0.25, clearcoat: 1 });
const poolMat = new THREE.MeshBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0.07, depthWrite: false, toneMapped: false }), poolGeo = new THREE.CircleGeometry(0.9, 32);
function desks(group, color, n = 8) { const haloMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: 0.9 });
  for (let i = 0; i < n; i++) { const s = seatPos(i);
  const pod = new THREE.Mesh(podGeo, podMat); pod.position.set(s.x, s.y + 0.03, s.z + 0.35); group.add(pod);
  const halo = new THREE.Mesh(haloGeo, haloMat); halo.rotation.x = -Math.PI / 2; halo.position.set(s.x, s.y + 0.07, s.z + 0.35); group.add(halo);
  const pl = new THREE.Mesh(poolGeo, poolMat); pl.rotation.x = -Math.PI / 2; pl.position.set(s.x, s.y + 0.075, s.z + 0.35); group.add(pl);
  const top = new THREE.Mesh(deskGeo, deskMat); top.position.set(s.x, s.y + 0.78, s.z + 0.75); group.add(top);
  for (const k of [-1, 1]) { const leg = new THREE.Mesh(legGeo, deskMat); leg.position.set(s.x + k * 0.75, s.y + 0.38, s.z + 0.75); group.add(leg); }
  const scr = new THREE.Mesh(scrGeo, glow(color, 0.75)); scr.material.side = THREE.DoubleSide; scr.position.set(s.x, s.y + 1.12, s.z + 1.08); scr.rotation.y = Math.PI; group.add(scr);
  const seat = new THREE.Mesh(seatGeo, chairMat); seat.position.set(s.x, s.y + 0.48, s.z); group.add(seat);
  const back = new THREE.Mesh(backGeo, chairMat); back.position.set(s.x, s.y + 0.78, s.z - 0.36); group.add(back); } }
desks(G.kelas, ZONES.kelas.c, 12); desks(G.exam, ZONES.exam.c, 12);   // 12 + 12 seats: the Elite floor (max 25 candidates) fits at once
// library reading corner: 10 stools for the Tower's top 10 (they come here to read when they are idle)
const readPos = i => new THREE.Vector3(((i % 5) - 2) * 1.8, 0.35, 2.3 + Math.floor(i / 5) * 1.5);
for (let i = 0; i < 10; i++) { const s = readPos(i), st = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.28, 0.42, 16), chairMat); st.position.set(s.x, s.y + 0.21, s.z); G.lib.add(st); }
// exam hall scanner ring
const scan = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.04, 8, 64), glow(ZONES.exam.c, 0.8)); scan.rotation.x = Math.PI / 2; G.exam.add(scan);
// graduation stage
{ const g = G.podium; const st = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.9, 0.7, 40), new THREE.MeshPhysicalMaterial({ color: 0x161d33, metalness: 0.3, roughness: 0.2, clearcoat: 1 })); st.position.y = 0.7; g.add(st);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.07, 8, 64), glow(ZONES.podium.c)); ring.rotation.x = Math.PI / 2; ring.position.y = 1.06; g.add(ring);
  const arch = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.12, 10, 48, Math.PI), glow(ZONES.podium.c)); arch.position.set(0, 1.0, -2.2); g.add(arch);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 2.6, 9, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })); beam.position.y = 5.4; g.add(beam); }

/* library shelves: one glowing book per skill that is really present in the Scout Tower */
const shelfGroup = new THREE.Group(); G.lib.add(shelfGroup);
const BOOK = [0x7cc4f5, 0x8b7cf6, 0xc9a24b, 0x34d399, 0xe6eefb, 0x6f9bf2];
let libKey = "";
function buildLibrary(skills) {
  const list = Object.entries(skills || {}).sort((a, b) => b[1] - a[1]).slice(0, 10), key = JSON.stringify(list); if (key === libKey) return; libKey = key;
  while (shelfGroup.children.length) { const c = shelfGroup.children[0]; if (c.element) c.element.remove(); shelfGroup.remove(c); }
  list.forEach(([k, n], i) => { const col = i % 5, row = Math.floor(i / 5), x = (col - 2) * 1.8, z = -3.4 + row * 3.4;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.5, 0.35), new THREE.MeshStandardMaterial({ color: 0x232b40, metalness: 0.4, roughness: 0.4 })); frame.position.set(x, 1.6, z); shelfGroup.add(frame);
    for (let b = 0; b < 3; b++) { const book = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.42, 0.12), glow(BOOK[(i + b) % BOOK.length], 0.95)); book.position.set(x, 0.95 + b * 0.68, z + 0.2); shelfGroup.add(book); }
    const el = document.createElement("div"); el.style.cssText = "font:600 9.5px Inter,sans-serif;color:#0f172a;background:rgba(255,255,255,.9);padding:1px 6px;border-radius:5px;white-space:nowrap;border:1px solid rgba(139,124,246,.5)";
    el.textContent = `${k} · ${n}`; el.dataset.minor = 1; const o = new CSS2DObject(el); o.position.set(x, 3.15, z); shelfGroup.add(o); });
}

/* people = real candidates only */
const LOOK = { lib: { outfit: "hoodie", top: "#8b7cf6", shirt: "#f5f2ff", pants: "#3b3470", accent: "#8b7cf6" }, kelas: { outfit: "hoodie", top: "#6f9bf2", shirt: "#eef4ff", pants: "#2b3f73", accent: "#6f9bf2" }, exam: { outfit: "techwear", top: "#d9b65c", sleeve: "#e6cb85", shirt: "#fffaf0", pants: "#5e4a1c", accent: "#c9a24b" },
  podium: { outfit: "blazer", jacket: "#2fae82", shirt: "#f2fff9", pants: "#1e5a45", accent: "#34d399" } };
const SKIN = ["#f1c9a5", "#e8b48f", "#d9a37a", "#b98058", "#8d5a3b", "#6b4226", "#f6d7bf"], HAIR = ["#1b1410", "#3b2414", "#6b4a2b", "#b8893b", "#d9d2c5", "#2b3a67", "#7c3aed"];
const HS = { male: ["short", "spiky", "undercut", "messy", "side"], female: ["bob", "long", "ponytail", "bun", "braids"] };
function rng(seed) { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507), h = Math.imul(h ^ (h >>> 13), 3266489909), (h ^= h >>> 16) >>> 0) / 4294967296); }
function lookFor(id, base) { const r = rng(id), F = r() < 0.45, pk = xs => xs[Math.floor(r() * xs.length)];
  return { gender: F ? "female" : "male", skin: pk(SKIN), hair: pk(HAIR), hair2: pk(HAIR), style: pk(HS[F ? "female" : "male"]), shoes: "#1f2937", eyes: "#1a1a1f", headScale: 1.16, capColor: base.accent, ...base }; }
const people = new Map(), pickables = [], caps = [];
function removePerson(id) { const o = people.get(id); if (!o) return; if (o.lbl.element) o.lbl.element.remove(); scene.remove(o.g); const i = pickables.indexOf(o.hit); if (i >= 0) pickables.splice(i, 1); people.delete(id); }
function setPerson(c, zone, pos) {
  let o = people.get(c.id);
  if (o && o.zone !== zone) { removePerson(c.id); o = null; }
  if (!o) { const g = new THREE.Group(); g.position.copy(pos); g.rotation.y = Math.PI; scene.add(g);
    const P = createPerson(lookFor(c.id, LOOK[zone])); P.p.scale.setScalar(1.45); g.add(P.p);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.6, 1.1), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 1.3; hit.userData.id = c.id; g.add(hit); pickables.push(hit);
    const lbl = pill(c.label || c.id.replace(/-\d+$/, ""), ZONES[zone].hex, 10); lbl.element.dataset.minor = 1; lbl.position.y = 3.1; g.add(lbl);
    o = { g, P, hit, lbl, zone, ph: Math.random() * 6 }; people.set(c.id, o);
    if (zone === "podium") { const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.5), new THREE.MeshStandardMaterial({ color: 0x111827 })); m.position.copy(pos); m.position.y += 2.6; scene.add(m); caps.push({ m, t: 0, s: m.position.clone(), vx: (Math.random() - 0.5) * 2 }); } }
  o.target = pos; o.cand = c;
}
const todayWIB = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
async function load() {
  let r; try { r = await fetch("/api/academy"); } catch (_) { return; }
  if (!r.ok) { if (r.status === 401) location.href = "/login"; return; }
  const d = await r.json(), A = d.latest && d.latest.academy, C = (A && A.tower && A.candidates) || [];
  buildLibrary(A && A.tower && A.tower.skills);
  emptyEl.style.display = C.length ? "none" : "flex";
  const seen = new Set(), today = todayWIB(), idx = { kelas: 0, exam: 0, podium: 0 }, nGrad = Math.max(1, C.filter(c => c.graduated).length);
  for (const c of C) { seen.add(c.id);
    const zone = c.graduated ? "podium" : c.checkedDay === today ? "exam" : "kelas", i = idx[zone]++;
    let pos; if (zone === "podium") { const a = (i / nGrad) * Math.PI * 1.2 - Math.PI * 0.6; pos = new THREE.Vector3(ZONES.podium.x + Math.sin(a) * 2.3, 1.05, -2 + Math.cos(a) * 1.6); }
    else { pos = seatPos(i); pos.x += ZONES[zone].x; pos.z += -2; pos.y = 0.35; }
    if (zone === "podium" && c.ipk) c.label = `🎓 ${c.id.replace(/-\d+$/, "")} · IPK ${c.ipk.ipk.toFixed(2)}`;
    setPerson(c, zone, pos); }
  drawIpkBoard(d.graduates || []);
  // Tower top 10 that are free right now (no open position, not scanning) sit in the library and read. Real Tower state, display only.
  try { const rs = await fetch("/api/scout"); if (rs.ok) { const sc = await rs.json(); let k = 0;
    for (const a of sc.agents.filter(a => a.rank <= 10)) { if (a.open > 0 || a.act === "scan") continue;   // free = no position running and not scanning
      const id = "tower:" + a.id, pos = readPos(k++); pos.x += ZONES.lib.x; pos.z += -2; seen.add(id);
      setPerson({ id, label: `#${a.rank} ${a.name.replace(/-\d+$/, "")} 📖` }, "lib", pos); } } } catch (_) {}
  for (const id of [...people.keys()]) if (!seen.has(id)) removePerson(id);
}

/* all-time GPA board behind the graduation stage (real alumni only; empty until the first graduate) */
const ipkCv = document.createElement("canvas"); ipkCv.width = 1024; ipkCv.height = 640;
const ipkTex = new THREE.CanvasTexture(ipkCv); ipkTex.colorSpace = THREE.SRGBColorSpace;
{ const b = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4), new THREE.MeshBasicMaterial({ map: ipkTex, transparent: true }));
  b.position.set(ZONES.podium.x, 3.2, -6.9); scene.add(b);
  const fr = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(6.5, 4.1)), new THREE.LineBasicMaterial({ color: ZONES.podium.c })); fr.position.copy(b.position); scene.add(fr); }
let ipkKey = null;
function drawIpkBoard(grads) {
  const top = grads.filter(g => g.ipk != null).sort((a, b) => b.ipk - a.ipk || a.bornAt - b.bornAt).slice(0, 6), key = JSON.stringify(top.map(g => [g.id, g.ipk]));
  if (key === ipkKey) return; ipkKey = key;
  const x = ipkCv.getContext("2d"), W = ipkCv.width, H = ipkCv.height, en = (() => { try { return localStorage.getItem("qf-lang") === "en"; } catch (_) { return false; } })();
  x.clearRect(0, 0, W, H); x.fillStyle = "rgba(8,12,24,.92)"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#34d399"; x.font = "700 50px Rajdhani,sans-serif"; x.textAlign = "center"; x.fillText(en ? "🏆 HIGHEST GPA OF ALL TIME" : "🏆 IPK TERTINGGI SEPANJANG MASA", W / 2, 72);
  x.fillStyle = "rgba(255,255,255,.55)"; x.font = "500 26px Rajdhani,sans-serif"; x.fillText(en ? "graduation needs GPA ≥ 3.85 of 4.00" : "syarat lulus IPK ≥ 3.85 dari 4.00", W / 2, 112);
  if (!top.length) { x.fillStyle = "rgba(255,255,255,.7)"; x.font = "600 36px Rajdhani,sans-serif"; x.fillText(en ? "No graduates yet" : "Belum ada wisudawan", W / 2, 330); }
  top.forEach((g, i) => { const y = 180 + i * 72; x.textAlign = "left"; x.fillStyle = i === 0 ? "#E8C35A" : "#fff"; x.font = "700 38px Rajdhani,sans-serif";
    x.fillText(`${i + 1}. ${String(g.id).replace(/-\d+$/, "")}`, 70, y); x.textAlign = "right"; x.fillText(g.ipk.toFixed(2), W - 70, y);
    x.fillStyle = "rgba(255,255,255,.5)"; x.font = "500 22px Rajdhani,sans-serif"; x.fillText(`${g.day || ""}${g.balance != null ? " · $" + Math.round(g.balance).toLocaleString("en-US") : ""}`, W - 200, y); });
  ipkTex.needsUpdate = true;
}

/* interaction */
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
const pick = e => { const b = canvas.getBoundingClientRect(); mouse.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(mouse, cam); const h = ray.intersectObjects(pickables, false)[0]; return h && h.object.userData.id; };
canvas.addEventListener("click", e => { const id = pick(e); if (id && !id.startsWith("tower:")) window.focusCandidateCard?.(id); });
canvas.addEventListener("pointermove", e => { canvas.style.cursor = pick(e) ? "pointer" : ""; });
canvas.addEventListener("pointerdown", () => { ctl.autoRotate = false; });

/* loop (45 fps cap) */
function resize() { const w = wrap.clientWidth, h = canvas.clientHeight || 420; renderer.setSize(w, h, false); lab.setSize(w, h); lab.domElement.classList.toggle("lbl-sm", w < 600); lab.domElement.classList.toggle("lbl-md", w < 900); cam.aspect = w / h; cam.updateProjectionMatrix(); }
addEventListener("resize", resize); document.addEventListener("fullscreenchange", () => setTimeout(resize, 150)); resize();
const clock = new THREE.Clock(); let last = 0;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(); if (now - last < 1000 / 45) return; last = now;
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  for (const s of spinners) { if (s.arrow) { s.arrow.position.x = s.base + ((t * 1.6) % 4); s.arrow.material.opacity = 0.5 + 0.4 * Math.sin(t * 3 + s.base); } else { s.rotation.y = t * 0.9; s.rotation.x = Math.sin(t * 0.6) * 0.4; } }
  for (const u of scenery) u(t);
  scan.position.y = 0.6 + (Math.sin(t * 0.9) * 0.5 + 0.5) * 2.6;
  for (const o of people.values()) {
    o.g.position.lerp(o.target, 0.08); o.g.position.y = o.target.y + Math.sin(t * 1.3 + o.ph) * 0.03;
    if (o.zone === "podium") o.P.pose("stand", t, {});
    else if (o.zone === "lib") o.P.pose("sitRead", t, { seatY: 0.44, headYaw: Math.sin(t * 0.3 + o.ph) * 0.12 });
    else o.P.pose("sitType", t, { typing: o.zone === "exam" ? 14 : 6, seatY: 0.49, headYaw: Math.sin(t * 0.5 + o.ph) * 0.2, headPitch: -0.05 });
  }
  for (let i = caps.length - 1; i >= 0; i--) { const c = caps[i]; c.t += dt; c.m.position.set(c.s.x + c.vx * c.t, c.s.y + 6 * c.t - 4.9 * c.t * c.t, c.s.z); c.m.rotation.x += dt * 7; c.m.rotation.z += dt * 5; if (c.t > 1.6) { scene.remove(c.m); caps.splice(i, 1); } }
  if (tourGoal) { cam.position.lerp(tourGoal.pos, 0.04); ctl.target.lerp(tourGoal.tgt, 0.04); }
  ctl.update(); renderer.render(scene, cam); lab.render(scene, cam);
}
/* auto camera tour (presentation): every room in turn, 8 s each; any drag stops it */
const TOUR = ["gate", "kelas", "lib", "exam", "podium"]; let tourT = null, tourGoal = null;
function tourTo(z) { const x = ZONES[z].x; tourGoal = { pos: new THREE.Vector3(x + 4, 9, 16), tgt: new THREE.Vector3(x, 1.6, -2) }; }
function setTour(on) { const b = document.getElementById("btn-tour"); clearInterval(tourT); tourT = null; tourGoal = null;
  if (b) { b.classList.toggle("on", on); b.textContent = on ? "⏹ STOP TUR" : "🎥 TUR OTOMATIS"; }
  if (!on) return; ctl.autoRotate = false; let i = 0; const step = () => tourTo(TOUR[i++ % TOUR.length]); step(); tourT = setInterval(step, 8000); }
document.getElementById("btn-tour")?.addEventListener("click", () => setTour(!tourT));
canvas.addEventListener("pointerdown", () => { if (tourT) setTour(false); });
addEventListener("keydown", e => { if ((e.key === "t" || e.key === "T") && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) setTour(!tourT); });
window.__campusReload = load;
load(); setInterval(load, 20000); frame();
