// Realistic rigged people (Mixamo rigs from the three.js examples: Soldier = male, Michelle = female).
// Poses are rig-independent: each limb segment is AIMED at a direction given in the person's own
// space (forward = -Z, up = +Y, right = +X). Walking is generated the same way, so both rigs move alike.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const NAMES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
  "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"];
// segment = [bone, child it points to]
const SEG = {
  Spine: "Spine1", Spine1: "Spine2", Spine2: "Neck", Neck: "Head",
  LeftArm: "LeftForeArm", LeftForeArm: "LeftHand", RightArm: "RightForeArm", RightForeArm: "RightHand",
  LeftUpLeg: "LeftLeg", LeftLeg: "LeftFoot", RightUpLeg: "RightLeg", RightLeg: "RightFoot",
};
const ORDER = ["Spine", "Spine1", "Spine2", "Neck", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "LeftUpLeg", "LeftLeg", "RightUpLeg", "RightLeg"];

// 1.6: procedural cartoon people (no external models). loadPeople kept for API compatibility.
export async function loadPeople() { return true; }

const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _wq = new THREE.Quaternion();

/** directions per segment, in person space. s = side (+1 right, -1 left) */
function poseDirs(name, t = 0, o = {}) {
  const d = {};
  const both = (fn) => { for (const [side, s] of [["Left", -1], ["Right", 1]]) fn(side, s); };
  const sit = (lean = 0.12) => {
    d.Spine = V(0, 1, -lean); d.Spine1 = V(0, 1, -lean); d.Spine2 = V(0, 1, -lean * 0.6); d.Neck = V(0, 1, -0.15);
    both((S, s) => { d[S + "UpLeg"] = V(s * 0.12, -0.08, -1); d[S + "Leg"] = V(s * 0.04, -1, -0.12); });
  };
  if (name === "sitType") {
    sit(0.16);
    const k = o.typing || 7;
    both((S, s) => {
      d[S + "Arm"] = V(s * 0.28, -0.72, -0.55);
      d[S + "ForeArm"] = V(-s * 0.22, -0.12 + Math.sin(t * k + (s > 0 ? 0 : 1.7)) * 0.07, -1);
    });
  } else if (name === "sitRelax") {
    sit(-0.12);
    const talk = o.talking ? Math.sin(t * 4.5) : 0;
    both((S, s) => {
      d[S + "Arm"] = V(s * 0.3, -1, -0.12);
      d[S + "ForeArm"] = s > 0 && o.talking ? V(0.15, 0.3 + talk * 0.3, -1) : V(-s * 0.35, -0.35, -0.9);
    });
  } else if (name === "sitRead") {
    sit(0.22);
    d.Neck = V(0, 0.75, -0.65);
    both((S, s) => { d[S + "Arm"] = V(s * 0.22, -0.85, -0.45); d[S + "ForeArm"] = V(-s * 0.35, 0.45, -0.85); });
  } else if (name === "cheer") {
    sit(0.02);
    const w = Math.sin(t * 12) * 0.15;
    both((S, s) => { d[S + "Arm"] = V(s * 0.45, 1, -0.1 + w); d[S + "ForeArm"] = V(s * 0.15, 1, 0.05); });
  } else if (name === "walk") {
    const ph = o.phase || 0;
    d.Spine = V(0, 1, -0.06); d.Spine1 = V(0, 1, -0.04); d.Spine2 = V(0, 1, 0); d.Neck = V(0, 1, -0.05);
    both((S, s) => {
      const sw = Math.sin(ph + (s > 0 ? Math.PI : 0));
      d[S + "UpLeg"] = V(s * 0.05, -1, -sw * 0.5);
      d[S + "Leg"] = V(s * 0.02, -1, -sw * 0.25 + Math.max(0, -sw) * 0.75);
      d[S + "Arm"] = V(s * 0.16, -1, sw * 0.38);
      d[S + "ForeArm"] = V(s * 0.05, -1, sw * 0.38 - 0.35);
    });
  } else {          // stand
    d.Spine = V(0, 1, 0); d.Spine1 = V(0, 1, 0); d.Spine2 = V(0, 1, 0); d.Neck = V(0, 1, 0);
    both((S, s) => { d[S + "UpLeg"] = V(s * 0.05, -1, 0); d[S + "Leg"] = V(0, -1, 0); d[S + "Arm"] = V(s * 0.16, -1, 0); d[S + "ForeArm"] = V(s * 0.05, -1, -0.15); });
  }
  return d;
}

/* ---------- procedural Pixar-like character ---------- */
const MATS = new Map();
function mat(color, rough = 0.6, extra = {}) {
  const k = color + "|" + rough + JSON.stringify(extra);
  if (!MATS.has(k)) MATS.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra }));
  return MATS.get(k);
}
const UP = new THREE.Vector3(0, 1, 0);
const BOOKC = ["#7c3aed", "#2563eb", "#c9a24b", "#059669", "#dc2626"];
function capsuleBetween(parent, to, r, m) {          // capsule from parent origin to `to` (local)
  const len = to.length();
  const g = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len - r * 0.6), r < 0.06 ? 6 : 8, r < 0.06 ? 14 : 20), m);
  g.position.copy(to).multiplyScalar(0.5);
  g.quaternion.setFromUnitVectors(UP, to.clone().normalize());
  g.castShadow = r >= 0.03; parent.add(g); return g;
}
function bone(name, parent, x, y, z) { const b = new THREE.Group(); b.name = name; b.position.set(x, y, z); parent.add(b); return b; }
function sph(parent, r, m, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const er = r * Math.max(sx, sy, sz), seg = er < 0.035 ? [10, 8] : er < 0.09 ? [18, 12] : [30, 20];
  const g = new THREE.Mesh(new THREE.SphereGeometry(r, seg[0], seg[1]), m); g.position.set(x, y, z); g.scale.set(sx, sy, sz);
  g.castShadow = er >= 0.035; if (er < 0.035) g.userData.tiny = true; parent.add(g); return g;
}
function box(parent, w, h, d, m, x = 0, y = 0, z = 0) {
  const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); g.position.set(x, y, z); const big = Math.max(w, h, d) >= 0.07; g.castShadow = big; if (!big) g.userData.tiny = true; parent.add(g); return g;
}

const TEX = new Map();
function tex(kind, a = "#3b6fb6", b = "#1d2b44") {
  const key = kind + a + b; if (TEX.has(key)) return TEX.get(key);
  const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d");
  if (kind === "check") {                                   // flannel plaid
    x.fillStyle = a; x.fillRect(0, 0, 128, 128);
    x.fillStyle = b; for (let i = 0; i < 128; i += 32) { x.globalAlpha = 0.55; x.fillRect(i, 0, 14, 128); x.fillRect(0, i, 128, 14); }
    x.globalAlpha = 0.25; x.fillStyle = "#ffffff"; for (let i = 20; i < 128; i += 32) { x.fillRect(i, 0, 2, 128); x.fillRect(0, i, 128, 2); }
  } else if (kind === "splash") {                           // colourful bomber print
    x.fillStyle = a; x.fillRect(0, 0, 128, 128);
    const cols = ["#22d3ee", "#a3e635", "#f472b6", "#facc15", "#a78bfa", "#fb923c"];
    for (let i = 0; i < 26; i++) { x.fillStyle = cols[i % cols.length]; x.globalAlpha = 0.85; x.beginPath(); x.ellipse((i * 47) % 128, (i * 83) % 128, 6 + (i % 5) * 4, 3 + (i % 3) * 3, i, 0, Math.PI * 2); x.fill(); }
  } else {
    x.clearRect(0, 0, 128, 128);
    if (kind === "chart") {                                 // trading chart graphic
      const cols = ["#ef4444", "#f97316", "#facc15", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7"];
      cols.forEach((cl, i) => { x.fillStyle = cl; const h = 20 + i * 12; x.fillRect(10 + i * 16, 118 - h, 11, h); });
      x.strokeStyle = "#22c55e"; x.lineWidth = 5; x.beginPath(); x.moveTo(8, 80); x.lineTo(45, 55); x.lineTo(70, 66); x.lineTo(112, 22); x.stroke();
      x.fillStyle = "#22c55e"; x.beginPath(); x.moveTo(118, 14); x.lineTo(100, 18); x.lineTo(112, 32); x.fill();
    } else if (kind === "btc") {
      x.fillStyle = "#f7931a"; x.beginPath(); x.arc(64, 64, 58, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#fff"; x.font = "bold 84px Arial"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("B", 66, 68);
    } else if (kind === "skull") {
      x.fillStyle = "#e8e8e8"; x.beginPath(); x.arc(64, 54, 30, 0, Math.PI * 2); x.fill(); x.fillRect(46, 70, 36, 22);
      x.fillStyle = "#111"; x.beginPath(); x.arc(52, 54, 9, 0, Math.PI * 2); x.arc(76, 54, 9, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#c62828"; x.font = "bold 18px Arial"; x.textAlign = "center"; x.fillText("NO RUG", 64, 118);
    } else if (kind === "band") {
      x.fillStyle = "#c62828"; x.font = "bold 30px Arial"; x.textAlign = "center"; x.fillText("HODL", 64, 72);
    } else if (kind === "pad") {
      x.strokeStyle = "#7dd3fc"; x.lineWidth = 7; x.beginPath(); x.roundRect(16, 40, 96, 50, 24); x.stroke();
      x.beginPath(); x.moveTo(36, 65); x.lineTo(52, 65); x.moveTo(44, 57); x.lineTo(44, 73); x.stroke(); x.beginPath(); x.arc(84, 60, 4, 0, 7); x.arc(94, 70, 4, 0, 7); x.stroke();
    } else if (kind === "bull") {
      x.fillStyle = "#22d3ee"; x.beginPath(); x.moveTo(20, 80); x.lineTo(40, 50); x.lineTo(90, 50); x.lineTo(108, 30); x.lineTo(104, 60); x.lineTo(92, 86); x.lineTo(30, 90); x.fill();
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (kind === "check" || kind === "splash") { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); }
  TEX.set(key, t); return t;
}
function texMat(t) { return new THREE.MeshStandardMaterial({ map: t, roughness: 0.75 }); }
function decal(parent, t, w, h, x, y, z, back) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(x, y, z); m.rotation.y = back ? 0 : Math.PI; parent.add(m); return m;
}
function ring(parent, r, tube, m, y = 0, z = 0, tilt = 0, vertical = false) {
  const g = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 14, 48), m);
  if (vertical) { g.rotation.y = Math.PI / 2; g.position.set(y, 0, 0); } else { g.rotation.x = Math.PI / 2 + tilt; g.position.set(0, y, z); }
  g.castShadow = true; parent.add(g); return g;
}

/* every part rides rigidly on its bone, so parts of one bone that share a material can be one mesh.
   tiny parts (eyes, buttons) are merged separately so the arena can still hide them in the far view. */
function bakeBones(wrap, boneSet) {
  wrap.updateMatrixWorld(true);
  const owner = o => { let p = o.parent; while (p && !boneSet.has(p)) p = p.parent; return p; };
  const groups = new Map();
  wrap.traverse(m => {
    if (!m.isMesh || !m.geometry.index) return; const b = owner(m); if (!b) return;
    const M = m.material, mk = M.map || M.transparent || !M.color ? M.uuid
      : [M.type, M.color.getHex(), M.roughness, M.metalness, M.emissive ? M.emissive.getHex() : 0, M.emissiveIntensity, M.side, M.flatShading].join(",");
    const k = b.uuid + "|" + mk + "|" + (m.userData.tiny ? 1 : 0) + "|" + (m.castShadow ? 1 : 0);
    if (!groups.has(k)) groups.set(k, { b, list: [] }); groups.get(k).list.push(m);
  });
  const inv = new THREE.Matrix4(), rel = new THREE.Matrix4();
  for (const { b, list } of groups.values()) {
    if (list.length < 2) continue;
    inv.copy(b.matrixWorld).invert();
    const geos = list.map(m => { const g = m.geometry.clone();
      for (const a of Object.keys(g.attributes)) if (a !== "position" && a !== "normal" && a !== "uv") g.deleteAttribute(a);
      return g.applyMatrix4(rel.multiplyMatrices(inv, m.matrixWorld)); });
    if (geos.some(g => !g.attributes.uv) && geos.some(g => g.attributes.uv)) geos.forEach(g => g.deleteAttribute("uv"));
    const merged = mergeGeometries(geos); geos.forEach(g => g.dispose()); if (!merged) continue;
    const mm = new THREE.Mesh(merged, list[0].material); mm.castShadow = list[0].castShadow; mm.receiveShadow = true;
    if (list[0].userData.tiny) mm.userData.tiny = true;
    b.add(mm);
    for (const m of list) { for (const c of [...m.children]) if (!c.isMesh) b.attach(c); m.removeFromParent(); m.geometry.dispose(); }
  }
}

export function createPerson(look) {
  const L = look, F = L.gender === "female";
  const wrap = new THREE.Group(), root = new THREE.Group(); wrap.add(root);
  const skin = mat(L.skin, 0.55), hairM = mat(L.hair, 0.75), shirt = mat(L.shirt, 0.7), pants = mat(L.pants, 0.8);
  const shoe = mat(L.shoes || "#2b2b2b", 0.5), white = mat("#ffffff", 0.3), dark = mat("#1a1a1f", 0.35);
  const jacket = L.jacket ? mat(L.jacket, 0.65) : null;
  const sc = L.size || 1;

  /* skeleton (person faces -Z, right side = +X), chibi proportions */
  const B = {};
  B.Hips = bone("Hips", root, 0, 0.66 * sc, 0);
  B.Spine = bone("Spine", B.Hips, 0, 0.07, 0);
  B.Spine1 = bone("Spine1", B.Spine, 0, 0.13, 0);
  B.Spine2 = bone("Spine2", B.Spine1, 0, 0.13, 0);
  B.Neck = bone("Neck", B.Spine2, 0, 0.12, 0);
  B.Head = bone("Head", B.Neck, 0, 0.07, 0);
  for (const [S, s] of [["Left", -1], ["Right", 1]]) {
    const sw = F ? 0.15 : 0.17;
    B[S + "Shoulder"] = bone(S + "Shoulder", B.Spine2, s * 0.05, 0.09, 0);
    B[S + "Arm"] = bone(S + "Arm", B[S + "Shoulder"], s * (sw - 0.05), 0, 0);
    B[S + "ForeArm"] = bone(S + "ForeArm", B[S + "Arm"], s * 0.23, 0, 0);
    B[S + "Hand"] = bone(S + "Hand", B[S + "ForeArm"], s * 0.21, 0, 0);
    B[S + "UpLeg"] = bone(S + "UpLeg", B.Hips, s * 0.085, -0.03, 0);
    B[S + "Leg"] = bone(S + "Leg", B[S + "UpLeg"], 0, -0.3, 0);
    B[S + "Foot"] = bone(S + "Foot", B[S + "Leg"], 0, -0.28, 0);
  }

  /* body meshes: outfit system */
  const OUT = L.outfit || (L.jacket ? "blazer" : "shirt");
  let top = shirt, sleeveM = shirt, foreM = L.shortSleeve ? skin : shirt;
  if (OUT === "blazer") { top = jacket; sleeveM = foreM = jacket; }
  else if (OUT === "flannel") { top = sleeveM = foreM = texMat(tex("check", L.top || "#3b6fb6", L.top2 || "#1d2b44")); }
  else if (OUT === "bomber") { top = sleeveM = foreM = texMat(tex("splash", L.top || "#1b1b22")); }
  else if (OUT === "punk") { top = mat("#141418", 0.35); sleeveM = foreM = skin; }
  else if (OUT !== "shirt") { top = mat(L.top || "#222", OUT === "techwear" ? 0.45 : 0.75); sleeveM = foreM = mat(L.sleeve || L.top || "#222", 0.75); }
  sph(B.Spine1, F ? 0.15 : 0.165, top, 0, 0.07, 0, F ? 1.05 : 1.12, 1.25, 0.82);
  sph(B.Spine, 0.14, top, 0, 0.02, 0, 1.08, 0.9, 0.85);
  const S1 = B.Spine1;
  if (OUT === "blazer") {
    box(S1, 0.085, 0.24, 0.02, shirt, 0, 0.07, -0.128);
    for (const s of [-1, 1]) { const lap = box(S1, 0.03, 0.15, 0.02, jacket, s * 0.05, 0.12, -0.132); lap.rotation.z = s * 0.35; }
  }
  if (OUT === "hoodie") {
    const hood = sph(B.Spine2, 0.12, top, 0, 0.1, 0.09, 1.25, 0.8, 0.9);
    for (const s of [-1, 1]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6), white); st.position.set(s * 0.035, 0.12, -0.145); S1.add(st); }
    box(S1, 0.17, 0.07, 0.02, top, 0, -0.06, -0.135);
    if (L.graphic) { decal(S1, tex(L.graphic), 0.16, 0.13, 0, 0.05, -0.15, false); decal(S1, tex(L.graphic), 0.2, 0.17, 0, 0.07, 0.15, true); }
  }
  if (OUT === "varsity" || OUT === "track") {
    box(S1, 0.07, 0.24, 0.02, mat(L.shirt || "#f2f2f2", 0.7), 0, 0.06, -0.13);             // inner tee
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) sph(S1, 0.008, mat("#f5f5f5", 0.3), s * 0.045, 0.15 - k * 0.06, -0.137);
    ring(B.Spine, 0.155, 0.018, mat(OUT === "varsity" ? "#f5f5f5" : (L.sleeve || "#fff"), 0.7), -0.05);
    if (OUT === "track") { const st = box(S1, 0.33, 0.035, 0.24, mat(L.accent2 || "#ffd400", 0.6), 0, 0.12, 0); }
    if (L.graphic) decal(S1, tex(L.graphic), 0.18, 0.13, 0, 0.08, 0.15, true);
  }
  if (OUT === "flannel") { box(S1, 0.09, 0.25, 0.02, mat("#1d1d22", 0.8), 0, 0.06, -0.128); decal(S1, tex("btc"), 0.07, 0.07, 0, 0.07, -0.142, false); }
  if (OUT === "bomber") { box(S1, 0.08, 0.24, 0.02, mat("#121216", 0.8), 0, 0.06, -0.128); ring(B.Spine2, 0.06, 0.006, mat("#d9d9d9", 0.2, { metalness: 0.8 }), 0.06, -0.06, -0.5); }
  if (OUT === "tactical") {
    const vest = mat(L.vest || "#3d3b2a", 0.8);
    box(S1, 0.3, 0.26, 0.22, vest, 0, 0.07, 0);
    for (const [x, y] of [[-0.08, 0.02], [0.08, 0.02], [-0.08, 0.11], [0.08, 0.11], [0, 0.02]]) box(S1, 0.065, 0.06, 0.03, vest, x, y, -0.12);
    box(S1, 0.2, 0.12, 0.03, vest, 0, 0.05, 0.12);
    ring(B.Spine2, 0.07, 0.02, top, 0.08);                      // roll neck
  }
  if (OUT === "punk") {
    const lea = mat("#0d0d10", 0.3, { metalness: 0.2 });
    for (const s of [-1, 1]) box(S1, 0.12, 0.26, 0.05, lea, s * 0.085, 0.07, -0.1);
    box(S1, 0.32, 0.27, 0.04, lea, 0, 0.07, 0.11);
    for (let k = 0; k < 8; k++) sph(S1, 0.008, mat("#cfcfcf", 0.2, { metalness: 0.9 }), (k % 2 ? 1 : -1) * 0.12, 0.18 - Math.floor(k / 2) * 0.06, -0.128);
    decal(S1, tex("skull"), 0.18, 0.16, 0, 0.08, 0.135, true);
    decal(S1, tex("band"), 0.08, 0.08, 0, 0.05, -0.15, false);
  }
  if (OUT === "techwear") {
    const strap = mat("#2e2e33", 0.5);
    for (const s of [-1, 1]) { const st = box(S1, 0.025, 0.32, 0.25, strap, s * 0.07, 0.06, 0); st.rotation.z = s * 0.15; }
    ring(B.Spine2, 0.075, 0.03, top, 0.07);                   // high collar
    for (let k = 0; k < 3; k++) box(S1, 0.06, 0.012, 0.01, mat("#8a8a95", 0.3, { metalness: 0.7 }), 0.04, 0.12 - k * 0.06, -0.145);
  }
  if (L.tie) { const t = box(S1, 0.03, 0.17, 0.012, mat(L.tie, 0.5), 0, 0.06, -0.142); t.rotation.z = 0.02; }
  if (L.collar) for (const s of [-1, 1]) { const c = box(S1, 0.05, 0.03, 0.02, white, s * 0.03, 0.2, -0.12); c.rotation.z = s * 0.5; }
  sph(B.Hips, 0.135, F && L.skirt ? mat(L.pants, 0.8) : pants, 0, 0, 0, 1.12, 0.75, 0.9);
  if (F && L.skirt) { const sk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.22, 20), pants); sk.position.y = -0.09; sk.castShadow = true; B.Hips.add(sk); }
  capsuleBetween(B.Neck, new THREE.Vector3(0, 0.07, 0), 0.045, skin);

  for (const [S, s] of [["Left", -1], ["Right", 1]]) {
    capsuleBetween(B[S + "Arm"], B[S + "ForeArm"].position, OUT === "punk" ? 0.046 : 0.052, sleeveM);
    capsuleBetween(B[S + "ForeArm"], B[S + "Hand"].position, 0.044, foreM);
    if (OUT === "varsity" || OUT === "track") ring(B[S + "Hand"], 0.047, 0.012, mat(OUT === "varsity" ? "#f5f5f5" : (L.accent2 || "#fff"), 0.7), -s * 0.03, 0, 0, true);
    if (OUT === "punk") ring(B[S + "Hand"], 0.046, 0.014, mat("#0d0d10", 0.3), -s * 0.035, 0, 0, true);
    sph(B[S + "Hand"], 0.048, skin, s * 0.02, 0, 0);
    const legM = F && L.skirt ? skin : pants;
    capsuleBetween(B[S + "UpLeg"], B[S + "Leg"].position, 0.068, F && L.skirt ? pants : legM);
    capsuleBetween(B[S + "Leg"], B[S + "Foot"].position, 0.055, legM);
    sph(B[S + "Foot"], 0.06, shoe, 0, -0.01, -0.04, 0.9, 0.6, 1.5);
  }

  /* big cartoon head */
  const H = B.Head;
  const head = sph(H, 0.2, skin, 0, 0.17, 0, 1, 1.02, 0.98);
  for (const s of [-1, 1]) sph(H, 0.045, skin, s * 0.195, 0.16, 0.01, 0.6, 1, 1);           // ears
  sph(H, 0.032, skin, 0, 0.13, -0.195, 1, 0.85, 0.9);                                         // nose
  // eyes: white, iris, pupil, highlight (big & friendly)
  for (const s of [-1, 1]) {
    const ex = s * 0.072, ey = 0.19, ez = -0.165;
    sph(H, 0.047, white, ex, ey, ez, 1, 1.15, 0.6);
    sph(H, 0.03, mat(L.eyes || "#3b2a1a", 0.3), ex, ey - 0.004, ez - 0.022, 1, 1.15, 0.5);
    sph(H, 0.016, dark, ex, ey - 0.004, ez - 0.032, 1, 1.1, 0.5);
    sph(H, 0.008, mat("#ffffff", 0.1, { emissive: "#ffffff", emissiveIntensity: 0.6 }), ex + 0.01, ey + 0.012, ez - 0.038);
    const brow = box(H, 0.06, 0.012, 0.012, hairM, ex, ey + 0.068, ez - 0.012); brow.rotation.z = s * -0.12;
    if (F) for (const k of [-1, 0, 1]) { const l = box(H, 0.004, 0.018, 0.004, dark, ex + k * 0.016 + s * 0.02, ey + 0.05, ez - 0.02); l.rotation.z = s * 0.4; }
    sph(H, 0.022, mat(F ? "#f29a9a" : "#e8a28a", 0.6, { transparent: true, opacity: 0.45 }), s * 0.11, 0.12, -0.155, 1, 0.6, 0.4);   // cheeks
  }
  // no mouth / beard pieces: cleaner, smoother face (user request 2026-11-10)
  // hair
  const cap = (r = 0.21, th = 0.55, m = hairM, tilt = 0.32) => { const h = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 24, 0, Math.PI * 2, 0, Math.PI * th), m); h.position.y = 0.18; h.rotation.x = tilt; h.castShadow = true; H.add(h); return h; };
  switch (L.style) {
    case "short": cap(); break;
    case "side": cap(); { const t = sph(H, 0.08, hairM, -0.08, 0.34, -0.1, 1.4, 0.5, 1); t.rotation.z = 0.4; } break;
    case "spiky": cap(0.205, 0.5); for (let k = 0; k < 7; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 16), hairM); c.position.set(Math.sin(k) * 0.1, 0.37, Math.cos(k * 1.7) * 0.08); c.rotation.set(Math.cos(k) * 0.5, 0, Math.sin(k) * 0.5); H.add(c); } break;
    case "curly": for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; sph(H, 0.07, hairM, Math.cos(a) * 0.15, 0.3 + Math.sin(k * 3) * 0.04, Math.sin(a) * 0.13 + 0.03); } break;
    case "bald": break;
    case "bob": cap(0.225, 0.62, hairM, 0.1); sph(H, 0.2, hairM, 0, 0.12, 0.05, 1.12, 0.8, 1.0); break;
    case "long": cap(0.222, 0.6, hairM, 0.15); sph(H, 0.19, hairM, 0, 0.03, 0.08, 1.05, 1.35, 0.7); break;
    case "ponytail": cap(0.215, 0.58); { const pt = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.18, 8, 16), hairM); pt.position.set(0, 0.2, 0.22); pt.rotation.x = 0.6; H.add(pt); } break;
    case "bun": cap(0.215, 0.58); sph(H, 0.08, hairM, 0, 0.39, 0.06); break;
    case "dreads": cap(0.21, 0.5); for (let k = 0; k < 22; k++) { const a = k / 22 * Math.PI * 2; if (Math.sin(a) < -0.55) continue; const d = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.17, 8, 16), hairM); d.position.set(Math.cos(a) * 0.19, 0.2, Math.sin(a) * 0.19); d.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); H.add(d); } break;
    case "braids": cap(0.215, 0.56); for (const sx of [-1, 1]) for (let k = 0; k < 6; k++) sph(H, 0.032 - k * 0.002, hairM, sx * 0.17, 0.12 - k * 0.055, 0.06); break;
    case "spacebuns": cap(0.215, 0.56); for (const sx of [-1, 1]) sph(H, 0.075, hairM, sx * 0.12, 0.37, 0.03); sph(H, 0.1, hairM, 0, 0.27, -0.14, 1.6, 0.45, 0.5); break;
    case "undercut": cap(0.204, 0.62, mat(L.hair2 || "#2a2a2a", 0.9), 0.1); { const t = sph(H, 0.15, hairM, 0, 0.35, -0.02, 1.0, 0.45, 1.25); t.rotation.x = 0.15; } break;
    case "punk": cap(0.204, 0.62, mat(L.hair2 || "#2a2a2a", 0.9), 0.1); { const t = sph(H, 0.12, hairM, 0.02, 0.38, -0.05, 0.8, 0.6, 1.4); t.rotation.set(0.3, 0, -0.2); } break;
    case "messy": cap(); for (let k = 0; k < 9; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 16), hairM); c.position.set(Math.sin(k * 1.3) * 0.12, 0.33, Math.cos(k * 2.1) * 0.1 - 0.03); c.rotation.set(Math.cos(k) * 0.9 - 0.4, 0, Math.sin(k) * 0.9); H.add(c); } break;
    case "streak": cap(); { const t = sph(H, 0.09, hairM, 0.02, 0.36, -0.08, 1.6, 0.55, 1.1); t.rotation.z = -0.25; const st = sph(H, 0.05, mat(L.hair2 || "#d7263d", 0.6), 0.06, 0.39, -0.1, 1.5, 0.45, 1); } break;
    case "hijab": { const hm = mat(L.hijab || "#151518", 0.85);
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.225, 44, 28, Math.PI * 0.18, Math.PI * 1.64), hm); shell.position.y = 0.17; shell.rotation.y = -Math.PI / 2; H.add(shell);
      const drape = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 0.2, 22), hm); drape.position.y = -0.03; H.add(drape); } break;
    case "backcap": cap(0.2, 0.5); { const cm = mat(L.capColor || "#151518", 0.6); cap(0.218, 0.45, cm, -0.05); const br = box(H, 0.2, 0.015, 0.13, cm, 0, 0.3, 0.2); br.rotation.x = 0.15; } break;
    case "cap": cap(0.215, 0.5, mat(L.accent, 0.6)); { const br = box(H, 0.2, 0.015, 0.13, mat(L.accent, 0.6), 0, 0.31, -0.2); br.rotation.x = -0.15; } break;
  }
  if (L.glasses) {
    const gm = mat("#141414", 0.3);
    for (const s of [-1, 1]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.007, 8, 24), gm); ring.position.set(s * 0.072, 0.19, -0.205); H.add(ring); }
    box(H, 0.05, 0.007, 0.007, gm, 0, 0.2, -0.205);
  }
  if (L.headset) {
    const hm = mat(L.headset, 0.4);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.014, 8, 24, Math.PI), hm); band.position.y = 0.2; H.add(band);
    for (const s of [-1, 1]) { const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 18), hm); cup.rotation.z = Math.PI / 2; cup.position.set(s * 0.215, 0.17, 0); H.add(cup); }
  }

  if (L.capOnHijab) { const cm = mat(L.capColor || "#151518", 0.6); const c = new THREE.Mesh(new THREE.SphereGeometry(0.235, 40, 22, 0, Math.PI * 2, 0, Math.PI * 0.42), cm); c.position.y = 0.19; c.rotation.x = 0.1; H.add(c); const br = box(H, 0.21, 0.015, 0.14, cm, 0, 0.3, -0.22); br.rotation.x = -0.12; if (L.graphic) decal(H, tex(L.graphic), 0.09, 0.07, 0, 0.33, -0.2, false); }
  if (L.sunnies) { const sm = mat("#0a0a0a", 0.15, { metalness: 0.4 }); for (const sx of [-1, 1]) sph(H, 0.045, sm, sx * 0.07, 0.36, -0.12, 1.2, 0.6, 0.4); }
  if (L.earbuds) for (const sx of [-1, 1]) sph(H, 0.018, white, sx * 0.205, 0.15, -0.02);
  if (L.neckphones) {
    const hm = mat(L.neckphones, 0.4);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 8, 24, Math.PI), hm); band.rotation.x = Math.PI / 2; band.position.set(0, 0.04, 0.0); B.Neck.add(band);
    for (const sx of [-1, 1]) { const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 18), hm); cup.rotation.x = Math.PI / 2; cup.position.set(sx * 0.12, 0.0, -0.06); B.Neck.add(cup);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 20), mat(L.accent || "#e33", 0.5)); rim.position.set(sx * 0.12, 0.0, -0.085); B.Neck.add(rim); }
  }
  if (L.phone) { const ph = box(B.RightHand, 0.035, 0.012, 0.075, mat("#101014", 0.25), 0.03, -0.03, -0.03); box(ph, 0.03, 0.002, 0.065, mat("#3fa9ff", 0.2, { emissive: "#1e6ad1", emissiveIntensity: 0.6 }), 0, -0.007, 0); }
  if (L.can) { const cn = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.1, 16), mat(L.canColor || "#a3e635", 0.3, { metalness: 0.6 })); cn.position.set(-0.03, 0, -0.03); B.LeftHand.add(cn); }
  if (L.chain) ring(B.Spine2, 0.08, 0.006, mat("#d9d9d9", 0.15, { metalness: 0.9 }), 0.04, -0.05, -0.55);

  H.scale.setScalar(L.headScale || 1.18);                  // stylised head
  wrap.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.updateMatrixWorld(true);
  bakeBones(wrap, new Set(Object.values(B)));   // ~50 meshes per person -> ~15 draw calls
  const bones = B, rest = {};
  for (const k in B) rest[k] = B[k].quaternion.clone();
  const hp = new THREE.Vector3(); B.Hips.getWorldPosition(hp); wrap.worldToLocal(hp);
  const hipY = hp.y;
  root.userData.baseY = 0;
  const P = { p: wrap, root, bones, hipY, look };
  /** pose in place. extra: { headYaw, headPitch } radians */
  P.pose = (name, t = 0, o = {}) => {
    for (const k in rest) bones[k].quaternion.copy(rest[k]);
    root.updateMatrixWorld(true);
    wrap.getWorldQuaternion(_wq);
    const dirs = poseDirs(name, t, o);
    for (const k of ORDER) {
      const b = bones[k], c = bones[SEG[k]], want = dirs[k];
      if (!b || !c || !want) continue;
      b.getWorldPosition(_a); c.getWorldPosition(_b);
      const cur = _b.sub(_a).normalize();
      const tgt = want.clone().applyQuaternion(_wq);
      _q.setFromUnitVectors(cur, tgt);
      b.getWorldQuaternion(_q2); _q.multiply(_q2);                 // new world rotation
      b.parent.getWorldQuaternion(_q2); b.quaternion.copy(_q2.invert().multiply(_q));
      b.updateMatrixWorld(true);
    }
    // head look (world yaw / pitch around the person's own axes)
    if (bones.Head && (o.headYaw || o.headPitch)) {
      const h = bones.Head;
      h.getWorldQuaternion(_q2);
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0).applyQuaternion(_wq), o.headYaw || 0);
      const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0).applyQuaternion(_wq), o.headPitch || 0);
      _q.copy(yaw).multiply(pitch).multiply(_q2);
      h.parent.getWorldQuaternion(_q2); h.quaternion.copy(_q2.invert().multiply(_q));
    }
    // seated: drop the body so the hips rest on the seat
    root.position.y = root.userData.baseY ?? (root.userData.baseY = root.position.y);
    if (name !== "walk" && name !== "stand") root.position.y = root.userData.baseY + ((o.seatY ?? 0.62) - hipY);
    // open book between the hands while reading (made on first read, added after baking so it can hide)
    if (name === "sitRead" && !P.book) {
      const bk = new THREE.Group(), cover = mat(BOOKC[(Math.random() * BOOKC.length) | 0], 0.55), page = mat("#f4efe2", 0.9);
      for (const s of [-1, 1]) {
        const half = new THREE.Group(); half.rotation.y = -s * 0.28; bk.add(half);
        const c = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.01), cover); c.position.set(s * 0.06, 0, -0.006); half.add(c);
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.15, 0.012), page); p.position.set(s * 0.058, 0, 0.004); half.add(p);
      }
      bk.rotation.x = -0.75; P.book = bk; root.add(bk);
    }
    if (P.book) {
      P.book.visible = name === "sitRead";
      if (P.book.visible) {
        root.updateMatrixWorld(true);
        bones.LeftHand.getWorldPosition(_a); bones.RightHand.getWorldPosition(_b);
        P.book.position.copy(root.worldToLocal(_a.add(_b).multiplyScalar(0.5))); P.book.position.y += 0.03;
      }
    }
  };
  return P;
}
