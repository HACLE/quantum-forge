import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { loadPeople, createPerson } from "/people.js?v=book2";

/* ===================== helpers ===================== */
const $ = id => document.getElementById(id);
const START = 1000;
const fmtUsd = (x, sign = false) => {
  const s = Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (x < 0 ? "-$" : sign ? "+$" : "$") + s;
};
const fmtPct = (x, d = 2) => (x >= 0 ? "+" : "") + (x * 100).toFixed(d) + "%";
const fmtPx = p => p == null ? "—" : (p < 1 ? p.toFixed(5) : p < 100 ? p.toFixed(3) : p.toFixed(2));
const cls = x => x > 0.00005 ? "up" : x < -0.00005 ? "down" : "flat";
const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? Math.round(s) + "s" : s < 3600 ? Math.round(s / 60) + "m" : Math.round(s / 3600) + "h"; };
const dur = ms => { const h = Math.floor(ms / 3600000), d = Math.floor(h / 24); return d ? `${d}d ${h % 24}h` : `${h}h ${Math.floor(ms / 60000) % 60}m`; };
const logo = b => `https://quantumforge.app/logo?v=3&s=${encodeURIComponent(b)}`;
const isPhone = () => innerWidth < 900;

// big-screen UI scale (TV)
function uiScale() { const s = Math.min(1.7, Math.max(1, Math.min(innerWidth / 1600, innerHeight / 900))); document.documentElement.style.setProperty("--s", s.toFixed(3)); if (window.applyPanelZoom) applyPanelZoom(); }
// HUD panels: each one can be made bigger / smaller (−, +, ⟲ in its header); remembered per browser
const PZ = (() => { try { return JSON.parse(localStorage.getItem("qf-pz") || "{}"); } catch (_) { return {}; } })();
window.applyPanelZoom = function () {
  const base = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s")) || 1;
  for (const id of ["board", "spot", "feed"]) {
    const el = document.getElementById(id); if (!el) continue;
    // fullscreen (presentation): text, boxes and chart grow with the screen so they read clearly from a distance
    const full = el.classList.contains("pfull") ? Math.max(1.2, Math.min(2.6, innerWidth / 740, innerHeight / 520)) : 1;
    const k = PZ[id] || 1; el.style.setProperty("--s", (base * k * full).toFixed(3));
    const z = el.querySelector(".pz b"); if (z) z.textContent = Math.round(k * 100) + "%";
  }
};
function togglePanelFull(id) {
  const el = document.getElementById(id), on = !el.classList.contains("pfull");
  for (const x of ["board", "spot", "feed"]) document.getElementById(x).classList.remove("pfull");
  el.classList.toggle("pfull", on); document.body.classList.toggle("has-pfull", on);
  applyPanelZoom(); const sp = document.getElementById("sp-spark"); if (sp && sp._sp) requestAnimationFrame(() => drawSpark(sp, sp._sp.vs, sp._sp.pnl, -1, sp._sp.ts));
  if (id === "board" && typeof live !== "undefined" && live) updateBoard();
  if (id === "feed" && typeof refillFeed === "function") refillFeed();
}
addEventListener("keydown", e => { if (e.key === "Escape") { const f = document.querySelector(".pfull"); if (f) togglePanelFull(f.id); } });
function initPanelZoom() {
  for (const id of ["board", "spot", "feed"]) {
    const h = document.querySelector("#" + id + " .p-head"); if (!h || h.querySelector(".pz")) continue;
    const c = document.createElement("span"); c.className = "pz";
    c.innerHTML = '<button data-d="-1" title="Perkecil">−</button><b>100%</b><button data-d="1" title="Perbesar">+</button><button data-d="0" title="Reset">⟲</button><button data-d="f" title="Layar penuh panel ini (Esc untuk keluar)">⛶</button>';
    c.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; e.stopPropagation(); if (b.dataset.d === "f") { togglePanelFull(id); return; } const d = +b.dataset.d;
      PZ[id] = d === 0 ? 1 : Math.max(0.7, Math.min(1.8, +((PZ[id] || 1) + d * 0.1).toFixed(2)));
      try { localStorage.setItem("qf-pz", JSON.stringify(PZ)); } catch (_) {} applyPanelZoom(); if (id === "board" && typeof live !== "undefined" && live) updateBoard(); });
    h.appendChild(c);
  }
  applyPanelZoom();
}
initPanelZoom();
uiScale(); addEventListener("resize", uiScale);

/* ===================== avatar look (deterministic per player) ===================== */
const SKIN = ["#f2c9a0", "#e0ac69", "#c68642", "#8d5524", "#ffd9b8", "#d49a6a"];
const HAIR = ["#141414", "#3b2a1a", "#6b4423", "#a0632d", "#d9c08e", "#7a1f2b", "#2a2f45"];
const STYLES = ["short", "long", "bun", "cap", "buzz", "mohawk", "afro", "beanie", "ponytail"];
const PANTS = ["#34405a", "#2b2b2b", "#5a4a3a", "#3f5f4a", "#6b6f78", "#2c3e70"];
// 25 unique Pixar-style looks (deterministic per agent index)
const C_SKIN = ["#ffdbc4", "#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#ffe0bd", "#d9a37a"];
const C_HAIR = ["#1c1c1c", "#3b2414", "#6b3e1f", "#a8692b", "#d9b26b", "#7a1f2b", "#2a2f45", "#9a9a9a"];
const M_STYLE = ["short", "side", "spiky", "curly", "bald", "cap"], F_STYLE = ["bob", "long", "ponytail", "bun", "curly", "side"];
const C_SHIRT = ["#ffffff", "#9ec5ff", "#f6d6a8", "#c8e6c9", "#f8bbd0", "#ffe082", "#b39ddb", "#80deea", "#ffab91"];
const C_JACKET = ["#1f2a44", "#2d2d34", "#c9b18a", "#4a5a3a", "#6d2f2f", "#3a4f6e"];
const C_PANTS = ["#2c3e70", "#1f1f24", "#b59a6d", "#4a4f5a", "#3b5f8f", "#5b3a29"];
const C_TIE = ["#c0392b", "#1f4e8c", "#d4af37", "#2e7d32", "#6a1b9a"];
// 25 hand-designed trader / gamer characters (procedural, no licensed assets)
const ROSTER = [
  { gender: "male", skin: "#f1c9a5", hair: "#3b2414", hair2: "#d7263d", style: "streak", outfit: "hoodie", top: "#c62828", sleeve: "#1d1d22", graphic: "pad", glasses: true, neckphones: "#1a1a1f", accent: "#e53935", pants: "#1f1f24" },
  { gender: "female", skin: "#d9a37a", style: "hijab", hijab: "#151518", capOnHijab: true, capColor: "#151518", outfit: "hoodie", top: "#151518", graphic: "chart", phone: true, pants: "#1f1f24" },
  { gender: "male", skin: "#6b4226", hair: "#b8893b", style: "dreads", outfit: "techwear", top: "#18181c", sleeve: "#18181c", neckphones: "#2a2a30", accent: "#8b5cf6", phone: true, pants: "#18181c" },
  { gender: "female", skin: "#ffe0c8", hair: "#4fc3f7", style: "bob", outfit: "varsity", top: "#f9a8d4", sleeve: "#a5f3fc", shirt: "#ffffff", graphic: "pad", glasses: true, earbuds: true, pants: "#93c5fd" },
  { gender: "male", skin: "#f3c7a0", hair: "#3b2414", style: "backcap", capColor: "#151518", outfit: "flannel", top: "#4a78c2", top2: "#1d2b44", glasses: true, phone: true, pants: "#2c3e70" },
  { gender: "female", skin: "#ffe0d0", hair: "#9b59ff", style: "spacebuns", outfit: "track", top: "#7c3aed", sleeve: "#22c3a6", accent2: "#facc15", can: true, earbuds: true, pants: "#93c5fd" },
  { gender: "male", skin: "#f7d2b0", hair: "#e3c16f", style: "messy", outfit: "bomber", top: "#141418", chain: true, pants: "#1f1f24" },
  { gender: "female", skin: "#8d5524", hair: "#3b2414", style: "braids", outfit: "hoodie", top: "#1d1b2e", sleeve: "#5b21b6", graphic: "bull", headset: "#e8e8ee", pants: "#1f1f24" },
  { gender: "male", skin: "#e8b98f", hair: "#1c1c1c", hair2: "#2a2a2a", style: "undercut", outfit: "tactical", top: "#55613f", vest: "#4a4632", phone: true, pants: "#2d2d34" },
  { gender: "female", skin: "#ffd9c7", hair: "#ff4fa3", hair2: "#3a3a3a", style: "punk", outfit: "punk", sunnies: true, earbuds: true, pants: "#141418" },
  { gender: "male", skin: "#c68642", hair: "#1c1c1c", style: "short", outfit: "hoodie", top: "#0f766e", graphic: "chart", neckphones: "#e8e8ee", accent: "#14b8a6", pants: "#2c3e70" },
  { gender: "female", skin: "#f1c27d", hair: "#1c1c1c", style: "long", outfit: "varsity", top: "#1e293b", sleeve: "#facc15", shirt: "#ffffff", graphic: "chart", phone: true, pants: "#1f2a44" },
  { gender: "male", skin: "#ffdbc4", hair: "#a8692b", style: "side", outfit: "blazer", jacket: "#1f2a44", shirt: "#ffffff", tie: "#c0392b", collar: true, glasses: true, pants: "#1f2a44" },
  { gender: "female", skin: "#e0ac69", hair: "#6b3e1f", style: "ponytail", outfit: "flannel", top: "#b91c1c", top2: "#3f0d0d", earbuds: true, can: true, canColor: "#38bdf8", pants: "#3b5f8f" },
  { gender: "male", skin: "#8d5524", hair: "#1c1c1c", style: "curly", outfit: "track", top: "#111827", sleeve: "#dc2626", accent2: "#ffffff", neckphones: "#dc2626", accent: "#fff", pants: "#111827" },
  { gender: "female", skin: "#ffe0bd", hair: "#d9b26b", style: "bun", outfit: "blazer", jacket: "#c9b18a", shirt: "#fdf2f8", glasses: true, skirt: true, pants: "#2d2d34" },
  { gender: "male", skin: "#d9a37a", hair: "#2a2f45", style: "spiky", outfit: "techwear", top: "#0b1320", sleeve: "#0b1320", glasses: true, headset: "#1a1a1f", pants: "#0b1320" },
  { gender: "female", skin: "#c68642", hair: "#7a1f2b", style: "curly", outfit: "bomber", top: "#2e1065", chain: true, sunnies: true, pants: "#1f1f24" },
  { gender: "male", skin: "#ffe0c8", hair: "#9a9a9a", style: "short", outfit: "blazer", jacket: "#2d2d34", shirt: "#9ec5ff", tie: "#d4af37", collar: true, beard: true, glasses: true, pants: "#2d2d34" },
  { gender: "female", skin: "#d9a37a", style: "hijab", hijab: "#7c3aed", outfit: "varsity", top: "#ede9fe", sleeve: "#7c3aed", shirt: "#ffffff", graphic: "bull", phone: true, pants: "#1f2a44" },
  { gender: "male", skin: "#f1c9a5", hair: "#ff7a1a", hair2: "#2a2a2a", style: "undercut", outfit: "punk", sunnies: true, chain: true, pants: "#141418" },
  { gender: "female", skin: "#ffdbc4", hair: "#22d3ee", style: "spacebuns", outfit: "hoodie", top: "#f8fafc", sleeve: "#f8fafc", graphic: "chart", neckphones: "#f472b6", accent: "#f472b6", pants: "#4a4f5a" },
  { gender: "male", skin: "#6b4226", hair: "#1c1c1c", style: "backcap", capColor: "#dc2626", outfit: "varsity", top: "#111827", sleeve: "#dc2626", shirt: "#ffffff", graphic: "pad", beard: true, pants: "#111827" },
  { gender: "female", skin: "#f1c27d", hair: "#1c1c1c", style: "braids", outfit: "tactical", top: "#334155", vest: "#1f2937", earbuds: true, phone: true, pants: "#1f2937" },
  { gender: "male", skin: "#e0ac69", hair: "#3b2414", style: "messy", outfit: "flannel", top: "#3f6212", top2: "#1a2e05", headset: "#e8e8ee", can: true, pants: "#3b5f8f" },
];
function lookFor(m, i) {
  const R = ROSTER[i % ROSTER.length];
  return {
    eyes: ["#3b2a1a", "#2f5d8a", "#3e6b3a", "#5a3a22"][i % 4], shoes: ["#f5f5f5", "#2b2b2b", "#5b3a29", "#1f2a44"][i % 4], size: 0.97 + (i % 5) * 0.015,
    accent: `hsl(${m.hue}, 70%, 50%)`, tint: `hsl(${m.hue}, 55%, 52%)`, shirt: "#ffffff",
    ...R,
    // portrait helpers (2D leaderboard icon)
    shirtDark: R.jacket || R.top || "#222",
  };
}
// 2D portrait for UI (matches the 3D look)
function portrait(m, L) {
  const c = document.createElement("canvas"); c.width = c.height = 96;
  const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, 0, 96); g.addColorStop(0, `hsl(${m.hue}, 45%, 22%)`); g.addColorStop(1, "#07090d");
  x.fillStyle = g; x.fillRect(0, 0, 96, 96);
  x.fillStyle = L.top || L.jacket || L.shirt; x.beginPath(); x.ellipse(48, 100, 36, 26, 0, Math.PI, 0); x.fill();
  x.fillStyle = L.skin; x.fillRect(42, 58, 12, 12);
  x.beginPath(); x.arc(48, 44, 20, 0, Math.PI * 2); x.fill();
  x.fillStyle = L.hair;
  if (L.style === "cap") { x.fillStyle = L.shirtDark; x.beginPath(); x.arc(48, 40, 21, Math.PI, 0); x.fill(); x.fillRect(48, 36, 30, 6); }
  else if (L.style === "buzz") { x.globalAlpha = .7; x.beginPath(); x.arc(48, 42, 21, Math.PI * 1.05, Math.PI * 1.95); x.fill(); x.globalAlpha = 1; }
  else if (L.style === "mohawk") { x.fillRect(43, 18, 10, 18); }
  else { x.beginPath(); x.arc(48, 40, 22, Math.PI * 1.02, Math.PI * 1.98); x.fill(); if (L.style === "long") { x.fillRect(26, 40, 8, 30); x.fillRect(62, 40, 8, 30); } if (L.style === "bun") { x.beginPath(); x.arc(48, 18, 9, 0, Math.PI * 2); x.fill(); } }
  // headset
  x.strokeStyle = "#0b0d12"; x.lineWidth = 5; x.beginPath(); x.arc(48, 44, 24, Math.PI * 1.1, Math.PI * 1.9); x.stroke();
  x.fillStyle = "#0b0d12"; x.fillRect(22, 40, 8, 14); x.fillRect(66, 40, 8, 14);
  x.fillStyle = `hsl(${m.hue}, 90%, 60%)`; x.fillRect(23, 45, 6, 4); x.fillRect(67, 45, 6, 4);
  // face
  x.fillStyle = "#1b1b1b"; x.fillRect(40, 44, 4, 4); x.fillRect(52, 44, 4, 4);
  x.fillStyle = "rgba(0,0,0,.35)"; x.fillRect(44, 54, 8, 2);
  return c.toDataURL();
}

/* ===================== renderer / scene ===================== */
const stage = $("stage");
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
// pixel budget: never render more than ~3.2M pixels (a 4K TV at ratio 1.5 would crawl)
const pxRatio = () => Math.max(0.6, Math.min(1.5, devicePixelRatio, Math.sqrt(3.2e6 / (innerWidth * innerHeight))));
let qScale = 1; // adaptive quality (0.7–1) × pxRatio, tuned live in frame()
const prNow = () => Math.max(0.5, pxRatio() * qScale);
renderer.setPixelRatio(prNow());
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.35;
stage.appendChild(renderer.domElement);

const labels = new CSS2DRenderer();
Object.assign(labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
stage.appendChild(labels.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030508);
scene.fog = new THREE.FogExp2(0x070a18, 0.0075);
// backdrop: deep-navy → violet horizon gradient, neon grid floor and a light starfield (cheap: 1 texture, 1 grid, 1 point cloud)
{
  const c = document.createElement("canvas"); c.width = 4; c.height = 512; const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, "#02040a"); gr.addColorStop(0.45, "#060b1c"); gr.addColorStop(0.62, "#140c2e"); gr.addColorStop(0.72, "#0b1f2e"); gr.addColorStop(1, "#03060c");
  g.fillStyle = gr; g.fillRect(0, 0, 4, 512); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.MeshBasicMaterial({ map: tx, side: THREE.BackSide, fog: false, depthWrite: false }));
  scene.add(sky);
  const N = 900, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { const t = Math.random() * Math.PI * 2, ph = Math.random() * 0.45 * Math.PI, r = 360; pos.set([r * Math.cos(t) * Math.cos(ph), 20 + r * Math.sin(ph), r * Math.sin(t) * Math.cos(ph)], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x9fd8ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7, fog: false })));
}
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.1, 400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.07;
controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI;   // free 360° drag (user request 15 Nov 2026)
controls.minDistance = 5; controls.maxDistance = 90;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.4, 0.95);
{ const bs = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => bs(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))); }
composer.addPass(bloom);
composer.addPass(new OutputPass());

const WIDE_TARGET = new THREE.Vector3(0, 0.8, 4.2);
const WIDE_OFFSET = new THREE.Vector3(0, 31, 41);
function wideScale() { const a = innerWidth / innerHeight; return a < 1.25 ? Math.min(2.4, 1.25 / a * 1.05) : 1; }
camera.position.copy(WIDE_TARGET).add(WIDE_OFFSET.clone().multiplyScalar(wideScale()));
controls.target.copy(WIDE_TARGET);

function resize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  if (!innerWidth || !innerHeight) return;   // hidden / zero-size window: keep the last good size
  renderer.setPixelRatio(prNow()); composer.setPixelRatio(prNow()); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); labels.setSize(innerWidth, innerHeight);
  bloom.resolution.set(innerWidth, innerHeight);
}
addEventListener("resize", resize); resize();

/* lights */
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x1a2230, 1.25));
scene.add(new THREE.AmbientLight(0xffffff, 0.35));
for (const [x, z] of [[-9, -6], [9, -6], [-9, 8], [9, 8]]) { const f = new THREE.PointLight(0xffffff, 60, 26, 1.6); f.position.set(x, 9, z); scene.add(f); }
const key = new THREE.DirectionalLight(0xfff3dd, 1.9);
key.position.set(14, 26, 16); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 70 });
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
scene.add(key);

/* materials */
// LUXURY stage: polished black marble with fine gold veins (procedural, no image download)
function marbleTex(base = "#0b0c0f", vein = "rgba(214,178,94,", n = 26, size = 1024) {
  const c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d");
  x.fillStyle = base; x.fillRect(0, 0, size, size);
  for (let i = 0; i < 1800; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.025})`; const r = Math.random() * 40 + 8; x.beginPath(); x.arc(Math.random() * size, Math.random() * size, r, 0, 7); x.fill(); }
  for (let v = 0; v < n; v++) {
    let px = Math.random() * size, py = Math.random() * size, a = Math.random() * Math.PI * 2; const w = Math.random() * 1.6 + 0.3, al = Math.random() * 0.22 + 0.05;
    x.strokeStyle = vein + al + ")"; x.lineWidth = w; x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 90; k++) { a += (Math.random() - 0.5) * 0.5; px += Math.cos(a) * 9; py += Math.sin(a) * 9; x.lineTo(px, py); }
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const MARBLE = marbleTex("#0b0c0f", "rgba(214,178,94,", 40, 2048); MARBLE.repeat.set(3, 3);
const MARBLE_STAGE = marbleTex("#121318", "rgba(232,205,140,", 46, 2048); MARBLE_STAGE.repeat.set(1, 1);
const GOLD = new THREE.MeshStandardMaterial({ color: 0xd4af62, roughness: 0.22, metalness: 1, emissive: 0x2a1d05, emissiveIntensity: 0.6 });
const M = {
  floor: new THREE.MeshPhysicalMaterial({ map: MARBLE, color: 0xffffff, roughness: 0.38, metalness: 0.08, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
  tile: new THREE.MeshStandardMaterial({ color: 0x1a212c, roughness: 0.5, metalness: 0.35 }),
  desk: new THREE.MeshStandardMaterial({ color: 0x1c1a19, roughness: 0.32, metalness: 0.55 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.5, metalness: 0.4 }),
  bezel: new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.25, metalness: 0.7 }),
  chair: new THREE.MeshStandardMaterial({ color: 0x23272f, roughness: 0.55, metalness: 0.2 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x0b0e13, roughness: 0.05, metalness: 0.9, transparent: true, opacity: 0.55 }),
  pants: new THREE.MeshStandardMaterial({ color: 0x34405a, roughness: 0.8 }),
  shoe: new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.6 }),
  headset: new THREE.MeshStandardMaterial({ color: 0x0d0f14, roughness: 0.35, metalness: 0.5 }),
};
const glowMat = (hex, k = 3) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false });
const C_EM = new THREE.Color(0x22c55e), C_RED = new THREE.Color(0xf43f5e), C_GOLD = new THREE.Color(0xe8c35a), C_NEUT = new THREE.Color(0x3b82f6);

const mesh = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; };
const box = (w, h, d, mat, cast) => mesh(new THREE.BoxGeometry(w, h, d), mat, cast);
const cap = (r, l, mat) => mesh(new THREE.CapsuleGeometry(r, l, 6, 14), mat);
const sph = (r, mat) => mesh(new THREE.SphereGeometry(r, 22, 16), mat);
/* static batching: meshes under `root` that never move and share a material become one mesh (one draw call) */
function mergeStatic(root, ok = () => true) {
  root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), groups = new Map();
  root.traverse(m => { if (!m.isMesh || !m.geometry.index || m.userData.station || !ok(m)) return; if (!groups.has(m.material)) groups.set(m.material, []); groups.get(m.material).push(m); });
  for (const [mat, ms] of groups) { if (ms.length < 2) continue;
    const geos = ms.map(m => { const g = m.geometry.clone(); for (const a of Object.keys(g.attributes)) if (a !== "position" && a !== "normal" && a !== "uv") g.deleteAttribute(a);
      return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)); });
    const merged = mergeGeometries(geos); geos.forEach(g => g.dispose()); if (!merged) continue;
    const mm = mesh(merged, mat, ms.some(m => m.castShadow)); mm.receiveShadow = ms.some(m => m.receiveShadow); root.add(mm);
    for (const m of ms) { m.removeFromParent(); m.geometry.dispose(); } }
}

/* ===================== arena ===================== */
const floor = mesh(new THREE.PlaneGeometry(220, 220), M.floor, false);
floor.rotation.x = -Math.PI / 2; scene.add(floor);
// neon lanes between rows/cols
const SPX = 4.9, SPZ = 4.7, ZOFF = 0.8;
{
  const lane = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd4af62).multiplyScalar(0.55), toneMapped: false });
  // raised marble stage under the trading floor, with a polished gold edge
  const SW = SPX * 5 + 2.2, SD = SPZ * 5 + 2.2;
  const stage = mesh(new THREE.BoxGeometry(SW, 0.12, SD), new THREE.MeshPhysicalMaterial({ map: MARBLE_STAGE, roughness: 0.42, metalness: 0.05, clearcoat: 0.35, clearcoatRoughness: 0.35 }), false);
  stage.position.set(0, -0.055, ZOFF); scene.add(stage);
  for (const [w, d, px, pz] of [[SW + 0.16, 0.08, 0, ZOFF - SD / 2], [SW + 0.16, 0.08, 0, ZOFF + SD / 2], [0.08, SD, -SW / 2, ZOFF], [0.08, SD, SW / 2, ZOFF]]) { const t = box(w, 0.16, d, GOLD, false); t.position.set(px, -0.04, pz); scene.add(t); }
  for (const [px, pz] of [[-SW / 2, ZOFF - SD / 2], [SW / 2, ZOFF - SD / 2], [-SW / 2, ZOFF + SD / 2], [SW / 2, ZOFF + SD / 2]]) {   // gold corner posts with warm light caps
    const post = mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.1, 24), GOLD); post.position.set(px, 0.55, pz); scene.add(post);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), glowMat(0xffe2a0, 2.2)); cap.position.set(px, 1.2, pz); scene.add(cap);
  }
  for (let i = 0; i <= 5; i++) {
    // (lane lines removed: clean marble floor)
  }
  // outer stage ring
  const ring = new THREE.Mesh(new THREE.RingGeometry(25.6, 25.78, 200), glowMat(0xd4af62, 1.5));
  ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.01, 4.5); scene.add(ring);
}

/* futuristic layer: floating holo rings, neon light pylons, floor scan pulse, rising data particles (cheap: basic materials, ~20 meshes) */
const FUT = [];
{ const C = [0, 0, 4.5], cyan = 0x38d6ff, gold = 0xd4af62;
  // 1) two tilted holographic rings orbiting high above the trading floor
  const h1 = new THREE.Mesh(new THREE.TorusGeometry(19, 0.06, 6, 220), glowMat(gold, 1.6)), h2 = new THREE.Mesh(new THREE.TorusGeometry(21.5, 0.04, 6, 220), glowMat(cyan, 1.8));
  for (const h of [h1, h2]) { h.position.set(C[0], 11, C[2]); scene.add(h); }
  const ticks = new THREE.Group(); ticks.position.set(C[0], 11, C[2]); scene.add(ticks);
  for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), glowMat(i % 6 ? cyan : gold, 2)); m.position.set(Math.cos(a) * 19, 0, Math.sin(a) * 19); ticks.add(m); }
  FUT.push(t => { h1.rotation.set(Math.PI / 2 + Math.sin(t * 0.2) * 0.06, 0, t * 0.05); h2.rotation.set(Math.PI / 2 + 0.08, Math.sin(t * 0.15) * 0.05, -t * 0.035); ticks.rotation.y = t * 0.05; ticks.position.y = 11 + Math.sin(t * 0.6) * 0.15; });
  // 2) neon light pylons around the stage, each with a pulsing crown
  const pyl = [];
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + 0.31, x = C[0] + Math.cos(a) * 27.5, z = C[2] + Math.sin(a) * 27.5;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 7, 8), glowMat(i % 2 ? cyan : gold, 2.2)); core.position.set(x, 3.5, z); scene.add(core);
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 7, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })); shell.position.copy(core.position); scene.add(shell);
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), glowMat(i % 2 ? cyan : gold, 2.5)); crown.position.set(x, 7.4, z); scene.add(crown); pyl.push(crown); }
  FUT.push(t => pyl.forEach((c, i) => { c.rotation.y = t * 1.2 + i; c.scale.setScalar(1 + Math.sin(t * 2 + i) * 0.18); }));
  // 3) radar scan pulse sweeping across the marble floor every 7 s
  const pm = new THREE.MeshBasicMaterial({ color: new THREE.Color(cyan).multiplyScalar(1.8), toneMapped: false, transparent: true, opacity: 0, depthWrite: false });
  const pulse = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 160), pm); pulse.rotation.x = -Math.PI / 2; pulse.position.set(C[0], 0.03, C[2]); scene.add(pulse);
  FUT.push(t => { const k = (t % 7) / 7, r = 2 + k * 24; pulse.scale.setScalar(r); pm.opacity = 0.55 * (1 - k); });
  // 4) slow rising data particles above the floor
  const N = 260, pos = new Float32Array(N * 3), sp = new Float32Array(N);
  for (let i = 0; i < N; i++) { const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 22; pos.set([C[0] + Math.cos(a) * r, Math.random() * 12, C[2] + Math.sin(a) * r], i * 3); sp[i] = 0.3 + Math.random() * 0.6; }
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x7fe3ff, size: 0.09, transparent: true, opacity: 0.8, depthWrite: false })));
  let lastP = 0; FUT.push(t => { const d = Math.min(0.1, t - lastP); lastP = t; for (let i = 0; i < N; i++) { let y = pos[i * 3 + 1] + sp[i] * d; if (y > 12) y = 0; pos[i * 3 + 1] = y; } pg.attributes.position.needsUpdate = true; });
}

/* mega screen */
const MEGA_BARS = [];
const MEGA = (() => {
  const W = 2048, H = 680;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const g = new THREE.Group(); g.position.set(0, -1.6, -14.2); scene.add(g);
  const sw = 25, sh = sw * H / W;
  const frame = box(sw + 0.6, sh + 0.6, 0.4, M.bezel); { const gf = box(sw + 0.9, sh + 0.9, 0.3, GOLD); gf.position.set(0, 3.2 + sh / 2, -0.08); g.add(gf); } frame.position.y = 3.2 + sh / 2; g.add(frame);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: 0xe0e0e0 }));
  scr.position.set(0, frame.position.y, 0.21); g.add(scr);
  const strip = box(sw + 0.7, 0.08, 0.1, glowMat(0xe8c35a, 3), false); strip.position.set(0, 3.2 - 0.05, 0.22); g.add(strip);
  const strip2 = strip.clone(); strip2.position.y = 3.2 + sh + 0.35; g.add(strip2);
  for (const x of [-sw / 2 + 2, sw / 2 - 2]) { const leg = box(0.5, 3.4, 0.5, M.dark); leg.position.set(x, 1.7, -0.1); g.add(leg); }
  // side towers with light bars
  for (const s of [-1, 1]) {
    const t = box(1.2, 9, 1.2, M.bezel); t.position.set(s * (sw / 2 + 2.4), 4.5, 0.5); g.add(t);
    for (let k = 0; k < 6; k++) { const b = box(1.24, 0.08, 1.24, glowMat(k % 2 ? 0xfff1cc : 0xe8c35a, 2.6), false); b.position.set(s * (sw / 2 + 2.4), 1 + k * 1.4, 0.5); g.add(b); MEGA_BARS.push([b, k]); }
  }
  return { c, ctx: c.getContext("2d"), tex, W, H };
})();

/* light cones (stage spots) */
const cones = [];
for (const [x, z, col] of [[-12, -6, 0x22c55e], [12, -6, 0xe8c35a], [-12, 10, 0x38bdf8], [12, 10, 0x22c55e]]) {
  const h = 22;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(4.2, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(x, 0.012, z); scene.add(pool);
}

/* ===================== lounge (right-front) + news corner (left-front) ===================== */
const FRONT_Z = 13.6;
const LOUNGE = [], LIBRARY = [];
(() => {
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a3d2b, roughness: 0.6 });
  const sofaM = new THREE.MeshStandardMaterial({ color: 0x2f5a52, roughness: 0.85 });
  const sofaM2 = new THREE.MeshStandardMaterial({ color: 0x6b3b55, roughness: 0.85 });
  const plantM = new THREE.MeshStandardMaterial({ color: 0x2f8f4e, roughness: 0.8 });
  const potM = new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.7 });
  const plant = (x, z, h = 1) => { const pot = mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.4, 14), potM); pot.position.set(x, 0.2, z); scene.add(pot);
    for (let k = 0; k < 5; k++) { const lf = mesh(new THREE.ConeGeometry(0.16, 0.9 * h, 6), plantM); lf.position.set(x + Math.sin(k * 1.3) * 0.12, 0.75 * h, z + Math.cos(k * 1.3) * 0.12); lf.rotation.set(Math.sin(k) * 0.35, 0, Math.cos(k) * 0.35); scene.add(lf); } };
  const label3d = (text, x, y, z, color) => { const c = document.createElement("canvas"); c.width = 1024; c.height = 160; const x2 = c.getContext("2d");
    x2.font = "700 110px Rajdhani, Inter"; x2.textAlign = "center"; x2.fillStyle = color; x2.shadowColor = color; x2.shadowBlur = 30; x2.fillText(text, 512, 118);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.94), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, depthWrite: false })); m.position.set(x, y, z); scene.add(m); return m; };

  // ----- lounge -----
  const rug = mesh(new THREE.PlaneGeometry(11.2, 6.6), new THREE.MeshStandardMaterial({ color: 0x2a1f1a, roughness: 0.95 }), false);
  rug.rotation.x = -Math.PI / 2; rug.position.set(7.6, 0.015, 17.6); scene.add(rug);
  const rugEdge = new THREE.Mesh(new THREE.RingGeometry(0, 0.01, 4), glowMat(0xe8c35a, 2)); scene.add(rugEdge);
  for (const [cx, mat] of [[4.9, sofaM], [10.3, sofaM2]]) {
    for (const [z, face] of [[15.9, Math.PI], [19.3, 0]]) {
      const sofa = new THREE.Group(); sofa.position.set(cx, 0, z); sofa.rotation.y = face; scene.add(sofa);
      const base = box(3.6, 0.42, 0.9, mat); base.position.y = 0.21; sofa.add(base);
      const back = box(3.6, 0.6, 0.22, mat); back.position.set(0, 0.6, 0.38); sofa.add(back);
      for (const sx of [-1.9, 1.9]) { const arm = box(0.22, 0.6, 0.9, mat); arm.position.set(sx, 0.3, 0); sofa.add(arm); }
      for (let k = 0; k < 3; k++) { const cu = box(1.08, 0.12, 0.7, mat); cu.position.set(-1.15 + k * 1.15, 0.47, -0.05); sofa.add(cu);
        LOUNGE.push({ x: cx + (-1.15 + k * 1.15) * (face ? -1 : 1), z: z + (face ? 0.12 : -0.12), rot: face ? Math.PI : 0, approach: face ? z + 0.95 : z - 0.95, aisle: 1.3 }); }
    }
    const table = box(2.2, 0.08, 1.0, wood); table.position.set(cx, 0.42, 17.6); scene.add(table);
    const tleg = box(0.5, 0.38, 0.5, wood); tleg.position.set(cx, 0.19, 17.6); scene.add(tleg);
    for (let k = 0; k < 4; k++) { const cup = mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.12, 12), potM); cup.position.set(cx - 0.7 + k * 0.45, 0.52, 17.5 + (k % 2) * 0.2); scene.add(cup); }
  }
  // fix seat order: cluster -> side -> position (server seat index 0..11)
  // coffee bar
  const bar = box(3.2, 1.05, 0.7, new THREE.MeshStandardMaterial({ color: 0x1d232c, roughness: 0.4, metalness: 0.3 })); bar.position.set(7.6, 0.52, 21.6); scene.add(bar);
  const barTop = box(3.3, 0.06, 0.8, wood); barTop.position.set(7.6, 1.07, 21.6); scene.add(barTop);
  const barLed = box(3.2, 0.03, 0.02, glowMat(0xe8c35a, 3), false); barLed.position.set(7.6, 0.9, 21.26); scene.add(barLed);
  const machine = box(0.5, 0.6, 0.45, M.bezel); machine.position.set(6.6, 1.4, 21.6); scene.add(machine);
  const mLight = box(0.3, 0.06, 0.02, glowMat(0x22c55e, 3), false); mLight.position.set(6.6, 1.55, 21.37); scene.add(mLight);
  plant(2.6, 14.9); plant(12.7, 14.9, 1.2); plant(12.6, 21.4, 1.3); plant(2.6, 21.4);
  label3d("TRADERS LOUNGE", 7.6, 2.6, 22.2, "#E8C35A");
  const lamp = new THREE.PointLight(0xffc98a, 35, 14, 1.8); lamp.position.set(7.6, 4.5, 17.6); scene.add(lamp);

  // ----- news corner -----
  const rug2 = mesh(new THREE.PlaneGeometry(11.2, 6.6), new THREE.MeshStandardMaterial({ color: 0x141c2b, roughness: 0.95 }), false);
  rug2.rotation.x = -Math.PI / 2; rug2.position.set(-7.6, 0.015, 17.6); scene.add(rug2);
  for (const z of [17.0, 19.3]) {
    for (let k = 0; k < 5; k++) {
      const x = -11.2 + k * 1.8;
      const seat = box(1.1, 0.42, 0.75, new THREE.MeshStandardMaterial({ color: 0x23324a, roughness: 0.8 })); seat.position.set(x, 0.21, z); scene.add(seat);
      const back = box(1.1, 0.5, 0.15, new THREE.MeshStandardMaterial({ color: 0x23324a, roughness: 0.8 })); back.position.set(x, 0.62, z + 0.32); scene.add(back);
      LIBRARY.push({ x, z: z + 0.08, rot: 0, approach: z - 0.85, aisle: -1.3 });
    }
  }
  plant(-2.6, 21.4, 1.2); plant(-12.7, 21.4); plant(-12.7, 14.9, 1.1);
  // ----- trading library: a wall of bookshelves behind the reading seats (agents study here) -----
  const BOOKC = [0xb4533a, 0x3a6fb4, 0xd4a72c, 0x3aa074, 0x7c4dbd, 0xc2410c, 0x0e7490, 0xbe185d, 0x4d7c0f, 0xe5e7eb];
  const bookMats = BOOKC.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65 }));
  const shelfM = new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.55 });
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let sIdx = 0; sIdx < 4; sIdx++) {     // wall of shelves on the left side, open face toward the reading room / camera
    const g = new THREE.Group(); g.position.set(-13.55, 0, 15.0 + sIdx * 1.95); g.rotation.y = -Math.PI / 2; scene.add(g);
    const back = box(1.85, 3.0, 0.08, shelfM); back.position.set(0, 1.5, 0.22); g.add(back);
    for (const px of [-0.92, 0.92]) { const side = box(0.08, 3.0, 0.5, shelfM); side.position.set(px, 1.5, 0); g.add(side); }
    for (let r = 0; r < 6; r++) {
      const y = 0.1 + r * 0.5; const plank = box(1.85, 0.05, 0.5, shelfM); plank.position.set(0, y, 0); g.add(plank);
      if (r === 5) break;
      let bx = -0.84;
      while (bx < 0.8) { const w = 0.06 + rnd() * 0.07, h = 0.28 + rnd() * 0.14; if (bx + w > 0.86) break;
        const bk = mesh(new THREE.BoxGeometry(w, h, 0.32), bookMats[Math.floor(rnd() * bookMats.length)], false);
        bk.position.set(bx + w / 2, y + 0.025 + h / 2, -0.02); if (rnd() < 0.08) { bk.rotation.z = 0.25; bk.position.x += 0.03; } g.add(bk); bx += w + 0.008; }
    }
    const led = box(1.8, 0.025, 0.02, glowMat(0x38bdf8, 2.5), false); led.position.set(0, 3.02, -0.24); g.add(led);
    mergeStatic(g);   // ~1 draw call per book colour instead of one per book
  }
  // reading lamps on the seat rows
  for (const lx of [-11.9, -7.6, -3.3]) { const pole = box(0.05, 1.6, 0.05, M.dark); pole.position.set(lx, 0.8, 20.4); scene.add(pole);
    const shade = mesh(new THREE.ConeGeometry(0.28, 0.3, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xe8c35a, emissive: 0x6b4a10, side: THREE.DoubleSide }), false); shade.position.set(lx, 1.65, 20.4); scene.add(shade);
    const bulb = new THREE.PointLight(0xffd59a, 6, 4, 2); bulb.position.set(lx, 1.5, 20.4); scene.add(bulb); }
  label3d("LIBRARY & NEWS", -7.6, 2.6, 22.2, "#38BDF8");
  { const lib = label3d("TRADING LIBRARY", -13.4, 3.45, 17.9, "#E8C35A"); lib.rotation.y = Math.PI / 2; lib.scale.set(0.8, 0.8, 0.8); }
  const lamp2 = new THREE.PointLight(0x9cc8ff, 30, 14, 1.8); lamp2.position.set(-7.6, 4.5, 17.6); scene.add(lamp2);
})();
// news wall (real headlines)
const NEWSWALL = (() => {
  const c = document.createElement("canvas"); c.width = 1400; c.height = 300;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group(); g.position.set(-7.6, 0, 15.05); scene.add(g);
  const fr = box(9.6, 2.15, 0.15, M.bezel); fr.position.y = 1.45; g.add(fr);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(9.3, 1.95), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: 0xdadada })); scr.position.set(0, 1.45, 0.08); g.add(scr);                       // faces the camera / arena
  const scr2 = scr.clone(); scr2.rotation.y = Math.PI; scr2.position.z = -0.08; g.add(scr2);   // faces the readers   // readable from both sides
  for (const x of [-4.2, 4.2]) { const lg = box(0.12, 0.4, 0.12, M.dark); lg.position.set(x, 0.2, 0); g.add(lg); }
  return { c, ctx: c.getContext("2d"), tex, items: [], mood: 0, off: 0 };
})();
const wib = t => { const d = new Date(t), now = Date.now(), hm = d.toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" });
  return now - t > 20 * 3600000 ? d.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short" }) + " " + hm : hm; };
function drawNewsWall() {
  const { ctx: x, c, tex, items, mood } = NEWSWALL;
  x.fillStyle = "#050a12"; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#38BDF8"; x.font = "700 40px Rajdhani, Inter"; x.fillText("LIVE CRYPTO & FINANCE NEWS", 26, 50); { const tw = x.measureText("LIVE CRYPTO & FINANCE NEWS").width; x.fillStyle = "rgba(238,242,247,.45)"; x.font = "500 22px Inter"; x.fillText("· waktu terbit WIB (GMT+7)", 26 + tw + 18, 48); x.font = "700 40px Rajdhani, Inter"; }
  const mc = mood > 0.05 ? "#22C55E" : mood < -0.05 ? "#F43F5E" : "#9aa4b2";
  x.textAlign = "right"; x.fillStyle = mc; x.fillText(`MARKET MOOD ${mood >= 0 ? "+" : ""}${mood.toFixed(2)}`, c.width - 26, 50); x.textAlign = "left";
  const show = items.length ? items.slice(NEWSWALL.off, NEWSWALL.off + 4) : [{ title: "Loading live headlines…", s: 0, src: "" }];
  show.forEach((it, i) => {
    const y = 104 + i * 52;
    x.fillStyle = it.s > 0 ? "#22C55E" : it.s < 0 ? "#F43F5E" : "#64748b"; x.fillRect(26, y - 26, 8, 32);
    x.font = "500 22px Inter"; const meta = (it.t ? wib(it.t) + " · " : "") + it.src, mw = x.measureText(meta).width;
    x.fillStyle = "rgba(238,242,247,.92)"; x.font = "600 30px Inter";
    let t = it.title; while (x.measureText(t + "…").width > c.width - 26 - mw - 40 - 50 && t.length > 10) t = t.slice(0, -2);   // stop 40px before the time/source column
    x.fillText(t === it.title ? t : t + "…", 50, y);
    x.fillStyle = "rgba(238,242,247,.45)"; x.font = "500 22px Inter"; x.textAlign = "right"; x.fillText(meta, c.width - 26, y); x.textAlign = "left";
  });
  tex.needsUpdate = true;
}
async function loadNews() { try { const r = await fetch("/api/news"); if (r.ok) { const d = await r.json(); NEWSWALL.items = d.items; NEWSWALL.mood = d.mood; drawNewsWall(); } } catch (_) {} }
setInterval(() => { if (NEWSWALL.items.length) { NEWSWALL.off = (NEWSWALL.off + 4) % Math.max(4, Math.min(12, NEWSWALL.items.length)); drawNewsWall(); } }, 9000);
setInterval(() => loadNews(), 120000);
drawNewsWall();
setTimeout(() => { if (!NEWSWALL.items.length) loadNews(); }, 15000);
setTimeout(() => { if (!NEWSWALL.items.length) loadNews(); }, 45000);

/* ===================== walking between desk / lounge / news corner ===================== */
function zoneSeat(where, seat) { const arr = where === "lounge" ? LOUNGE : LIBRARY; return arr[seat % arr.length]; }
function deskRoute(st) {           // desk -> front walkway (world coords)
  const g = st.g.position, laneX = g.x + SPX / 2;
  return [new THREE.Vector3(g.x, 0, g.z + 0.24), new THREE.Vector3(g.x, 0, g.z + 2.35), new THREE.Vector3(laneX, 0, g.z + 2.35), new THREE.Vector3(laneX, 0, FRONT_Z)];
}
function zoneRoute(t) {            // front walkway -> seat
  return [new THREE.Vector3(t.aisle, 0, FRONT_Z), new THREE.Vector3(t.aisle, 0, t.approach), new THREE.Vector3(t.x, 0, t.approach), new THREE.Vector3(t.x, 0, t.z)];
}
function goTo(st, where, seat) {
  if (st.where === where && st.seat === seat) return;
  let pts;
  if (where === "desk") pts = [...(st.where === "desk" ? [] : zoneRoute(zoneSeat(st.where, st.seat)).reverse()), ...deskRoute(st).reverse()];
  else pts = [...(st.where === "desk" ? deskRoute(st) : zoneRoute(zoneSeat(st.where, st.seat)).reverse()), ...zoneRoute(zoneSeat(where, seat))];
  pts.unshift(st.pos.clone());
  const target = where === "desk" ? { rot: 0, mode: "desk" } : { rot: zoneSeat(where, seat).rot, mode: where };
  st.route = { pts, i: 1, target };
  st.where = where; st.seat = seat; st.mode = "walk";
}
function placeInstant(st, where, seat) {
  st.where = where; st.seat = seat; st.route = null;
  if (where === "desk") { st.pos.set(st.g.position.x, 0, st.g.position.z + 0.24); st.rot = 0; st.mode = "desk"; }
  else { const t = zoneSeat(where, seat); st.pos.set(t.x, 0, t.z); st.rot = t.rot; st.mode = where; }
}

/* dust */
const dust = (() => {
  const N = 380, g = new THREE.BufferGeometry(), p = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { p[i * 3] = (Math.random() - .5) * 56; p[i * 3 + 1] = Math.random() * 16 + .5; p[i * 3 + 2] = (Math.random() - .5) * 50; }
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  const d = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9ff5c0, size: 0.06, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(d); return d;
})();

/* ===================== players / stations ===================== */
const stations = new Map();
const pickables = [];

function screenTex(w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { c, ctx: c.getContext("2d"), tex: t };
}

function makeStation(meta, i) {
  const col = i % 5, row = Math.floor(i / 5);
  const L = lookFor(meta, i);
  const g = new THREE.Group(); g.position.set((col - 2) * SPX, 0, (row - 2) * SPZ + ZOFF); scene.add(g);
  const hueCol = new THREE.Color(L.shirt);

  // platform + LED edge (P&L colored)
  const plat = mesh(new THREE.CylinderGeometry(2.05, 2.1, 0.1, 64), new THREE.MeshPhysicalMaterial({ map: MARBLE_STAGE, roughness: 0.35, metalness: 0.06, clearcoat: 0.5 }), false); plat.position.y = 0.05; g.add(plat);
  const ledMat = new THREE.MeshBasicMaterial({ color: C_NEUT.clone().multiplyScalar(0.6), toneMapped: false });
  for (const [w, d, x, z] of [[4.12, 0.04, 0, 1.95], [4.12, 0.04, 0, -1.95], [0.04, 3.92, 2.05, 0], [0.04, 3.92, -2.05, 0]]) { /* square LED edge removed: round dais only */ }
  { const halo = new THREE.Mesh(new THREE.RingGeometry(2.08, 2.16, 96), ledMat); halo.rotation.x = -Math.PI / 2; halo.position.y = 0.105; g.add(halo); }
  const sel = new THREE.Mesh(new THREE.RingGeometry(2.25, 2.36, 72), new THREE.MeshBasicMaterial({ color: C_GOLD.clone().multiplyScalar(2.5), toneMapped: false, transparent: true, opacity: 0, side: THREE.DoubleSide }));
  sel.rotation.x = -Math.PI / 2; sel.position.y = 0.14; g.add(sel);

  // desk
  const desk = new THREE.Group(); desk.position.set(0, 0.12, -0.75); g.add(desk);
  const top = box(2.9, 0.07, 1.05, M.desk); top.position.y = 0.76; desk.add(top);
  for (const s of [-1, 1]) { const leg = box(0.08, 0.76, 0.9, M.dark); leg.position.set(s * 1.36, 0.38, 0); desk.add(leg); }
  const under = box(2.8, 0.025, 0.03, glowMat(hueCol, 3.2), false); under.position.set(0, 0.71, 0.5); desk.add(under);
  const mat = box(1.4, 0.008, 0.45, new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.9 })); mat.position.set(0.15, 0.8, 0.22); desk.add(mat);
  const kb = box(0.62, 0.03, 0.2, M.bezel); kb.position.set(0.05, 0.82, 0.25); desk.add(kb);
  const keys = box(0.58, 0.004, 0.16, glowMat(hueCol, 1.2), false); keys.position.set(0.05, 0.838, 0.25); desk.add(keys);
  const mouse = box(0.07, 0.03, 0.11, M.bezel); mouse.position.set(0.62, 0.82, 0.27); desk.add(mouse);

  // triple monitors
  const main = screenTex(512, 300), sideL = screenTex(320, 200), sideR = screenTex(320, 200);
  const mon = (w, h, tx, x, ry) => {
    const grp = new THREE.Group(); grp.position.set(x, 1.38, -0.25); grp.rotation.y = ry; desk.add(grp);
    const bz = box(w + 0.06, h + 0.06, 0.04, M.bezel); grp.add(bz);
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tx.tex, toneMapped: false, color: 0xa8a8a8 })); sc.position.z = 0.021; grp.add(sc);
    return { grp, sc };
  };
  const mM = mon(1.12, 0.66, main, 0, 0);
  const mL = mon(0.78, 0.48, sideL, -1.0, 0.42); mL.grp.position.y = 1.32; mL.grp.position.z = -0.1;
  const mR = mon(0.78, 0.48, sideR, 1.0, -0.42); mR.grp.position.y = 1.32; mR.grp.position.z = -0.1;
  const arm = box(2.1, 0.04, 0.04, M.dark); arm.position.set(0, 1.32, -0.33); desk.add(arm);
  const pole = box(0.06, 0.55, 0.06, M.dark); pole.position.set(0, 1.05, -0.38); desk.add(pole);
  const screenGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.9), new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false }));
  screenGlow.rotation.x = -Math.PI / 2; screenGlow.position.set(0, 0.805, 0.05); desk.add(screenGlow);

  // PC tower with spinning RGB fans
  const pc = new THREE.Group(); pc.position.set(1.72, 0.12, -0.7); g.add(pc);
  const caseB = box(0.34, 0.66, 0.6, M.bezel); caseB.position.y = 0.33; pc.add(caseB);
  const pane = box(0.005, 0.6, 0.54, M.glass, false); pane.position.set(-0.175, 0.33, 0); pc.add(pane);
  const fans = [];
  for (const y of [0.18, 0.46]) {
    const f = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.015, 8, 24), glowMat(hueCol, 3)); f.rotation.y = Math.PI / 2; f.position.set(-0.16, y, 0.1); pc.add(f);
    const blades = box(0.004, 0.16, 0.025, glowMat(hueCol, 1.3), false); blades.position.set(-0.16, y, 0.1); pc.add(blades); fans.push(blades);
  }

  // gaming chair
  const chair = new THREE.Group(); chair.position.set(0, 0.12, 0.2); g.add(chair);
  const seat = box(0.6, 0.1, 0.56, M.chair); seat.position.y = 0.5; chair.add(seat);
  const back = box(0.56, 0.5, 0.09, M.chair); back.position.set(0, 0.82, 0.3); back.rotation.x = 0.12; chair.add(back);
  const wingM = new THREE.MeshStandardMaterial({ color: L.shirtDark, roughness: 0.5 });
  for (const s of [-1, 1]) { const w = box(0.07, 0.46, 0.11, wingM); w.position.set(s * 0.3, 0.82, 0.29); w.rotation.x = 0.12; chair.add(w); }
  const stripe = box(0.1, 0.42, 0.005, glowMat(hueCol, 1.6), false); stripe.position.set(0, 0.82, 0.348); stripe.rotation.x = 0.12; chair.add(stripe);
  const cpole = box(0.06, 0.38, 0.06, M.dark); cpole.position.y = 0.26; chair.add(cpole);
  for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; const s = box(0.04, 0.03, 0.32, M.dark); s.position.set(Math.sin(a) * 0.15, 0.06, Math.cos(a) * 0.15); s.rotation.y = a; chair.add(s); }

  // player
  const P = createPerson(L);
  P.p.position.set(0, 0.12, 0.24); g.add(P.p);
  // cheap invisible hit box for clicking the person (raycasting skinned meshes is expensive)
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.8), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 0.8; hit.scale.set(1.3, 1.15, 1.3); hit.userData.person = true; P.p.add(hit);

  // desk coins (open positions) + holo ring above
  const coins = new THREE.Group(); coins.position.set(-0.85, 0.92, 0.0); desk.add(coins);
  const holo = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.012, 8, 64), new THREE.MeshBasicMaterial({ color: C_EM.clone().multiplyScalar(2), toneMapped: false, transparent: true, opacity: 0.0 }));
  holo.rotation.x = Math.PI / 2; holo.position.set(0, 2.55, 0.35); g.add(holo);

  // nameplate
  const el = document.createElement("div");
  el.className = "lbl";
  el.innerHTML = `<div class="bub"></div><div class="plate"><i style="background:${L.shirt}"></i><span class="lv">1</span><span class="nm">${meta.name}</span><span class="pp flat">+0.00%</span><span class="stt" hidden></span></div>`;
  el.querySelector(".plate").addEventListener("click", e => { e.stopPropagation(); select(meta.id, true); });
  const lbl = new CSS2DObject(el); lbl.position.set(0, 2.45, 0.35); g.add(lbl);

  const st = {
    meta, i, L, g, plat, ledMat, sel, P, main, sideL, sideR, screenGlow, fans, coins, holo, el, under,
    bub: el.querySelector(".bub"), pp: el.querySelector(".pp"), stt: el.querySelector(".stt"), sttTxt: "", lvEl: el.querySelector(".lv"), lbl,
    pos: new THREE.Vector3(g.position.x, 0, g.position.z + 0.24), mode: "desk", rot: 0, route: null, where: "desk", seat: -1, walkPh: 0,
    spark: (meta.spark || []).slice(), live: null, cheer: 0, sad: 0, lastPosKey: "", nextRing: 0, phase: Math.random() * 10,
    candles: makeCandles(), candlesR: makeCandles(),
  };
  for (const m of [plat, top, mM.sc, mL.sc, mR.sc, back, seat]) { m.userData.station = meta.id; pickables.push(m); }
  hit.userData.station = meta.id; pickables.push(hit);
  mergeStatic(g, m => m.material === M.dark || m.material === M.bezel || m.material === wingM);   // desk legs, arms, bezels, chair base
  stations.set(meta.id, st);
  drawMain(st); drawScan(st); drawMind(st);
  return st;
}

/* monitor content */
function makeCandles() { const a = []; let v = 100; for (let i = 0; i < 28; i++) { const o = v; v += (Math.random() - .48) * 3; a.push([o, v, Math.max(o, v) + Math.random() * 1.5, Math.min(o, v) - Math.random() * 1.5]); } return a; }
function stepCandles(a) { const last = a[a.length - 1][1]; const v = last + (Math.random() - .48) * 3; a.push([last, v, Math.max(last, v) + Math.random() * 1.5, Math.min(last, v) - Math.random() * 1.5]); a.shift(); }
const shortRule = k => String(k).replace(/([a-z])([A-Z0-9])/g, "$1 $2").slice(0, 16);
// left monitor: the agent's last scan (6 coins, side, QF grade, taken / skipped + why)
function drawScan(st) {
  const s = st.sideL, { ctx: x, c, tex } = s, A = st.live, sc = A && A.scan;
  x.fillStyle = "#05080c"; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#38BDF8"; x.font = "700 17px Rajdhani, Inter"; x.fillText("SCAN TERAKHIR", 10, 20);
  x.textAlign = "right"; x.fillStyle = "rgba(238,242,247,.45)"; x.font = "600 12px Inter";
  if (sc) { const m = Math.round((Date.now() - sc.t) / 60000); x.fillText(m < 1 ? "baru saja" : m + " mnt lalu", c.width - 10, 20); } x.textAlign = "left";
  const rows = sc ? sc.coins : [];
  if (!rows.length) { x.fillStyle = "rgba(238,242,247,.5)"; x.font = "600 14px Inter"; x.fillText("Menunggu scan pertama…", 10, 60); tex.needsUpdate = true; return; }
  rows.forEach((r, i) => {
    const y = 34 + i * 27;
    x.fillStyle = i % 2 ? "rgba(255,255,255,.025)" : "rgba(255,255,255,.05)"; x.fillRect(4, y, c.width - 8, 25);
    x.fillStyle = r.ok ? "#22C55E" : "#F43F5E"; x.font = "800 15px Inter"; x.fillText(r.ok ? "✓" : "✕", 10, y + 18);
    x.fillStyle = "#EEF2F7"; x.font = "700 15px Rajdhani, Inter"; x.fillText(r.b.slice(0, 8), 28, y + 18);
    x.fillStyle = r.s === "short" ? "#F43F5E" : "#22C55E"; x.font = "700 12px Inter"; x.fillText(r.s === "short" ? "SHORT" : "LONG", 106, y + 17);
    const gc = r.g === "A" ? "#E8C35A" : r.g === "B" ? "#38BDF8" : "#94a3b8"; x.fillStyle = gc; x.fillRect(152, y + 5, 18, 16); x.fillStyle = "#04070b"; x.font = "800 12px Inter"; x.fillText(r.g, 156, y + 18);
    x.fillStyle = r.ok ? "#86efac" : "rgba(238,242,247,.6)"; x.font = "600 11.5px Inter"; x.fillText((r.ok ? "diambil" : r.why).slice(0, 18), 178, y + 17);
  });
  tex.needsUpdate = true;
}
// right monitor: the agent's brain — mini equity, win rate, trades, level, top/bottom rule weights with today's ↑/↓
function drawMind(st) {
  const s = st.sideR, { ctx: x, c, tex } = s, A = st.live, M = A && A.mind;
  x.fillStyle = "#07050c"; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#E8C35A"; x.font = "700 17px Rajdhani, Inter"; x.fillText("OTAK AGENT", 10, 20);
  x.textAlign = "right"; x.fillStyle = "rgba(238,242,247,.6)"; x.font = "700 13px Inter"; x.fillText("Lv " + (A ? A.level : 1), c.width - 10, 20); x.textAlign = "left";
  const pts = st.spark.length > 1 ? [...st.spark, A ? A.eq : START] : [START, A ? A.eq : START];
  const mn = Math.min(...pts), mx = Math.max(...pts), r = Math.max(1e-6, mx - mn), col = pts[pts.length - 1] >= START ? "#22C55E" : "#F43F5E";
  x.beginPath(); pts.forEach((v, i) => { const X = 10 + i / (pts.length - 1) * 140, Y = 70 - (v - mn) / r * 36; i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.strokeStyle = col; x.lineWidth = 2.5; x.stroke();
  x.fillStyle = "rgba(238,242,247,.5)"; x.font = "600 11px Inter"; x.fillText("WIN RATE", 166, 40); x.fillText("TRADES", 250, 40);
  x.fillStyle = "#EEF2F7"; x.font = "700 20px Rajdhani, Inter"; x.fillText(A && A.winRate != null ? Math.round(A.winRate * 100) + "%" : "—", 166, 64); x.fillText(String(A ? A.trades : 0), 250, 64);
  const line = (it, y, good) => { const ar = it.d > 0.001 ? "▲" : it.d < -0.001 ? "▼" : "•";
    x.fillStyle = good ? "#86efac" : "#fda4af"; x.font = "600 12px Inter"; x.fillText(shortRule(it.k), 10, y);
    x.textAlign = "right"; x.fillStyle = "#EEF2F7"; x.font = "700 13px Rajdhani, Inter"; x.fillText(it.w.toFixed(2), c.width - 34, y);
    x.fillStyle = it.d > 0.001 ? "#22C55E" : it.d < -0.001 ? "#F43F5E" : "#64748b"; x.fillText(ar, c.width - 12, y); x.textAlign = "left"; };
  x.fillStyle = "rgba(238,242,247,.4)"; x.font = "700 10px Inter"; x.fillText("BOBOT RULE TERKUAT", 10, 92);
  ((M && M.top) || []).forEach((it, i) => line(it, 108 + i * 15, true));
  x.fillStyle = "rgba(238,242,247,.4)"; x.font = "700 10px Inter"; x.fillText("TERLEMAH", 10, 152);
  ((M && M.bot) || []).forEach((it, i) => line(it, 167 + i * 14, false));
  if (M && !M.top.length) { x.fillStyle = "rgba(238,242,247,.5)"; x.font = "600 12px Inter"; x.fillText("Belum ada bobot (butuh 30 trade/rule)", 10, 112); }
  tex.needsUpdate = true;
}
function drawSide(s, cs, tf) {
  const { ctx, c, tex } = s; ctx.fillStyle = "#05080c"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = "rgba(255,255,255,.05)"; for (let y = 20; y < c.height; y += 30) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(c.width, y); ctx.stroke(); }
  const hi = Math.max(...cs.map(k => k[2])), lo = Math.min(...cs.map(k => k[3])), Y = v => 24 + (hi - v) / (hi - lo) * (c.height - 36);
  const w = (c.width - 16) / cs.length;
  cs.forEach((k, i) => { const up = k[1] >= k[0]; ctx.strokeStyle = ctx.fillStyle = up ? "#22C55E" : "#F43F5E"; const x = 8 + i * w + w / 2; ctx.beginPath(); ctx.moveTo(x, Y(k[2])); ctx.lineTo(x, Y(k[3])); ctx.stroke(); ctx.fillRect(x - w * .32, Y(Math.max(k[0], k[1])), w * .64, Math.max(2, Math.abs(Y(k[0]) - Y(k[1])))); });
  ctx.fillStyle = "rgba(238,242,247,.55)"; ctx.font = "600 14px Inter"; ctx.fillText(tf, 10, 17);
  tex.needsUpdate = true;
}
// main monitor: the position this agent actually executed (rotates through open/pending positions)
function drawPosition(st, P, idx, n) {
  const { ctx, c, tex } = st.main, W = c.width, H = c.height, isS = P.side === "short";
  const roeCol = P.roe > 0.0005 ? "#22C55E" : P.roe < -0.0005 ? "#F43F5E" : "#7dd3fc";
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, isS ? "#1a0710" : "#06150d"); g.addColorStop(1, "#04070b");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(238,242,247,.55)"; ctx.font = "700 18px Rajdhani, Inter"; ctx.fillText(st.meta.name + (n > 1 ? `  ·  ${idx + 1}/${n}` : ""), 16, 26);
  ctx.textAlign = "right"; ctx.fillStyle = P.status === "open" ? "#22C55E" : "#E8C35A"; ctx.fillText(P.status === "open" ? "● POSITION OPEN" : "◌ ORDER PENDING", W - 16, 26); ctx.textAlign = "left";
  ctx.fillStyle = "#EEF2F7"; ctx.font = "700 46px Rajdhani, Inter"; ctx.fillText(P.base, 16, 72);
  const bw = ctx.measureText(P.base).width;
  ctx.fillStyle = isS ? "#F43F5E" : "#22C55E"; ctx.fillRect(28 + bw, 44, 92, 30);
  ctx.fillStyle = "#04070b"; ctx.font = "800 20px Rajdhani, Inter"; ctx.fillText((isS ? "SHORT " : "LONG ") + P.lev + "x", 34 + bw, 66);
  ctx.textAlign = "right"; ctx.fillStyle = roeCol; ctx.font = "700 46px Rajdhani, Inter";
  ctx.fillText(P.status === "open" ? fmtPct(P.roe, 1) : "—", W - 16, 72);
  ctx.font = "600 18px Rajdhani, Inter"; ctx.fillText(P.status === "open" ? fmtUsd(P.upnl, true) : "waiting for fill", W - 16, 96); ctx.textAlign = "left";
  const rows = [["ENTRY", fmtPx(P.entry), "#EEF2F7"], ["MARK", fmtPx(P.mark), "#7dd3fc"], ["TP" + (P.tpHit + 1), fmtPx(P.tp), "#22C55E"], ["SL", fmtPx(P.sl), "#F43F5E"]];
  rows.forEach((r, i) => { const x = 16 + i * ((W - 32) / 4);
    ctx.fillStyle = "rgba(238,242,247,.45)"; ctx.font = "600 14px Inter"; ctx.fillText(r[0], x, 128);
    ctx.fillStyle = r[2]; ctx.font = "700 21px Rajdhani, Inter"; ctx.fillText(r[1], x, 152); });
  // price ladder: SL ... entries ... mark ... TP
  const lv = [P.sl, P.tp, P.mark, ...P.legs.map(l => l[0])].filter(v => v != null && isFinite(v));
  const lo = Math.min(...lv), hi = Math.max(...lv), X = v => 30 + (v - lo) / Math.max(1e-12, hi - lo) * (W - 60), y = 214;
  ctx.fillStyle = "rgba(255,255,255,.06)"; ctx.fillRect(30, y - 5, W - 60, 10);
  const zg = ctx.createLinearGradient(X(P.sl), 0, X(P.tp), 0); zg.addColorStop(0, "rgba(244,63,94,.55)"); zg.addColorStop(1, "rgba(34,197,94,.55)");
  ctx.fillStyle = zg; ctx.fillRect(Math.min(X(P.sl), X(P.tp)), y - 5, Math.abs(X(P.tp) - X(P.sl)), 10);
  const tick = (v, col, lab, up) => { if (v == null) return; const x = X(v); ctx.fillStyle = col; ctx.fillRect(x - 2, y - 14, 4, 28); ctx.font = "700 13px Inter"; ctx.textAlign = "center"; ctx.fillText(lab, x, up ? y - 20 : y + 32); ctx.textAlign = "left"; };
  tick(P.sl, "#F43F5E", "SL", true); tick(P.tp, "#22C55E", "TP", true);
  P.legs.forEach((l, i) => tick(l[0], l[1] ? "#E8C35A" : "rgba(232,195,90,.45)", "E" + (i + 1), false));
  if (P.mark != null) { const x = X(P.mark), pulse = 7 + Math.sin(performance.now() / 180) * 2; ctx.fillStyle = "#7dd3fc"; ctx.beginPath(); ctx.arc(x, y, pulse, 0, Math.PI * 2); ctx.fill(); }
  // equity footer
  const A = st.live, eq = A ? A.eq : START, pnl = A ? A.pnlPct : 0;
  ctx.fillStyle = "rgba(238,242,247,.5)"; ctx.font = "600 16px Inter"; ctx.fillText("Equity " + fmtUsd(eq), 16, H - 18);
  ctx.textAlign = "right"; ctx.fillStyle = pnl >= 0 ? "#22C55E" : "#F43F5E"; ctx.fillText(fmtPct(pnl), W - 16, H - 18); ctx.textAlign = "left";
  tex.needsUpdate = true;
}
function drawMain(st) {
  const ps = st.live && st.live.positions ? [...st.live.positions].sort((a, b) => (b.status === "open") - (a.status === "open")) : [];
  if (ps.length && ps[0].entry != null) { st.posIdx = (st.posIdx || 0) % ps.length; return drawPosition(st, ps[st.posIdx], st.posIdx, ps.length); }
  const { ctx, c, tex } = st.main;
  const A = st.live, pnl = A ? A.pnlPct : 0, eq = A ? A.eq : START;
  const col = pnl > 0.00005 ? "#22C55E" : pnl < -0.00005 ? "#F43F5E" : "#7dd3fc";
  const g = ctx.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, "#071019"); g.addColorStop(1, "#04070b");
  ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "rgba(238,242,247,.7)"; ctx.font = "700 24px Rajdhani, Inter"; ctx.fillText(st.meta.name, 18, 34);
  ctx.textAlign = "right"; ctx.fillStyle = "#E8C35A"; ctx.font = "700 20px Rajdhani, Inter"; ctx.fillText(st.meta.lev + "x · " + st.meta.skill.toUpperCase(), c.width - 18, 34); ctx.textAlign = "left";
  ctx.fillStyle = col; ctx.font = "700 54px Rajdhani, Inter"; ctx.fillText(fmtPct(pnl), 18, 92);
  ctx.fillStyle = "rgba(238,242,247,.6)"; ctx.font = "600 22px Rajdhani, Inter"; ctx.fillText(fmtUsd(eq), 20, 122);
  const pts = st.spark.length > 1 ? [...st.spark, eq] : [START, eq];
  const mn = Math.min(...pts, START), mx = Math.max(...pts, START), r = Math.max(1e-6, mx - mn);
  const X = i => 18 + (i / (pts.length - 1)) * (c.width - 36), Y = v => c.height - 22 - ((v - mn) / r) * 120;
  ctx.strokeStyle = "rgba(255,255,255,.14)"; ctx.setLineDash([5, 6]); ctx.beginPath(); ctx.moveTo(18, Y(START)); ctx.lineTo(c.width - 18, Y(START)); ctx.stroke(); ctx.setLineDash([]);
  const gr = ctx.createLinearGradient(0, c.height - 150, 0, c.height); gr.addColorStop(0, col + "66"); gr.addColorStop(1, col + "00");
  ctx.beginPath(); pts.forEach((v, i) => i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))); ctx.lineTo(X(pts.length - 1), c.height); ctx.lineTo(18, c.height); ctx.closePath(); ctx.fillStyle = gr; ctx.fill();
  ctx.beginPath(); pts.forEach((v, i) => i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))); ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.stroke();
  const n = A ? A.open : 0, pend = A ? A.pending : 0;
  ctx.fillStyle = "rgba(238,242,247,.55)"; ctx.font = "600 18px Inter"; ctx.textAlign = "right"; ctx.fillText(`${n} open · ${pend} pending`, c.width - 18, 92); ctx.textAlign = "left";
  tex.needsUpdate = true;
}

/* mega screen */
let totalHist = [];
function drawMega() {
  const { ctx: x, W, H, tex } = MEGA;
  const A = live ? live.agents : [], T = performance.now() / 1000;
  const eq = A.reduce((s, a) => s + a.eq, 0) || startEq, pnl = eq - startEq;
  const col = pnl > 0.005 ? "#22C55E" : pnl < -0.005 ? "#F43F5E" : "#7dd3fc";
  // living background: deep slate + slowly drifting aurora glows (no grid)
  x.fillStyle = "#05070d"; x.fillRect(0, 0, W, H);
  for (const [c, px, py, r] of [["34,197,94", 0.18 + Math.sin(T * 0.13) * 0.08, 0.35, 620], ["168,85,247", 0.62 + Math.cos(T * 0.11) * 0.1, 0.25 + Math.sin(T * 0.17) * 0.1, 700], ["232,195,90", 0.9 + Math.sin(T * 0.09) * 0.05, 0.85, 520]]) {
    const g = x.createRadialGradient(px * W, py * H, 0, px * W, py * H, r); g.addColorStop(0, `rgba(${c},.16)`); g.addColorStop(1, `rgba(${c},0)`); x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  const sw = ((T * 0.18) % 1.4 - 0.2) * W, sg = x.createLinearGradient(sw - 160, 0, sw + 160, 0); sg.addColorStop(0, "rgba(255,255,255,0)"); sg.addColorStop(0.5, "rgba(255,255,255,.035)"); sg.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = sg; x.fillRect(0, 0, W, H);
  // luxury gold frame with corner ornaments
  const fg = x.createLinearGradient(0, 0, W, 0); fg.addColorStop(0, "#8a6a2a"); fg.addColorStop(0.5, "#f5d98a"); fg.addColorStop(1, "#8a6a2a");
  x.strokeStyle = fg; x.lineWidth = 4; x.strokeRect(14, 14, W - 28, H - 28); x.lineWidth = 1.5; x.strokeStyle = "rgba(232,195,90,.35)"; x.strokeRect(26, 26, W - 52, H - 52);
  x.fillStyle = "#E8C35A"; for (const [cx0, cy0] of [[14, 14], [W - 14, 14], [14, H - 14], [W - 14, H - 14]]) { x.save(); x.translate(cx0, cy0); x.rotate(Math.PI / 4); x.fillRect(-9, -9, 18, 18); x.restore(); }
  // header bar
  const now = new Date(), clock = now.toLocaleTimeString("en-GB", { timeZone: "Asia/Jakarta" });
  x.fillStyle = "#22C55E"; x.font = "700 34px Rajdhani, Inter"; x.fillText("QUANTUM FORGE™", 70, 84);
  x.fillStyle = "#EEF2F7"; x.font = "700 86px Rajdhani, Inter"; x.fillText("AGENT ARENA", 66, 164);
  const pulse = 0.55 + Math.sin(T * 3) * 0.45; x.fillStyle = `rgba(34,197,94,${pulse})`; x.beginPath(); x.arc(82, 199, 10, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#22C55E"; x.font = "700 30px Rajdhani, Inter"; x.fillText("LIVE · BYBIT MARKET DATA", 102, 210);
  x.fillStyle = "rgba(238,242,247,.7)"; x.font = "700 30px JetBrains Mono, monospace"; x.textAlign = "right"; x.fillText(clock + " WIB", 860, 84); x.textAlign = "left";
  // equity block
  x.fillStyle = "rgba(238,242,247,.55)"; x.font = "600 26px Rajdhani, Inter"; x.fillText("TOTAL EQUITY", 70, 272);
  x.fillStyle = "#EEF2F7"; x.font = "700 104px Rajdhani, Inter"; x.fillText(fmtUsd(eq), 64, 366);
  x.fillStyle = col; x.font = "700 52px Rajdhani, Inter"; x.fillText(`${fmtUsd(pnl, true)}  ${fmtPct(pnl / startEq)}`, 70, 428);
  // KPI chips: win rate, open, scanning, BTC regime
  const tr = A.reduce((s, a) => s + (a.trades || 0), 0), wins = A.reduce((s, a) => s + (a.winRate != null ? a.winRate * a.trades : 0), 0), wr = tr ? wins / tr : null;
  const open = A.reduce((s, a) => s + (a.open || 0), 0), pend = A.reduce((s, a) => s + (a.pending || 0), 0), reg = (live && live.regime && live.regime.name || "—").toUpperCase();
  const chips = [["WIN RATE", wr == null ? "—" : (wr * 100).toFixed(1) + "%", wr == null ? "#EEF2F7" : wr >= 0.5 ? "#22C55E" : "#F43F5E"], ["OPEN", String(open), "#7dd3fc"], ["PENDING", String(pend), "#EEF2F7"], ["BTC", reg, reg === "BULL" ? "#22C55E" : reg === "BEAR" || reg === "CRASH" ? "#F43F5E" : "#E8C35A"]];
  chips.forEach(([k, v, c], i) => { const bx = 70 + i * 198, by = 456; x.fillStyle = "rgba(255,255,255,.045)"; x.fillRect(bx, by, 186, 66); x.fillStyle = c; x.fillRect(bx, by, 4, 66);
    x.fillStyle = "rgba(238,242,247,.5)"; x.font = "600 17px Inter"; x.fillText(k, bx + 16, by + 24); x.fillStyle = c; x.font = "700 32px Rajdhani, Inter"; x.fillText(v, bx + 16, by + 56); });
  // right panel rotates: equity chart → heatmap → leaderboard (12s each, crossfade)
  const cx = 900, cy = 50, cw = 1090, ch = 470, cyc = (T / 12) % 3, mode = Math.floor(cyc), fade = Math.min(1, (cyc % 1) * 10, (1 - cyc % 1) * 10);
  x.fillStyle = "rgba(10,14,24,.55)"; x.fillRect(cx, cy, cw, ch); x.strokeStyle = "rgba(232,195,90,.28)"; x.lineWidth = 1.5; x.strokeRect(cx, cy, cw, ch);
  for (let k = 0; k < 3; k++) { x.fillStyle = k === mode ? "#E8C35A" : "rgba(238,242,247,.2)"; x.beginPath(); x.arc(cx + cw - 70 + k * 24, cy + 32, 6, 0, Math.PI * 2); x.fill(); }
  x.save(); x.globalAlpha = fade;
  if (mode === 1 && A.length) megaHeat(x, A, cx, cy, cw, ch);
  else if (mode === 2 && A.length) megaLeaders(x, A, cx, cy, cw, ch);
  else {
    const pts = totalHist.length > 1 ? [...totalHist, eq] : [startEq, eq];
    const mn = Math.min(...pts, startEq), mx = Math.max(...pts, startEq), r = Math.max(1e-6, mx - mn);
    const X = i => cx + 20 + (i / (pts.length - 1)) * (cw - 40), Y = v => cy + ch - 30 - ((v - mn) / r) * (ch - 90);
    x.strokeStyle = "rgba(255,255,255,.18)"; x.setLineDash([10, 10]); x.beginPath(); x.moveTo(cx, Y(startEq)); x.lineTo(cx + cw, Y(startEq)); x.stroke(); x.setLineDash([]);
    const gr = x.createLinearGradient(0, cy, 0, cy + ch); gr.addColorStop(0, col + "70"); gr.addColorStop(1, col + "00");
    x.beginPath(); pts.forEach((v, i) => i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v))); x.lineTo(X(pts.length - 1), cy + ch); x.lineTo(X(0), cy + ch); x.closePath(); x.fillStyle = gr; x.fill();
    x.shadowColor = col; x.shadowBlur = 18; x.beginPath(); pts.forEach((v, i) => i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v))); x.strokeStyle = col; x.lineWidth = 6; x.stroke(); x.shadowBlur = 0;
    const lx = X(pts.length - 1), ly = Y(eq); x.fillStyle = col; x.beginPath(); x.arc(lx, ly, 10 + Math.sin(T * 5) * 3, 0, Math.PI * 2); x.fill();
    x.fillStyle = "rgba(238,242,247,.55)"; x.font = "600 26px Rajdhani, Inter"; x.fillText("COMBINED EQUITY · 25 PLAYERS", cx + 20, cy + 40);
  }
  x.restore();
  megaBottom(x, A, W, H);
  tex.needsUpdate = true;
}
// top-10 leaderboard with win rate and open positions
function megaLeaders(x, A, cx, cy, cw, ch) {
  x.fillStyle = "rgba(238,242,247,.55)"; x.font = "600 26px Rajdhani, Inter"; x.fillText("LEADERBOARD · TOP 10", cx + 20, cy + 40);
  const top = [...A].sort((a, b) => b.pnlPct - a.pnlPct).slice(0, 10), rh = (ch - 70) / 5, cw2 = (cw - 60) / 2;
  top.forEach((a, k) => { const m = metaById(a.id); if (!m) return;
    const bx = cx + 20 + Math.floor(k / 5) * (cw2 + 20), by = cy + 60 + (k % 5) * rh;
    x.fillStyle = k < 3 ? "rgba(232,195,90,.10)" : "rgba(255,255,255,.035)"; x.fillRect(bx, by + 4, cw2, rh - 8);
    x.fillStyle = k === 0 ? "#E8C35A" : k < 3 ? "#f5d98a" : "rgba(238,242,247,.5)"; x.font = "700 34px Rajdhani, Inter"; x.fillText("#" + (k + 1), bx + 14, by + rh / 2 + 12);
    x.fillStyle = "#EEF2F7"; x.font = "700 28px Rajdhani, Inter"; x.fillText(m.name, bx + 80, by + rh / 2 + 2);
    x.fillStyle = "rgba(238,242,247,.5)"; x.font = "600 15px Inter"; x.fillText(`WR ${a.winRate == null ? "—" : Math.round(a.winRate * 100) + "%"} · ${a.trades}t · ${a.open} open`, bx + 80, by + rh / 2 + 24);
    x.fillStyle = a.pnl >= 0 ? "#22C55E" : "#F43F5E"; x.font = "700 30px Rajdhani, Inter"; x.textAlign = "right"; x.fillText(fmtPct(a.pnlPct), bx + cw2 - 16, by + rh / 2 + 12); x.textAlign = "left"; });
}
// 5x5 live heatmap: every agent's P&L%, open positions and current coin
function megaHeat(x, A, cx, cy, cw, ch) {
  x.fillStyle = "rgba(238,242,247,.5)"; x.font = "600 26px Rajdhani, Inter"; x.fillText("LIVE HEATMAP · 25 AGENTS", cx + 20, cy + 40);
  const cols = 5, rows = Math.ceil(A.length / cols), gw = (cw - 40) / cols, gh = (ch - 70) / rows, t = performance.now() / 1000;
  A.forEach((a, i) => {
    const m = metaById(a.id); if (!m) return;
    const bx = cx + 20 + (i % cols) * gw, by = cy + 60 + Math.floor(i / cols) * gh, k = Math.max(-1, Math.min(1, a.pnlPct / 0.05));
    x.fillStyle = k >= 0 ? `rgba(34,197,94,${0.12 + k * 0.5})` : `rgba(244,63,94,${0.12 - k * 0.5})`; x.fillRect(bx + 4, by + 4, gw - 8, gh - 8);
    const live = a.positions && a.positions.find(p => p.status === "open");
    if (live) { x.strokeStyle = `rgba(125,211,252,${0.5 + Math.sin(t * 3 + i) * 0.35})`; x.lineWidth = 3; x.strokeRect(bx + 5, by + 5, gw - 10, gh - 10); }
    x.fillStyle = "#EEF2F7"; x.font = "700 24px Rajdhani, Inter"; x.fillText(m.name.slice(0, 14), bx + 16, by + 34);
    x.fillStyle = a.pnl >= 0 ? "#4ade80" : "#fb7185"; x.font = "700 28px Rajdhani, Inter"; x.fillText(fmtPct(a.pnlPct, 1), bx + 16, by + 66);
    x.fillStyle = "rgba(238,242,247,.6)"; x.font = "600 15px Inter"; x.textAlign = "right";
    x.fillText(live ? (live.side === "short" ? "▼ " : "▲ ") + live.base.slice(0, 7) : a.pending ? a.pending + " pending" : "scanning", bx + gw - 16, by + 66); x.textAlign = "left";
  });
}
// bottom: top-5 strip + live news crawl
function megaBottom(x, A, W, H) {
  // top 5 strip
  const top = [...A].sort((a, b) => b.pnlPct - a.pnlPct).slice(0, 5);
  top.forEach((a, k) => {
    const m = metaById(a.id); if (!m) return;
    const bx = 70 + k * 392, by = 540;
    x.fillStyle = k === 0 ? "rgba(232,195,90,.16)" : "rgba(255,255,255,.04)"; x.fillRect(bx, by, 372, 72);
    x.fillStyle = k === 0 ? "#E8C35A" : "rgba(238,242,247,.5)"; x.font = "700 38px Rajdhani, Inter"; x.fillText("#" + (k + 1), bx + 18, by + 50);
    x.fillStyle = "#EEF2F7"; x.font = "700 30px Rajdhani, Inter"; x.fillText(m.name, bx + 80, by + 48);
    x.fillStyle = a.pnl >= 0 ? "#22C55E" : "#F43F5E"; x.textAlign = "right"; x.fillText(fmtPct(a.pnlPct), bx + 356, by + 50); x.textAlign = "left";
  });
  // news crawl
  const items = NEWSWALL.items || [];
  x.fillStyle = "rgba(0,0,0,.55)"; x.fillRect(0, 626, W, 54);
  x.fillStyle = "#E8C35A"; x.fillRect(0, 626, 190, 54); x.fillStyle = "#04070b"; x.font = "800 26px Rajdhani, Inter"; x.fillText("LIVE NEWS", 26, 662);
  if (items.length) {
    x.save(); x.beginPath(); x.rect(200, 626, W - 200, 54); x.clip();
    x.font = "600 26px Inter";
    const parts = items.slice(0, 20).map(it => ({ t: "  " + (it.cat === "finance" ? "💼 " : "₿ ") + (it.t ? wib(it.t) + " WIB · " : "") + it.title + "  ·  " + it.src + "     ", s: it.s }));
    const total = parts.reduce((a, p) => a + x.measureText(p.t).width, 0) || 1;
    let px = 200 - ((performance.now() / 1000 * 120) % total);
    for (let rep = 0; rep < 2; rep++) for (const p of parts) { const w = x.measureText(p.t).width; if (px + w > 200 && px < W) { x.fillStyle = p.s > 0 ? "#86efac" : p.s < 0 ? "#fda4af" : "rgba(238,242,247,.85)"; x.fillText(p.t, px, 662); } px += w; }
    x.restore();
  }
}

/* ===================== effects ===================== */
const fx = [];
function ring(st, color, maxScale = 6, life = 1.4) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 72), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), toneMapped: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.16; st.g.add(m);
  let t = 0;
  fx.push(dt => { t += dt; const k = t / life; m.scale.setScalar(1 + k * maxScale); m.material.opacity = 0.9 * (1 - k); if (k >= 1) { st.g.remove(m); m.geometry.dispose(); m.material.dispose(); return false; } return true; });
}
function burst(st, color, n = 70, spread = 3) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), vel = [], cols = new Float32Array(n * 3);
  const base = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = 0; pos[i * 3 + 1] = 1.9; pos[i * 3 + 2] = 0.4;
    vel.push([(Math.random() - .5) * spread, Math.random() * 5 + 2.5, (Math.random() - .5) * spread]);
    const c = Math.random() < 0.3 ? C_GOLD : base; cols[i * 3] = c.r * 3; cols[i * 3 + 1] = c.g * 3; cols[i * 3 + 2] = c.b * 3;
  }
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.13, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  st.g.add(p);
  let t = 0;
  fx.push(dt => {
    t += dt;
    for (let i = 0; i < n; i++) { vel[i][1] -= 8 * dt; pos[i * 3] += vel[i][0] * dt; pos[i * 3 + 1] = Math.max(0.15, pos[i * 3 + 1] + vel[i][1] * dt); pos[i * 3 + 2] += vel[i][2] * dt; }
    g.attributes.position.needsUpdate = true; p.material.opacity = Math.max(0, 1 - t / 1.8);
    if (t > 1.8) { st.g.remove(p); g.dispose(); p.material.dispose(); return false; } return true;
  });
}
function beam(st, color) {
  const h = 9;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, h, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), toneMapped: false, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  m.position.set(0, h / 2, 0.2); st.g.add(m);
  let t = 0;
  fx.push(dt => { t += dt; m.material.opacity = Math.sin(Math.min(1, t / 1.6) * Math.PI) * 0.22; m.rotation.y += dt; if (t > 1.6) { st.g.remove(m); m.geometry.dispose(); m.material.dispose(); return false; } return true; });
}
function floatText(st, text, color) {
  const el = document.createElement("div"); el.className = "float"; el.textContent = text; el.style.color = color;
  const o = new CSS2DObject(el); o.position.set(0, 2.9, 0.35); st.g.add(o);
  let t = 0;
  fx.push(dt => { t += dt; o.position.y = 2.9 + t * 0.8; el.style.opacity = String(Math.max(0, 1 - Math.max(0, t - 1.6) / 0.8)); if (t > 2.4) { st.g.remove(o); el.remove(); return false; } return true; });
}

function syncCoins(st) {
  const ps = st.live ? st.live.positions : [];
  const key = ps.map(p => p.base + p.status + (p.roe >= 0 ? 1 : 0)).join("|");
  if (key === st.lastPosKey) return;
  const before = st.coins.children.length;
  st.lastPosKey = key;
  while (st.coins.children.length) { const c = st.coins.children[0]; st.coins.remove(c); c.geometry.dispose(); }
  ps.slice(0, 6).forEach((p, i) => {
    const colr = p.status === "pending" ? 0xe8c35a : p.roe >= 0 ? 0x22c55e : 0xf43f5e;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.035, 24), new THREE.MeshStandardMaterial({ color: colr, metalness: 0.85, roughness: 0.2, emissive: colr, emissiveIntensity: 0.35 }));
    c.castShadow = true;
    c.position.set((i % 3) * 0.23, Math.floor(i / 3) * 0.045 + 0.02, Math.floor(i / 3) * 0.04);
    if (i >= before) { const target = c.position.y; c.position.y += 0.8; fx.push(dt => { c.position.y = Math.max(target, c.position.y - dt * 3); c.rotation.y += dt * 8; return c.position.y > target; }); }
    st.coins.add(c);
  });
}

/* ===================== UI ===================== */
let META = [], live = null, startEq = 25000, selected = null, PORTRAIT = {};
const metaById = id => META.find(m => m.id === id);
const pf = id => `<img class="pf" src="${PORTRAIT[id] || ""}" alt="">`;

/* count-up numbers */
const tweens = {};
function tweenNum(id, val, fmt, colorCls) {
  const el = $(id); if (!el) return;
  const t = tweens[id] || (tweens[id] = { cur: val, to: val });
  if (t.to !== val && Math.abs(val - t.to) > 1e-6) { const card = el.closest(".kpi"); if (card) { card.classList.remove("fl-up", "fl-dn"); void card.offsetWidth; card.classList.add(val > t.to ? "fl-up" : "fl-dn"); } }
  t.to = val; t.fmt = fmt; el.className = colorCls || "";
  if (document.hidden || el.textContent === "$0" || el.textContent === "0" || el.textContent === "—") { t.cur = val; el.textContent = fmt(val); }   // no animation frames in a background tab: show the real value right away
}
// spotlight never runs under the live-activity panel (both can be zoomed)
setInterval(() => { const sp = $("spot"), fd = $("feed"); if (!sp || !fd || isPhone()) return; const top = sp.getBoundingClientRect().top, ft = fd.getBoundingClientRect().top; if (ft > top) sp.style.maxHeight = Math.max(160, ft - top - 10) + "px"; }, 700);
function stepTweens() {
  for (const [id, t] of Object.entries(tweens)) { t.cur += (t.to - t.cur) * 0.12; if (Math.abs(t.to - t.cur) < 0.005) t.cur = t.to; $(id).textContent = t.fmt(t.cur); }
}

/* leaderboard */
const rowsEl = $("rows"), rowEls = new Map(), prevRank = new Map();
const ROW = () => 58 * parseFloat(getComputedStyle(rowsEl).getPropertyValue("--s") || 1);
function buildBoard() {
  for (const m of META) {
    const r = document.createElement("div"); r.className = "row";
    r.innerHTML = `<div class="r24"></div><div class="rk"></div>${pf(m.id)}<div class="who"><div class="nm"><span class="lvb">1</span>${m.name}<span class="mv"></span><span class="busy" hidden></span></div><div class="sk">${m.skill} · ${m.lev}x</div><div class="qs"></div></div><div class="pl"></div><div class="bar"><i></i></div>`;
    r.onclick = () => select(m.id, true);
    rowsEl.appendChild(r); rowEls.set(m.id, r);
  }
}
function updateBoard() {
  const sorted = [...live.agents].sort((a, b) => b.pnlPct - a.pnlPct);
  const rh = ROW(), maxAbs = Math.max(0.001, ...sorted.map(a => Math.abs(a.pnlPct)));
  rowsEl.style.height = sorted.length * rh + "px";
  sorted.forEach((a, i) => {
    const r = rowEls.get(a.id); if (!r) return;
    r.style.transform = `translateY(${i * rh}px)`;
    const rk = r.querySelector(".rk"); rk.textContent = i + 1; rk.className = "rk" + (i < 3 && a.pnl > 0.005 ? " r" + (i + 1) : "");
    const prev = prevRank.get(a.id);
    const mv = r.querySelector(".mv");
    if (prev != null && prev !== i) { mv.textContent = prev > i ? "▲" : "▼"; mv.className = "mv " + (prev > i ? "u" : "d"); clearTimeout(mv._t); mv._t = setTimeout(() => { mv.textContent = ""; }, 6000); }
    prevRank.set(a.id, i);
    const pl = r.querySelector(".pl"); pl.className = "pl " + cls(a.pnl); pl.innerHTML = `${fmtPct(a.pnlPct)}<small>${fmtUsd(a.pnl, true)}</small>`;
    const bar = r.querySelector(".bar i"), w = Math.abs(a.pnlPct) / maxAbs * 50;
    Object.assign(bar.style, a.pnlPct >= 0 ? { left: "50%", width: w + "%", background: "var(--em)" } : { left: (50 - w) + "%", width: w + "%", background: "var(--red)" });
    r.querySelector(".busy").hidden = !(a.activity && a.activity.kind === "scanning");
    r.querySelector(".lvb").textContent = "Lv" + (a.level || 1);
    r.querySelector(".sk").textContent = `${metaById(a.id).skill} · ${metaById(a.id).lev}x` + (a.presence && a.presence.where !== "desk" ? (a.presence.where === "lounge" ? " · ☕ lounge" : " · 📰 news") : "");
    const ci = a.ci ? `${Math.round(a.ci[0] * 100)}–${Math.round(a.ci[1] * 100)}%` : "—";
    const r24 = a.rank24 && a.rankNow && a.rank24 !== a.rankNow ? `<span class="r24 ${a.rankNow < a.rank24 ? "up" : "down"}" data-tip="Ranking 24 jam: dari #${a.rank24} ke #${a.rankNow} (${a.rankNow < a.rank24 ? "naik" : "turun"} ${Math.abs(a.rank24 - a.rankNow)} peringkat)">${a.rankNow < a.rank24 ? "▲" : "▼"}${Math.abs(a.rank24 - a.rankNow)}</span>` : "";
    const qsHtml = `<span>${a.trades}t</span><span>${ci}</span><span class="${(a.mdd || 0) > 0.05 ? "down" : "up"}" data-ftip="DD = max drawdown: penurunan terbesar saldo dari titik puncaknya. Ini ukuran risiko — makin kecil makin aman (hijau ≤ 5%, merah > 5%).">DD${((a.mdd || 0) * 100).toFixed(1)}%</span>` + (a.trades < 30 ? `<span class="luck" data-ftip="? = agent ini baru ${a.trades} trade (< 30). Hasilnya masih bisa kebetulan, belum bisa dinilai skill.">?</span>` : "");
    const qsTip = `${a.trades}t = ${a.trades} trade sudah selesai. ${ci} = rentang win rate yang wajar (95%) — makin lebar, makin belum bisa dibedakan dari keberuntungan. DD = max drawdown, penurunan terbesar dari puncak saldo (hijau ≤ 5% sehat, merah > 5%).` + (a.trades < 30 ? " ? = baru < 30 trade, hasil masih bisa kebetulan." : "");
    { const e = r.querySelector(".r24"); if (e._h !== r24) { e._h = r24; e.outerHTML; e.innerHTML = r24; } }
    const qs = r.querySelector(".qs"); if (qs._h !== qsHtml) { qs._h = qsHtml; qs.innerHTML = qsHtml; } qs.dataset.ftip = qsTip;
    r.classList.toggle("sel", a.id === selected);
    const stn = stations.get(a.id); if (stn) stn.el.classList.toggle("top", i < 3);   // phone: only top 3 + selected keep full nameplates
  });
  if (!rowsEl.classList.contains("anim")) requestAnimationFrame(() => rowsEl.classList.add("anim"));
}

/* feed + ticker */
function evLine(e) {
  const m = metaById(e.agent); if (!m) return null;
  const n = `<b>${m.name}</b>`;
  switch (e.type) {
    case "order": return { c: "", html: `${n} placed <b>${e.sym}</b> ${e.side === "short" ? '<span class="down">SHORT</span>' : '<span class="up">LONG</span>'} ${e.lev}x` };
    case "fill": return { c: "", html: `${n} entered <b>${e.sym}</b> @ ${fmtPx(e.price)}` };
    case "tp": return { c: "tp", html: `${n} ${e.reason} <b>${e.sym}</b>`, amt: e.pnl };
    case "sl": return { c: "sl", html: `${n} stop loss <b>${e.sym}</b>`, amt: e.pnl };
    case "liq": return { c: "liq", html: `${n} liquidated <b>${e.sym}</b>`, amt: e.pnl };
    case "exit": return { c: e.pnl >= 0 ? "tp" : "sl", html: `${n} closed <b>${e.sym}</b> · ${e.reason}`, amt: e.pnl };
    case "chat": return { c: "chat", html: `${n} → <b>${metaById(e.to)?.name || ""}</b>: “${e.msg}”` };
    case "study": return { c: "learn", html: `${n} 📚 studied <b>${e.book}</b>${e.adopted ? ` · ${e.adopted} rule → shadow test` : ""}` };
    case "read": return e.headline ? { c: "", html: `${n} read: ${e.headline.slice(0, 80)}` } : null;
    case "learn": return { c: "learn", html: `${n} ${e.text}` };
    case "riskhalt": return { c: "sl", html: `${n} hit the <b>-10% drawdown</b> rule · risk desk halts new trades for 72h` };
    case "riskresume": return { c: "learn", html: `${n} back from the risk-desk cool-off · peak reset` };
    case "levelup": return { c: "lvl", html: `${n} reached <b>Level ${e.level}</b>` };
    case "break": return { c: "", html: `${n} took a break → ${e.where === "lounge" ? "Traders Lounge" : "News Corner"}` };
    case "dailystop": return { c: "sl", html: `${n} hit the daily loss limit (${(e.pct * 100).toFixed(1)}%) — paused until tomorrow` };
    case "evolve": return { c: "lvl", html: `${n} evolved: inherited <b>${metaById(e.from)?.name || ""}</b>'s playbook` };
    case "cancel": return { c: "", html: `${n} cancelled <b>${e.sym}</b> · ${e.reason}` };
    case "analysis": return e.opened && e.opened.length ? { c: "", html: `${n} found setup: <b>${e.opened.join(", ")}</b>` } : { c: "", html: `${n} scanned ${e.skipped} coins · no setup` };
    default: return null;
  }
}
const feedList = $("feed-list");
const FEED_KEEP = [], FEED_SEEN = new Set(), DAY = 864e5;
(async () => { try { const r = await fetch("/api/activity"); if (!r.ok) return; const { events } = await r.json();
  for (let i = 0; i < 100 && typeof metaById === "function" && !META.length; i++) await new Promise(z => setTimeout(z, 200));
  for (const e of events) { const l = evLine(e); if (l) pushFeed(e, l); } } catch (_) {} })();
function refillFeed() { feedList.innerHTML = ""; for (const [e, l] of FEED_KEEP.filter(([e]) => e.t >= Date.now() - DAY).slice(-400)) pushFeed(e, l, true); }
setInterval(() => { const lim = Date.now() - DAY; while (FEED_KEEP.length && FEED_KEEP[0][0].t < lim) FEED_KEEP.shift(); for (const d of [...feedList.children]) if (+d.dataset.t < lim) d.remove(); }, 60000);
function pushFeed(e, l, replay) {
  if (e.t < Date.now() - DAY) return;
  if (e.id != null && !replay) { if (FEED_SEEN.has(e.id)) return; FEED_SEEN.add(e.id); }
  if (!replay) { FEED_KEEP.push([e, l]); if (FEED_KEEP.length > 2000) FEED_KEEP.shift(); }
  const d = document.createElement("div"); d.className = "ev " + l.c; d.dataset.t = e.t;
  d.innerHTML = `${pf(e.agent)}<span>${l.html}</span>` + (l.amt != null ? `<span class="amt ${cls(l.amt)}">${fmtUsd(l.amt, true)}</span>` : `<span class="tm">${new Date(e.t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>`);
  d.onclick = () => select(e.agent, true);
  feedList.prepend(d);
  const max = $("feed").classList.contains("pfull") ? 400 : Math.max(3, Math.floor(($("feed").clientHeight - 44) / (36 * parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s") || 1))));
  while (feedList.children.length > max) feedList.lastChild.remove();
}
const tk = $("tk"); let tkX = 0;
function pushTicker(e, l) {
  if (e.type === "analysis" && !(e.opened && e.opened.length)) return;
  const d = document.createElement("span"); d.className = "tk-item";
  d.innerHTML = `${pf(e.agent)}<span>${l.html}</span>${l.amt != null ? `<b class="${cls(l.amt)}">${fmtUsd(l.amt, true)}</b>` : ""}`;
  tk.appendChild(d);
}
function fillTickerIdle() {
  if (!live || tk.scrollWidth > tk.parentElement.clientWidth * 2) return;
  const top = [...live.agents].sort((a, b) => b.pnlPct - a.pnlPct).slice(0, 8);
  for (const a of top) { const m = metaById(a.id); const d = document.createElement("span"); d.className = "tk-item"; d.innerHTML = `${pf(a.id)}<b>${m.name}</b><span class="${cls(a.pnl)}">${fmtPct(a.pnlPct)}</span><span>${a.open} open</span>`; tk.appendChild(d); }
}
function stepTicker(dt) {
  tkX -= dt * 70 * parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s") || 1);
  const first = tk.firstElementChild;
  if (first && -tkX > first.offsetWidth) { tkX += first.offsetWidth; first.remove(); }
  if (!tk.children.length) tkX = tk.parentElement.clientWidth;
  tk.style.transform = `translateX(${tkX}px)`;
}

/* big-win banner */
let bwTimer = null;
function bigWin(e, label, loss) {
  const m = metaById(e.agent);
  $("bigwin").innerHTML = `<div class="bw ${loss ? "loss" : ""}">${pf(e.agent)}<div><div class="k">${loss ? "RISK EVENT" : "BIG WIN"}</div><div class="t">${m.name} · ${label} ${e.sym}</div></div><div class="a ${loss ? "down" : "up"}">${fmtUsd(e.pnl, true)}</div></div>`;
  $("bigwin").classList.add("on");
  clearTimeout(bwTimer); bwTimer = setTimeout(() => $("bigwin").classList.remove("on"), 5200);
}

/* ===== sound (Web Audio, off until the user turns it on) ===== */
let AC = null, soundOn = false;
try { soundOn = localStorage.getItem("qf_sound") === "1"; } catch (_) {}
function tone(freq, t0, len, type = "sine", vol = 0.12) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, AC.currentTime + t0);
  g.gain.setValueAtTime(0.0001, AC.currentTime + t0);
  g.gain.exponentialRampToValueAtTime(vol, AC.currentTime + t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + t0 + len);
  o.connect(g).connect(AC.destination); o.start(AC.currentTime + t0); o.stop(AC.currentTime + t0 + len + 0.05);
}
function sfx(kind) {
  if (!soundOn) return;
  if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
  if (AC.state === "suspended") AC.resume();
  if (kind === "tp") { tone(660, 0, .18, "triangle"); tone(880, .09, .22, "triangle"); tone(1320, .18, .35, "sine", .09); }
  else if (kind === "big") { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * .08, .4, "triangle", .1)); }
  else if (kind === "sl") { tone(330, 0, .25, "sawtooth", .05); tone(220, .12, .35, "sawtooth", .05); }
  else if (kind === "liq") { tone(180, 0, .6, "sawtooth", .08); tone(120, .2, .7, "square", .04); }
  else if (kind === "fill") { tone(990, 0, .08, "sine", .05); }
}
function renderSoundBtn() { const b = $("btn-sound"); b.textContent = soundOn ? "🔊" : "🔇"; b.classList.toggle("on", soundOn); }
$("btn-sound").onclick = () => { soundOn = !soundOn; try { localStorage.setItem("qf_sound", soundOn ? "1" : "0"); } catch (_) {} renderSoundBtn(); if (soundOn) sfx("fill"); };
renderSoundBtn();

/* ===== TV mode: fullscreen + hide cursor when idle ===== */
function toggleTV() {
  if (!document.fullscreenElement) { document.documentElement.requestFullscreen?.().catch(() => {}); document.body.classList.add("tv"); $("btn-tv").classList.add("on"); }
  else { document.exitFullscreen?.(); }
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) { document.body.classList.remove("tv"); $("btn-tv").classList.remove("on"); } });
$("btn-tv").onclick = toggleTV;
addEventListener("keydown", e => { if (e.key === "f" || e.key === "F") toggleTV(); if (e.key === "s" || e.key === "S") $("btn-sound").click(); });
let idleT = null;
addEventListener("pointermove", () => { document.body.classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add("idle"), 3000); });

function levelBanner(e) {
  const m = metaById(e.agent);
  $("bigwin").innerHTML = `<div class="bw lvl">${pf(e.agent)}<div><div class="k">LEVEL UP</div><div class="t">${m.name} · self-learning</div></div><div class="a" style="color:var(--gold)">Lv ${e.level}</div></div>`;
  $("bigwin").classList.add("on"); clearTimeout(bwTimer); bwTimer = setTimeout(() => $("bigwin").classList.remove("on"), 4200);
}
/* ===== Signal Lab ===== */
const OUT_COL = { TP1: "#4ade80", TP2: "#22C55E", TP3: "#15803d", TRAIL: "#38bdf8", BREAKEVEN: "#94a3b8", TIMEOUT: "#a3a3a3", SL: "#F43F5E", LIQ: "#a855f7", MISSED: "#475569", EXPIRED: "#334155" };
const outCol = k => OUT_COL[k] || (k.includes("SL") ? "#fb7185" : k.includes("TRAIL") ? "#38bdf8" : k.startsWith("TP") ? "#86efac" : "#64748b");
const pc = x => x == null ? "—" : (x * 100).toFixed(1) + "%";
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const TIP = {
  cond: "Kondisi pasar yang tercatat tepat saat agent masuk posisi, misalnya 'RSI < 30' atau 'BTC sedang naik'.",
  n: "Jumlah trade yang sudah selesai saat kondisi ini BENAR. Makin besar, makin bisa dipercaya (idealnya 30+).",
  wt: "Persentase trade yang berakhir profit ketika kondisi ini BENAR saat entry.",
  wf: "Persentase trade yang berakhir profit ketika kondisi ini TIDAK terpenuhi saat entry — sebagai pembanding.",
  edge: "Selisih win rate (benar − tidak). Positif/hijau = kondisi ini membantu menang; negatif/merah = sebaiknya dihindari.",
};
const SUGCOL = { exit: "#22C55E", filter: "#38BDF8", params: "#E8C35A", grade: "#F59E0B", risk: "#94A3B8", live: "#A78BFA", data: "#64748B" };
function renderSuggestA(list) {
  return (list || []).map(s => `<li style="--sg:${SUGCOL[s.tag] || "#22C55E"}"><span class="tg">${s.tag}</span><b>${esc(s.title)}</b><div class="sev">${esc(s.evidence)}</div><div class="sac">→ ${esc(s.action)}</div></li>`).join("") || "<li>Mengumpulkan data…</li>";
}

const SKILL_LEARN_TIP = "Skill learning: kemampuan agent yang tumbuh sendiri dari pengalaman (LIVE, uang simulasi). Angka naik saat agent memindai pasar, membaca berita, mengobrol, dan dari hasil trade — bukan janji profit.";
const BRAIN_SKILL_TIP = {
  analysis: "ANALYSIS: ketelitian membaca grafik & indikator. Naik setiap kali agent memindai pasar.",
  risk: "RISK: kemampuan mengelola risiko. Naik terutama setelah rugi/kena SL, supaya agent lebih hati-hati (ukuran posisi & leverage).",
  timing: "TIMING: ketepatan waktu masuk/keluar. Naik saat trade berhasil kena target.",
  news: "NEWS: pemahaman berita pasar. Naik saat agent membaca berita di news wall atau perpustakaan.",
  social: "SOCIAL: belajar dari agent lain. Naik saat mengobrol di lounge; makin tinggi, makin mudah mengadopsi rule dari teman (tetap lewat uji 30 trade).",
};
function learnedTip(x) {
  const t = String(x);
  if (/MTF|4H trend/i.test(t)) return "4H Trend Up (MTF): sebelum masuk, agent cek grafik 4 jam. Hanya ambil posisi bila tren 4 jam searah (naik untuk LONG). MTF = multi-timeframe.";
  if (/ATR/i.test(t)) { const m = /([\d.]+)-([\d.]+)%/.exec(t); return `ATR ${m ? m[1] + "–" + m[2] + "%" : ""}: ATR = rata-rata jarak gerak harga per candle. Rule ini hanya ambil koin yang geraknya cukup (tidak mati) tapi tidak terlalu liar.`; }
  if (/R:R/.test(t)) return "R:R: perbandingan potensi untung (ke TP1) vs potensi rugi (ke SL). Rule ini hanya ambil setup dengan R:R minimal sebesar angka itu.";
  if (/RSI/.test(t)) return "RSI: indikator kekuatan harga 0–100. Rendah = sudah banyak dijual (oversold), tinggi = sudah naik banyak (overbought).";
  if (/Volume rank/i.test(t)) return "Likuiditas: hanya koin dengan volume transaksi terbesar (peringkat di bawah angka itu), supaya mudah masuk/keluar.";
  if (/TP1 room/i.test(t)) return "Ruang ke TP1: jarak harga sekarang ke target pertama harus cukup lebar supaya layak diambil.";
  if (/Pullback/i.test(t)) return "Pullback: harga harus sudah turun sedikit dari puncaknya dulu, supaya tidak membeli di pucuk.";
  if (/24h/.test(t)) return "Momentum 24 jam: perubahan harga koin dalam 24 jam terakhir harus memenuhi batas ini.";
  if (/news/i.test(t)) return "Berita: rule berbasis sentimen berita koin (dari news wall). Positif = mendukung, negatif = dihindari.";
  if (/Funding/i.test(t)) return "Funding: biaya antar trader futures. Bila terlalu besar di satu sisi, pasar terlalu ramai — rule ini menghindarinya.";
  if (/BTC regime/i.test(t)) return "Rezim BTC: hanya masuk saat BTC tidak sedang turun (bull/range).";
  if (/mood/i.test(t)) return "Mood pasar: sentimen pasar secara umum dari berita tidak boleh terlalu negatif.";
  if (/EMA|Trend up/i.test(t)) return "EMA: garis rata-rata harga. Rule ini memastikan harga berada di tren yang benar sebelum masuk.";
  if (/Bollinger|band/i.test(t)) return "Bollinger Band: pita di sekitar harga rata-rata. Dekat pita bawah = harga relatif murah.";
  return "Rule yang dipelajari agent: lolos uji bayangan minimal 30 trade sebelum dipakai trading (LIVE, uang simulasi).";
}
// plain-language explanations for newbies (hover a row name in the LAB)
const SKILL_TIP = {
  trend: "Trend following: ikut arah tren yang sedang berjalan (beli saat harga naik terus).",
  meanrev: "Mean reversion: beli saat harga turun terlalu jauh dari rata-ratanya, berharap kembali ke rata-rata.",
  momentum: "Momentum: masuk saat harga bergerak cepat ke satu arah, keluar cepat di target pertama.",
  breakout: "Breakout: masuk saat harga menembus batas atas/bawah yang sebelumnya sulit ditembus.",
  conserv: "Konservatif: sangat selektif, leverage kecil, utamakan modal aman.",
  degen: "Degen: agresif, leverage tinggi dan banyak posisi sekaligus. Untung/rugi besar.",
  rr: "Risk:Reward: hanya ambil setup yang potensi untungnya sepadan dengan risikonya.",
  oversold: "Oversold: beli saat koin sudah dijual berlebihan (RSI rendah), menunggu pantulan.",
  bluechip: "Blue-chip: hanya koin besar dan likuid (BTC, ETH, dll).",
  contrarian: "Contrarian: melawan arus — masuk berlawanan dengan mayoritas pasar.",
  vol: "Volatility: cari koin yang sedang bergerak liar untuk peluang cepat.",
  balanced: "Seimbang: campuran beberapa gaya dengan risiko sedang.",
  range: "Range trader: beli di bawah, jual di atas saat harga bergerak menyamping.",
  liquidity: "Liquidity: hanya koin dengan volume transaksi besar supaya mudah masuk/keluar.",
  rsiturn: "RSI turn: masuk saat indikator RSI berbalik arah dari zona ekstrem.",
};
function rowTip(k) {
  const t = String(k), m = (re) => re.exec(t);
  let r;
  if (SKILL_TIP[t]) return SKILL_TIP[t];
  if (t === "E1 only") return "Hanya Entry 1 yang terisi — harga tidak turun jauh setelah masuk.";
  if (/E2\/E3/.test(t)) return "Entry 2/3 ikut terisi — harga sempat turun lebih dalam (averaging), biasanya tanda posisi sempat tertekan.";
  if (t === "4H up") return "Saat entry, tren di grafik 4 jam sedang naik.";
  if (t === "4H down") return "Saat entry, tren di grafik 4 jam sedang turun.";
  if (/^(UP|DOWN|RANGE|CRASH)$/.test(t)) return { UP: "BTC sedang naik saat entry.", DOWN: "BTC sedang turun saat entry.", RANGE: "BTC bergerak menyamping (tidak jelas arah) saat entry.", CRASH: "BTC sedang jatuh tajam saat entry." }[t];
  if ((r = m(/^(\d+)-(\d+)x$/))) return "Trade dengan leverage " + r[1] + " sampai " + r[2] + "x: untung dan rugi dikali sebesar itu dari pergerakan harga. Makin besar, makin berisiko.";
  if ((r = m(/^(\d+)x$/))) return "Trade dengan leverage " + r[1] + "x: untung/rugi dikali " + r[1] + " dari pergerakan harga.";
  if (/lower band/i.test(t)) return "Harga dekat garis bawah Bollinger Band — area yang sering jadi titik pantul naik.";
  if (/upper band/i.test(t)) return "Harga dekat garis atas Bollinger Band — area yang sering jadi titik balik turun.";
  if (/mid Bollinger/i.test(t)) return "Harga di bawah garis tengah Bollinger (rata-rata 20 candle) — masih ada ruang naik ke rata-rata.";
  if ((r = m(/RSI\s*<\s*(\d+)/))) return "RSI di bawah " + r[1] + ": koin sedang lemah/banyak dijual. Makin rendah, makin 'murah' secara teknikal.";
  if ((r = m(/RSI in (\d+)-(\d+)/))) return "RSI antara " + r[1] + " dan " + r[2] + ": momentum sedang, belum terlalu panas atau terlalu lemah.";
  if (/RSI not overbought/i.test(t)) return "RSI belum di zona jenuh beli (overbought), jadi harga belum terlalu mahal.";
  if ((r = m(/24h\s*≥\s*\+?([\d.]+)%/))) return "Harga naik minimal " + r[1] + "% dalam 24 jam terakhir.";
  if (/ATR/.test(t)) return "ATR = rata-rata besar gerakan harga per jam. Rentang ini berarti volatilitas wajar, tidak terlalu sepi atau liar.";
  if (/BTC regime/i.test(t)) return "Kondisi BTC tidak sedang bearish (turun). Altcoin biasanya ikut BTC.";
  if (/Funding/i.test(t)) return "Funding rate tidak ekstrem: pasar tidak terlalu ramai di satu sisi, risiko 'squeeze' lebih kecil.";
  if ((r = m(/Pullback\s*≥\s*([\d.]+)%/))) return "Entry minimal " + r[1] + "% di bawah harga sekarang — beli saat harga koreksi, bukan mengejar.";
  if (/negative news/i.test(t)) return "Tidak ada berita negatif tentang koin ini saat entry.";
  if (/news/i.test(t)) return "Ada berita positif tentang koin ini saat entry.";
  if ((r = m(/TP1 room\s*≥\s*([\d.]+)%/))) return "Jarak ke target pertama (TP1) minimal " + r[1] + "% — cukup ruang untuk profit setelah fee.";
  if ((r = m(/Volume rank\s*≤\s*(\d+)/))) return "Koin termasuk " + r[1] + " teratas berdasarkan volume transaksi — mudah dibeli/dijual.";
  if (/Trend up|EMA25\s*>\s*EMA99/.test(t)) return "Tren naik: rata-rata harga jangka pendek (EMA25) di atas jangka panjang (EMA99).";
  if (/Trend down|EMA25\s*<\s*EMA99/.test(t)) return "Tren turun: rata-rata jangka pendek (EMA25) di bawah jangka panjang (EMA99).";
  if (/EMA25 (rising|naik)/i.test(t)) return "Garis rata-rata EMA25 sedang menanjak — tren jangka pendek menguat.";
  if (/above EMA25|> EMA25/i.test(t)) return "Harga di atas garis EMA25 — pembeli masih menguasai.";
  if (/Breakout/i.test(t)) return "Harga menembus titik tertinggi 24 jam terakhir.";
  if ((r = m(/R:R\s*≥?\s*([\d.]+)/))) return "Risk:Reward ≥ " + r[1] + ": potensi untung minimal " + r[1] + "x dari potensi rugi.";
  if (/4H/.test(t)) return "Konfirmasi dari grafik 4 jam (timeframe lebih besar) searah dengan posisi.";
  if (/mood/i.test(t)) return "Sentimen berita pasar secara umum tidak negatif.";
  if (/1h|momentum/i.test(t)) return "Harga sedang bergerak naik dalam 1 jam terakhir (momentum).";
  if (/not hot|overextended/i.test(t)) return "Harga belum naik terlalu tinggi dalam waktu singkat (tidak 'kepanasan').";
  if (/dip|Dip/.test(t)) return "Harga sedang turun sementara (dip) — kesempatan beli lebih murah.";
  return "Kondisi yang dicatat saat agent masuk posisi.";
}
const tipTd = k => `<td data-tip="${esc(rowTip(k))}">${esc(k)}</td>`;
function tbl(title, obj) {
  const rows = Object.entries(obj || {}).filter(([, v]) => v && v.n); if (!rows.length) return "";
  return `<div class="lab-card"><h3>${title}</h3><table class="lt"><tr><th></th><th>Trades</th><th>Win rate</th><th>Avg ROE</th><th>P&L</th></tr>${rows.map(([k, v]) => `<tr>${tipTd(k)}<td class="num">${v.n}</td><td class="num">${pc(v.wr)}</td><td class="num ${cls(v.avgRoe || 0)}">${pc(v.avgRoe)}</td><td class="num ${cls(v.pnl)}">${fmtUsd(v.pnl, true)}</td></tr>`).join("")}</table></div>`;
}
async function openLab() {
  $("lab").classList.add("on"); userUntil = performance.now() + 3600000;
  const r = await fetch("/api/lab"); if (!r.ok) return;
  const L = await r.json();
  const outs = Object.entries(L.outcomes).sort((a, b) => b[1] - a[1]), tot = outs.reduce((s, x) => s + x[1], 0) || 1;
  $("lab-body").innerHTML = `
    <div class="lab-kpis">
      <div><label>QF setups taken</label><b>${L.placed}</b></div>
      <div><label>Fill rate</label><b>${pc(L.fillRate)}</b></div>
      <div><label>Win rate</label><b>${pc(L.wr)}</b></div>
      <div><label>Profit factor</label><b>${L.pf == null ? "—" : L.pf.toFixed(2)}</b></div>
      <div><label>Avg ROE / trade</label><b class="${cls(L.avgRoe || 0)}">${pc(L.avgRoe)}</b></div>
      <div><label>BTC regime</label><b class="${L.regime.name === "bull" ? "up" : L.regime.name === "range" ? "" : "down"}">${L.regime.name.toUpperCase()}</b></div>
    </div>
    <div class="lab-card"><h3>Outcome of every QF setup</h3>
      <div class="obar">${outs.map(([k, v]) => `<span style="flex:${v};background:${outCol(k)}">${v / tot > 0.06 ? k : ""}</span>`).join("")}</div>
      <div class="olegend">${outs.map(([k, v]) => `<span><i style="background:${outCol(k)}"></i>${k} ${v} (${(v / tot * 100).toFixed(0)}%)</span>`).join("")}</div></div>
    <div class="lab-card"><h3>Saran untuk menaikkan akurasi &amp; win rate</h3>${L.suggestMeta ? `<div style="font-size:12px;color:var(--dim);margin:-4px 0 8px">🕒 Dibuat ${new Date(L.suggestMeta.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} WIB · data backtest ${L.suggestMeta.backtest ? new Date(L.suggestMeta.backtest).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " WIB" : "—"}</div>` : ""}<ul class="sug sug2">${renderSuggestA(L.suggest)}</ul></div>
    <div class="lab-grid">
      <div>
        <div class="lab-card"><h3>Recommendations for the QF signal</h3><ul class="ins">${L.insights.map(i => `<li>${i}</li>`).join("") || "<li>Collecting data…</li>"}</ul></div>
        <div class="lab-card"><h3>Which conditions actually win (all 25 agents)</h3><table class="lt"><tr><th data-tip="${TIP.cond}">Condition at entry</th><th data-tip="${TIP.n}">n</th><th data-tip="${TIP.wt}">Win when true</th><th data-tip="${TIP.wf}">Win when false</th><th data-tip="${TIP.edge}">Edge</th></tr>
          ${L.rules.map(x => `<tr>${tipTd(x.rule)}<td class="num">${x.nTrue}</td><td class="num">${pc(x.wrTrue)}</td><td class="num">${pc(x.wrFalse)}</td><td class="num ${cls(x.edge || 0)}">${x.edge == null ? "—" : (x.edge >= 0 ? "+" : "") + (x.edge * 100).toFixed(1)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">Needs at least 5 finished trades per condition.</td></tr>`}</table></div>
      </div>
      <div>
        ${tbl("By BTC regime", Object.fromEntries(Object.entries(L.byRegime || {}).map(([k, v]) => [({ bull: "UP", bear: "DOWN", range: "RANGE", crash: "CRASH" })[k] || k, v])))}${tbl("By leverage", L.byLev)}${tbl("By entry depth", { "E1 only": L.byLeg.e1only, "E2/E3 filled": L.byLeg.deep })}${tbl("By 4H trend (MTF)", L.byMtf)}${tbl("By trading skill", L.bySkill)}
        <div class="lab-card"><h3>Evolution</h3><div class="desc" style="font-size:12px;color:var(--dim)">Next weekly evolution: ${new Date(L.nextEvolveAt).toLocaleString("en-GB", { timeZone: "Asia/Jakarta" })} WIB — bottom 3 agents inherit a mutated copy of the top 3 playbooks.</div></div>
      </div>
    </div>`;
}
$("btn-lab").onclick = openLab;
/* ===================== PROGRESS: hourly win rate + total PnL since hour 0 ===================== */
let progTimer = null;
function lineChart(cv, labels, series, o, prog = 1, hov = -1) {
  cv._lc = [labels, series, o];
  const dpr = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr;
  const x = cv.getContext("2d"); x.scale(dpr, dpr); x.clearRect(0, 0, W, H);
  const pl = 64, pr = 18, pt = 14, pb = 28, all = series.flatMap(s => s.data).filter(v => v != null);
  let lo = o.min ?? Math.min(...all), hi = o.max ?? Math.max(...all); if (o.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } const pad = (hi - lo) * 0.08 || 1; if (o.min == null) lo -= pad; if (o.max == null) hi += pad;
  const X = i => pl + i / Math.max(1, labels.length - 1) * (W - pl - pr), Y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb);
  x.font = "500 12px Inter, sans-serif"; x.textBaseline = "middle";
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, y = Y(v); x.strokeStyle = "rgba(255,255,255,.06)"; x.beginPath(); x.moveTo(pl, y); x.lineTo(W - pr, y); x.stroke(); x.fillStyle = "rgba(238,242,247,.45)"; x.textAlign = "right"; x.fillText(o.fmt(v), pl - 8, y); }
  if (o.zero && lo < 0 && hi > 0) { x.strokeStyle = "rgba(255,255,255,.25)"; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(pl, Y(0)); x.lineTo(W - pr, Y(0)); x.stroke(); x.setLineDash([]); }
  x.textAlign = "center"; x.fillStyle = "rgba(238,242,247,.45)"; const step = Math.ceil(labels.length / Math.max(2, Math.min(8, Math.floor((W - pl - pr) / 62))));
  labels.forEach((l, i) => { const lastI = labels.length - 1; if ((i % step === 0 && lastI - i >= step / 2) || i === lastI) x.fillText(l, X(i), H - 10); });
  for (const s of series) {
    const lim = Math.max(1, Math.ceil(labels.length * prog)), pts = s.data.slice(0, lim).map((v, i) => v == null ? null : [X(i), Y(v)]).filter(Boolean); if (!pts.length) continue;
    if (s.fill) {   // area always hangs from the line down to the chart floor, fading out (never "upside down")
      const fl = H - pb, gr = x.createLinearGradient(0, pt, 0, fl); gr.addColorStop(0, s.fill.replace(/[\d.]+\)$/, "0.32)")); gr.addColorStop(1, s.fill.replace(/[\d.]+\)$/, "0)"));
      x.beginPath(); x.moveTo(pts[0][0], fl); pts.forEach(p => x.lineTo(p[0], p[1])); x.lineTo(pts.at(-1)[0], fl); x.closePath(); x.fillStyle = gr; x.fill(); }
    x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.strokeStyle = s.color; x.lineWidth = s.w || 2.5; x.lineJoin = x.lineCap = "round"; x.setLineDash(s.dash || []); x.stroke(); x.setLineDash([]);
    const e = pts.at(-1); x.beginPath(); x.arc(e[0], e[1], 5, 0, 7); x.fillStyle = s.color; x.fill(); x.lineWidth = 2; x.strokeStyle = "#05080c"; x.stroke();
    const lv = s.data.slice(0, lim).filter(v => v != null).at(-1); x.font = "700 13px Rajdhani, Inter"; x.textAlign = "right"; x.fillStyle = s.color; if (hov < 0) x.fillText(o.fmt(lv), e[0] - 9, e[1] - 12);
  }
  if (hov >= 0 && hov < labels.length) {   // crosshair + tooltip for the hovered hour
    const hx = X(hov); x.strokeStyle = "rgba(232,195,90,.55)"; x.setLineDash([3, 4]); x.beginPath(); x.moveTo(hx, pt); x.lineTo(hx, H - pb); x.stroke(); x.setLineDash([]);
    for (const s2 of series) { const v = s2.data[hov]; if (v == null) continue; x.beginPath(); x.arc(hx, Y(v), 5.5, 0, 7); x.fillStyle = s2.color; x.fill(); x.lineWidth = 2; x.strokeStyle = "#05080c"; x.stroke(); }
    const lines = o.tip ? o.tip(hov) : [labels[hov]]; x.font = "600 12.5px Inter, sans-serif"; const tw = Math.max(...lines.map(l => x.measureText(l.t || l).width)) + 24, th2 = lines.length * 19 + 14;
    let bx = hx + 14; if (bx + tw > W - 6) bx = hx - 14 - tw; const by = pt + 6;
    x.fillStyle = "rgba(8,11,16,.94)"; x.strokeStyle = "rgba(232,195,90,.45)"; x.lineWidth = 1; x.beginPath(); x.roundRect ? x.roundRect(bx, by, tw, th2, 9) : x.rect(bx, by, tw, th2); x.fill(); x.stroke();
    x.textAlign = "left"; lines.forEach((l, k) => { x.fillStyle = l.c || (k ? "rgba(238,242,247,.9)" : "#E8C35A"); x.font = (k ? "500" : "700") + " 12.5px Inter, sans-serif"; x.fillText(l.t || l, bx + 12, by + 17 + k * 19); });
  }
}
async function openProg() {
  $("prog").classList.add("on"); userUntil = performance.now() + 3600000;
  const [rw, rl] = await Promise.all([fetch("/api/winrate-hourly"), fetch("/api/lab").catch(() => null)]); if (!rw.ok) return;
  const R = (await rw.json()).rows, HL = rl && rl.ok ? ((await rl.json()).hourly || []) : [];
  const last = R.at(-1) || {}, low = R.reduce((m, r) => r.totalPnl != null && r.totalPnl < m.totalPnl ? r : m, { totalPnl: Infinity });
  const usd = v => v == null ? "—" : (v < 0 ? "-$" : "+$") + Math.abs(v).toFixed(2), pc1 = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
  const vc = v => v === "NAIK" ? "up" : v === "TURUN" ? "down" : "";
  const h0 = HL[0];
  $("prog-body").innerHTML = `
    <div class="lab-kpis">
      <div><label>PnL total arena</label><b class="${cls(last.totalPnl || 0)}">${usd(last.totalPnl)}</b><small>terendah ${usd(low.totalPnl)} · ${low.hour ? low.hour.slice(5, 16).replace("T", " ") : ""}</small></div>
      <div><label>Win rate agent</label><b>${pc1(last.agentsCumWr)}</b><small>${last.agentsCumTrades || 0} trade ditutup</small></div>
      <div><label>Win rate sinyal QF</label><b>${pc1(last.qfCumWr)}</b><small>${last.qfCumTrades || 0} trade · 1x</small></div>
      <div><label>Jam berjalan</label><b>${R.length}</b><small>sejak ${R[0] ? R[0].hour.slice(5, 16).replace("T", " ") : "—"} WIB</small></div>
      <div><label>Skill agent (${h0 && h0.agents.window || "24 jam"})</label><b class="${vc(h0 && h0.agents.verdict)}">${h0 ? h0.agents.verdict : "—"}</b><small>${!h0 ? "review tiap jam" : h0.agents.small ? "n kecil · " + h0.agents.n + " trade · WR " + pc1(h0.agents.wrNow) : pc1(h0.agents.wrPrev) + " → " + pc1(h0.agents.wrNow) + " · n " + h0.agents.nPrev + "/" + h0.agents.n}</small></div>
      <div><label>Rumus QF (${h0 && h0.qf.window ? (h0.qf.window.startsWith("seluruh") ? "riwayat" : h0.qf.window) : "24 jam"})</label><b class="${vc(h0 && h0.qf.verdict)}">${h0 ? h0.qf.verdict : "—"}</b><small>${!h0 ? "" : h0.qf.small ? "n kecil · " + h0.qf.n + " sinyal · WR " + pc1(h0.qf.wrNow) : pc1(h0.qf.wrPrev) + " → " + pc1(h0.qf.wrNow) + " · n " + h0.qf.nPrev + "/" + h0.qf.n + (h0.qf.n < 30 ? " · n kecil" : "")}</small></div>
    </div>
    <div class="prog-grid">
      <div class="lab-card"><h3>Win rate kumulatif per jam</h3><div class="pleg"><span><i style="background:#38BDF8"></i>Agent arena (25 agent)</span><span><i class="d" style="border-color:#E8C35A"></i>Sinyal QF (seperti di kartu)</span></div><canvas id="pc-wr"></canvas></div>
      <div class="lab-card"><h3>PnL total arena per jam</h3><div class="pleg"><span><i style="background:${(last.totalPnl || 0) < 0 ? "#F43F5E" : "#22C55E"}"></i>Equity − $25.000 (termasuk posisi terbuka)</span><span><i class="d" style="border-color:#9aa4b2"></i>Hanya posisi ditutup</span></div><canvas id="pc-pnl"></canvas></div>
    </div>
    <div class="lab-card"><h3>Pelajaran self-learning terakhir</h3><ul class="ins">${HL.slice(0, 5).map(e => `<li><b>${e.hour.slice(11)}</b> · agent <b class="${vc(e.agents.verdict)}">${e.agents.verdict}</b> · QF <b class="${vc(e.qf.verdict)}">${e.qf.verdict}</b>${(e.insights || []).length ? `<div class="hin">${e.insights.map(x => "▸ " + esc(x)).join("<br>")}</div>` : ""}${e.notes.length ? `<div class="hno">${e.notes.map(esc).join(" · ")}</div>` : ""}</li>`).join("") || "<li>Review pertama berjalan di awal jam berikutnya.</li>"}</ul></div>
    <div class="desc" style="font-size:12px;color:var(--dim)">data asli dari Mac mini · diperbarui otomatis tiap menit</div>`;
  const L = R.map(r => r.hour.slice(8, 13).replace("T", " ") + "h");
  const tipWr = i => { const r = R[i]; return [r.hour.slice(5).replace("T", " ") , { t: "Agent  " + pc1(r.agentsCumWr) + "  (" + r.agentsCumTrades + " trade)", c: "#38BDF8" }, { t: "Sinyal QF  " + pc1(r.qfCumWr) + "  (" + r.qfCumTrades + " trade)", c: "#E8C35A" }, "Trade ditutup jam ini: " + r.agentsClosed + (r.agentsClosed ? " · menang " + r.agentsWins : "")]; };
  const tipPnl = i => { const r = R[i]; return [r.hour.slice(5).replace("T", " "), { t: "PnL total  " + usd(r.totalPnl), c: (r.totalPnl || 0) < 0 ? "#F43F5E" : "#22C55E" }, { t: "Posisi ditutup  " + usd(r.closedTradesPnl), c: "#9aa4b2" }, "Equity  " + (r.equity == null ? "—" : "$" + r.equity.toFixed(2))]; };
  const first = !$("prog").dataset.drawn; $("prog").dataset.drawn = "1";
  requestAnimationFrame(() => {
    lineChart($("pc-wr"), L, [{ data: R.map(r => r.agentsCumWr == null ? null : r.agentsCumWr * 100), color: "#38BDF8", fill: "rgba(56,189,248,.08)" }, { data: R.map(r => r.qfCumWr == null ? null : r.qfCumWr * 100), color: "#E8C35A", dash: [7, 5] }], { min: 0, max: 100, fmt: v => v.toFixed(0) + "%", tip: tipWr });
    const neg = (last.totalPnl || 0) < 0;
    lineChart($("pc-pnl"), L, [{ data: R.map(r => r.totalPnl), color: neg ? "#F43F5E" : "#22C55E", fill: neg ? "rgba(244,63,94,.10)" : "rgba(34,197,94,.10)" }, { data: R.map(r => r.closedTradesPnl), color: "#9aa4b2", dash: [3, 4], w: 2 }], { zero: true, fmt: v => (v < 0 ? "-$" : "$") + Math.abs(v).toFixed(0), tip: tipPnl });
    for (const cv of [$("pc-wr"), $("pc-pnl")]) {
      const redraw = (p, h) => lineChart(cv, ...cv._lc, p, h);
      if (first && !document.hidden) { setTimeout(() => redraw(1, -1), 1550); const t0 = performance.now(), D = 1400; const step = now => { const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3); redraw(e, -1); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }
      cv.onmousemove = ev => { const r = cv.getBoundingClientRect(), n = cv._lc[0].length, i = Math.round((ev.clientX - r.left - 64) / Math.max(1, r.width - 82) * (n - 1)); redraw(1, Math.max(0, Math.min(n - 1, i))); };
      cv.onmouseleave = () => redraw(1, -1);
      const touch = ev => { const t = ev.touches[0]; if (t) cv.onmousemove({ clientX: t.clientX }); }; cv.addEventListener("touchstart", touch, { passive: true }); cv.addEventListener("touchmove", touch, { passive: true });
      cv.style.cursor = "crosshair";
    }
  });
  clearTimeout(progTimer); progTimer = setTimeout(() => { if ($("prog").classList.contains("on")) openProg(); }, 60000);
}
$("btn-prog").onclick = openProg;
$("prog-close").onclick = () => { $("prog").classList.remove("on"); delete $("prog").dataset.drawn; clearTimeout(progTimer); userUntil = performance.now() + 20000; };
$("prog").addEventListener("click", e => { if (e.target.id === "prog") $("prog-close").click(); });
addEventListener("keydown", e => { if (e.target.closest && e.target.closest("input,textarea")) return; if (e.key === "g" || e.key === "G") ($("prog").classList.contains("on") ? $("prog-close") : $("btn-prog")).click(); if (e.key === "Escape") $("prog-close").click(); });
addEventListener("resize", () => { if ($("prog").classList.contains("on")) openProg(); });
$("lab-close").onclick = () => { $("lab").classList.remove("on"); userUntil = performance.now() + 20000; };
$("lab").addEventListener("click", e => { if (e.target.id === "lab") $("lab-close").click(); });
addEventListener("keydown", e => { if (e.key === "l" || e.key === "L") ($("lab").classList.contains("on") ? $("lab-close") : $("btn-lab")).click(); if (e.key === "Escape") $("lab-close").click(); });

let lastHot = null;
function onEvent(e, replay) {
  const st = stations.get(e.agent); if (!st) return;
  const l = evLine(e); if (l) { pushFeed(e, l); pushTicker(e, l); }
  if (replay) return;
  if (e.type === "levelup") { beam(st, 0xe8c35a); burst(st, 0xe8c35a, 50, 2); floatText(st, "LEVEL " + e.level, "#E8C35A"); levelBanner(e); return; }
  if (e.type === "order") { ring(st, 0xe8c35a, 3, 1.1); }
  else if (e.type === "fill") { sfx("fill"); ring(st, 0x38bdf8, 3, 1); lastHot = { id: e.agent, t: Date.now() }; }
  else if (e.type === "tp" || (e.type === "exit" && e.pnl >= 0)) {
    burst(st, 0x22c55e); beam(st, 0x22c55e); floatText(st, fmtUsd(e.pnl, true), "#4ade80"); st.cheer = 1;
    lastHot = { id: e.agent, t: Date.now() };
    if (e.pnl >= 3) { bigWin(e, e.reason || "TP", false); sfx("big"); } else sfx("tp");
  } else if (e.type === "sl" || (e.type === "exit" && e.pnl < 0)) {
    ring(st, 0xf43f5e, 5, 1.3); floatText(st, fmtUsd(e.pnl, true), "#F43F5E"); st.sad = 1; sfx("sl");
  } else if (e.type === "liq") {
    burst(st, 0xf43f5e, 90); ring(st, 0xf43f5e, 8, 1.6); floatText(st, "LIQUIDATED " + fmtUsd(e.pnl, true), "#F43F5E"); st.sad = 1.6;
    bigWin(e, "LIQUIDATED", true); sfx("liq");
  }
}

function updateTop() {
  const A = live.agents;
  const eq = A.reduce((s, a) => s + a.eq, 0), pnl = eq - startEq;
  const closed = A.reduce((s, a) => s + a.trades, 0);
  const wins = A.reduce((s, a) => s + (a.winRate != null ? a.winRate * a.trades : 0), 0);
  tweenNum("k-eq", eq, v => fmtUsd(v));
  tweenNum("k-pnl", pnl, v => fmtUsd(v, true), cls(pnl));
  $("k-pnlp").textContent = fmtPct(pnl / startEq); $("k-pnlp").className = cls(pnl);
  $("k-start").innerHTML = `<span class="eqp ${cls(pnl)}">${pnl >= 0 ? "▲" : "▼"} ${fmtPct(pnl / startEq)}</span> · start ${fmtUsd(startEq).replace(".00", "")}`;
  $("k-eq").classList.toggle("up", pnl > 0.005); $("k-eq").classList.toggle("down", pnl < -0.005);
  $("k-wr").textContent = closed ? Math.round(wins / closed * 100) + "%" : "—";
  { const w = closed ? wins / closed : null; $("k-wr").classList.toggle("wr-good", w != null && w >= 0.5); $("k-wr").classList.toggle("wr-bad", w != null && w < 0.5); $("k-wr").title = w == null ? "" : w >= 0.5 ? "Win rate bagus (≥ 50%)" : "Win rate masih di bawah 50%"; }
  $("k-trades").textContent = closed + " closed";
  tweenNum("k-open", A.reduce((s, a) => s + a.open, 0), v => String(Math.round(v)));
  $("k-pend").textContent = A.reduce((s, a) => s + a.pending, 0) + " pending";
  $("since").textContent = "running " + dur(Date.now() - live.startedAt);
  $("feed-dot").className = "dot " + (live.feed.ok ? "live" : "bad");
  if (live.regime) { const rg = $("regime"); rg.textContent = `BTC ${live.regime.name.toUpperCase()} ${(live.regime.chg24h * 100).toFixed(1)}%`; rg.className = "hb reg " + live.regime.name; }
}

function updateStations() {
  for (const a of live.agents) {
    const st = stations.get(a.id); if (!st) continue;
    const prev = st.live; st.live = a;
    st.pp.className = "pp " + cls(a.pnl); st.pp.textContent = fmtPct(a.pnlPct);
    const act = a.activity;
    if (act && act.kind && act.kind !== "full") {
      st.bub.className = "bub on " + (act.kind === "opened" ? "ok" : act.kind === "chat" ? "chat" : act.kind === "read" ? "read" : "");
      st.bub.textContent = act.kind === "scanning" ? "Scanning market…" : act.kind === "opened" ? "✓ " + act.text : act.kind === "chat" ? "💬 " + act.text : act.text;
      st.el.classList.toggle("reading", act.kind === "read" && /^📚/.test(act.text || ""));
    } else st.bub.className = "bub";
    st.lvEl.textContent = "Lv" + (a.level || 1);
    if (a.presence) { if (!prev) placeInstant(st, a.presence.where, a.presence.seat); else goTo(st, a.presence.where, a.presence.seat); }
    const target = a.pnl > 0.005 ? C_EM.clone().multiplyScalar(2.4) : a.pnl < -0.005 ? C_RED.clone().multiplyScalar(2.4) : C_NEUT.clone().multiplyScalar(0.6);
    st.ledMat.color.lerp(target, 0.3);
    syncCoins(st);
    if (!prev || Math.abs(prev.eq - a.eq) > 0.004 || prev.open !== a.open || prev.pending !== a.pending || (a.positions && a.positions.length)) drawMain(st);
  }
}
setInterval(() => { if (!live) return; for (const a of live.agents) { const st = stations.get(a.id); st.spark.push(a.eq); if (st.spark.length > 150) st.spark.shift(); } totalHist.push(live.agents.reduce((s, a) => s + a.eq, 0)); if (totalHist.length > 400) totalHist.shift(); }, 30000);
// animate side monitors (a few per second)
let sideIdx = 0;
// rotate agents with several positions through their monitors
setInterval(() => { for (const st of stations.values()) if (st.live && st.live.positions && st.live.positions.length > 1) { st.posIdx = (st.posIdx || 0) + 1; drawMain(st); } }, 4000);
setInterval(() => { const arr = [...stations.values()]; for (let k = 0; k < 3; k++) { const st = arr[sideIdx++ % arr.length]; drawScan(st); drawMind(st); } }, 700);

/* ===================== spotlight + camera tour ===================== */
let focusId = null, userUntil = 0, tourT = 0, tourMode = "wide", spotTimer = null, lastSpotId = null;
function select(id, byUser) {
  selected = id; focusId = id;
  if (byUser) { userUntil = performance.now() + 60000; tourMode = "focus"; }
  for (const st of stations.values()) st.el.classList.toggle("sel", st.meta.id === id);
  $("spot-mode").textContent = byUser ? "SELECTED" : "AUTO TOUR";
  loadSpot(true);
  clearInterval(spotTimer); spotTimer = setInterval(() => loadSpot(false), 4000);
  if (live) updateBoard();
}
function nextTourTarget() {
  if (lastHot && Date.now() - lastHot.t < 30000 && lastHot.id !== focusId) return lastHot.id;
  const sorted = live ? [...live.agents].sort((a, b) => b.pnlPct - a.pnlPct) : META;
  const ids = sorted.map(a => a.id);
  const i = ids.indexOf(focusId);
  return ids[(i + 1) % ids.length];
}
const hdur = ms => { const m = Math.round(ms / 60000); return m < 60 ? m + "m" : m < 1440 ? Math.floor(m / 60) + "j " + (m % 60) + "m" : Math.floor(m / 1440) + " hari " + Math.floor(m % 1440 / 60) + "j"; };
async function loadSpot(swap) {
  const id = selected; if (!id) return;
  let r; try { r = await fetch("/api/agent?id=" + id); } catch (_) { return; } if (!r.ok) return;
  const d = await r.json(); if (id !== selected) return;
  const m = metaById(id), pnl = d.equity - START, s = d.stats, closedN = s.wins + s.losses;
  const rank = live ? [...live.agents].sort((a, b) => b.pnlPct - a.pnlPct).findIndex(a => a.id === id) + 1 : "—";
  const th = d.lastThought;
  spotTrades = d.trades;
  const pos = d.trades.slice(0, 6).map(t => `
    <div class="pos${openChart.id === t.id ? " open" : ""}" data-tid="${t.id}"><img src="${logo(t.base)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <div><div class="t">${t.base}<span class="tag" style="color:${t.side === "short" ? "#F43F5E" : "#22C55E"}">${t.side === "short" ? "SHORT" : "LONG"}</span><span class="lev">${t.lev}x</span>${t.status === "pending" ? '<span class="tag">PENDING</span>' : t.tpHit ? `<span class="tag">TP${t.tpHit}</span>` : ""}</div>
      <div class="m">${t.status === "open" ? `entry ${fmtPx(t.avg)} → ${fmtPx(t.mark)}` : `limit ${fmtPx(t.legs.filter(l => !l.filled)[0]?.price)} · now ${fmtPx(t.mark)}`}</div>
      <div class="m mg">${t.status === "open" ? `Initial margin <b>${fmtUsd(t.initMargin)}</b> · size ${fmtUsd(t.notional)}` : `Margin reserved <b>${fmtUsd(t.reserved)}</b>`}${t.status === "open" && t.reserved > 0.01 ? ` · +${fmtUsd(t.reserved)} pending` : ""}</div></div>
      <div class="r ${cls(t.upnl)}">${t.status === "open" ? fmtUsd(t.upnl, true) : "—"}<small>${t.status === "open" ? fmtPct(t.roe, 1) : ""}</small><span class="chev">${openChart.id === t.id ? "▴" : "▾"} chart</span></div>
      ${openChart.id === t.id ? `<div class="pchart"><div class="tfs">${TFS.map(([k, n]) => `<button data-tf="${k}" class="${openChart.tf === k ? "on" : ""}">${n}</button>`).join("")}</div><canvas width="680" height="300"></canvas></div>` : ""}
    </div>`).join("") || `<div class="empty">No open positions.</div>`;
  const body = $("spot-body");
  body.innerHTML = `
    <div class="sp-head">${pf(id)}<div><h2>${m.name}</h2><p>${m.skill} · <span style="color:var(--gold)">Level ${d.brain.level}</span></p></div><div class="sp-rank">#${rank}</div></div>
    <div class="xp"><i style="width:${Math.min(100, (d.brain.xp - d.brain.cur) / Math.max(1, d.brain.next - d.brain.cur) * 100).toFixed(1)}%"></i><span>${d.brain.xp} / ${d.brain.next} XP</span></div>
    <div class="sp-big"><b>${fmtUsd(d.equity)}</b><span class="${cls(pnl)}">${fmtPct(pnl / START)}</span></div>
    <canvas class="spark" id="sp-spark" width="680" height="128"></canvas>
    <div class="sp-reg">${["UP", "DOWN", "RANGE", "CRASH"].map(k => { const x = (d.byRegime || {})[k]; return `<span><em>BTC ${k}</em>${x ? Math.round(x.w / x.n * 100) + "% · " + x.n + " trd" : "—"}</span>`; }).join("")}</div>
    <div class="sp-reg" style="margin-top:4px"><span><em>WR 95%</em>${d.ci ? Math.round(d.ci[0] * 100) + "–" + Math.round(d.ci[1] * 100) + "%" : "—"}</span><span><em>Max DD</em>${((d.mdd || 0) * 100).toFixed(1)}%</span><span data-ftip="Skip = agent memilih TIDAK masuk karena pasar dinilai berisiko, jadi modal tetap aman — kemenangan defensif. Skip tidak dihitung ke win rate maupun P&amp;L. Angka di sini = berapa % sinyal yang di-skip ternyata akan kena TP1 (tinggi = agent mungkin terlalu hati-hati)."><em>Skip → menang</em>${d.skips && d.skips.filled ? Math.round(d.skips.wr * 100) + "% (" + d.skips.filled + ")" : "—"}</span></div>
    <div class="sp-grid">
      <div><label>Win rate</label><b>${closedN ? Math.round(s.wins / closedN * 100) + "%" : "—"}</b></div>
      <div><label>Trades</label><b>${closedN}</b></div>
      <div><label>Leverage</label><b>${m.lev}x</b></div>
    </div>
    ${th ? `<div class="think"><div class="v">${th.verdict}</div><div class="coins">${th.coins.map(c => `<span class="${c.take ? "on" : ""}">${c.base} ${c.score}</span>`).join("")}</div>
      ${th.focus ? `<ul>${th.focus.notes.slice(0, 4).map(n => `<li class="${n.ok ? "ok" : "no"}">${n.text}</li>`).join("")}</ul>` : ""}</div>` : `<div class="empty">Waiting for first scan…</div>`}
    <div class="sec">Positions</div>${pos}
    <div class="sec">Position history <small style="opacity:.6">· ${(d.closed || []).length} terakhir</small></div>
    <div class="phist">${(d.closed || []).slice(0, 15).map(c => `<div class="ph"><img src="${logo(c.base)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <div><div class="t">${c.base}<span class="tag" style="color:${c.side === "short" ? "#F43F5E" : "#22C55E"}">${c.side === "short" ? "SHORT" : "LONG"}</span><span class="lev">${c.lev}x</span><span class="tag ${/^TP/.test(c.reason) ? "ok" : c.reason === "BREAKEVEN" ? "" : "bad"}">${c.reason}</span></div>
      <div class="m">entry ${fmtPx(c.avg)} · ${new Date(c.openedAt).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} → ${new Date(c.closedAt).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} · ${hdur(c.closedAt - c.openedAt)}</div></div>
      <div class="r ${cls(c.net)}">${fmtUsd(c.net, true)}<small>${fmtPct(c.roe, 1)}</small></div></div>`).join("") || `<div class="empty">Belum ada posisi yang ditutup.</div>`}</div>
    <div class="sec" data-ftip="${esc(SKILL_LEARN_TIP)}">Skills · self-learning</div>
    <div class="skills">${Object.entries(d.brain.skills).map(([k, v]) => `<div data-ftip="${esc(BRAIN_SKILL_TIP[k] || k)}"><label>${k}</label><b>${v.toFixed(1)}</b><i style="width:${Math.min(100, v * 6)}%"></i></div>`).join("")}</div>
    ${d.brain.learned.length ? `<div class="learned">${d.brain.learned.map(x => `<span data-ftip="${esc(learnedTip(x))}">+ ${x}</span>`).join("")}</div>` : ""}
    <div class="think mem">${d.brain.memory.length ? `<ul>${d.brain.memory.slice(0, 4).map(mm => `<li>${mm.text}</li>`).join("")}</ul>` : `<div class="empty">Still learning — nothing yet.</div>`}
      <div class="mstat">taught ${d.brain.taught} · learned from others ${d.brain.wasTaught} · headlines ${d.brain.headlines}${d.brain.minAdj ? ` · selectivity ${d.brain.minAdj > 0 ? "+" : ""}${d.brain.minAdj}` : ""}</div></div>`;
  if (swap && lastSpotId !== id) { body.classList.remove("swap"); void body.offsetWidth; body.classList.add("swap"); }
  lastSpotId = id;
  { const cv = $("sp-spark"), ts = [...d.hist.map(h => h[0]), Date.now()], vs = [...d.hist.map(h => h[1]), d.equity];
    cv._sp = { ts, vs, pnl }; drawSpark(cv, vs, pnl, window.__spHov ?? -1, ts);
    if (!cv._bound) { cv._bound = true;
      const pick = cx => { const r = cv.getBoundingClientRect(), n = cv._sp.vs.length; return Math.max(0, Math.min(n - 1, Math.round((cx - r.left) / r.width * (n - 1)))); };
      cv.addEventListener("mousemove", e => { window.__spHov = pick(e.clientX); drawSpark(cv, cv._sp.vs, cv._sp.pnl, window.__spHov, cv._sp.ts); userUntil = performance.now() + 30000; });
      cv.addEventListener("touchmove", e => { const t = e.touches[0]; if (t) { window.__spHov = pick(t.clientX); drawSpark(cv, cv._sp.vs, cv._sp.pnl, window.__spHov, cv._sp.ts); } }, { passive: true });
      cv.addEventListener("mouseleave", () => { window.__spHov = -1; drawSpark(cv, cv._sp.vs, cv._sp.pnl, -1, cv._sp.ts); });
      cv.style.cursor = "crosshair"; } }
  if (openChart.id) drawPosChart();
}
/* ----- position chart (Bybit candles + entry / SL / TP / liquidation lines) ----- */
const TFS = [["5", "5m"], ["15", "15m"], ["60", "1H"], ["240", "4H"], ["D", "1D"]];
let openChart = { id: null, tf: "15" }, spotTrades = [];
const klineCache = {};
$("spot-body").addEventListener("click", e => {
  const tfb = e.target.closest("button[data-tf]");
  if (tfb) { openChart.tf = tfb.dataset.tf; e.stopPropagation(); loadSpot(false); return; }
  const row = e.target.closest(".pos[data-tid]"); if (!row || e.target.closest(".pchart")) return;
  openChart.id = openChart.id === row.dataset.tid ? null : row.dataset.tid;
  userUntil = performance.now() + 60000;   // pause auto tour while reading
  loadSpot(false);
});
async function drawPosChart() {
  const t = spotTrades.find(x => x.id === openChart.id); if (!t) { openChart.id = null; return; }
  const key = t.sym + ":" + openChart.tf;
  let k = klineCache[key];
  if (!k || Date.now() - k.at > 20000) {
    try { const r = await fetch(`/api/kline?sym=${t.sym}&tf=${openChart.tf}`); if (r.ok) klineCache[key] = k = { at: Date.now(), rows: await r.json() }; } catch (_) {}
  }
  const cv = document.querySelector(".pchart canvas"); if (!cv || !k) return;
  const rows = k.rows.slice(-70), ctx = cv.getContext("2d"), W = cv.width, H = cv.height, padR = 92;
  const entry = t.status === "open" ? t.avg : t.plannedAvg;
  const lines = [
    ...t.tps.map((x, i) => ({ v: x.price, c: x.done ? "rgba(34,197,94,.45)" : "#22C55E", n: "TP" + (i + 1) })),
    { v: entry, c: "#E8C35A", n: t.status === "open" ? "ENTRY" : "LIMIT" },
    { v: t.sl, c: "#F43F5E", n: "SL" },
    ...(t.liq && t.status === "open" ? [{ v: t.liq, c: "#a855f7", n: "LIQ" }] : []),
    ...t.legs.filter(l => !l.filled).map(l => ({ v: l.price, c: "rgba(232,195,90,.55)", n: "E", dash: true })),
  ];
  const hi = Math.max(...rows.map(r => r[2]), ...lines.map(l => l.v)), lo = Math.min(...rows.map(r => r[3]), ...lines.map(l => l.v));
  const pad = (hi - lo) * 0.06, Y = v => 10 + (hi + pad - v) / (hi - lo + 2 * pad) * (H - 20);
  const cw = (W - padR - 10) / rows.length;
  ctx.clearRect(0, 0, W, H); ctx.fillStyle = "#05080c"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,255,255,.05)"; for (let y = 30; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W - padR, y); ctx.stroke(); }
  rows.forEach((r, i) => { const up = r[4] >= r[1], x = 6 + i * cw + cw / 2; ctx.strokeStyle = ctx.fillStyle = up ? "#22C55E" : "#F43F5E";
    ctx.beginPath(); ctx.moveTo(x, Y(r[2])); ctx.lineTo(x, Y(r[3])); ctx.stroke(); ctx.fillRect(x - cw * .33, Y(Math.max(r[1], r[4])), cw * .66, Math.max(1.5, Math.abs(Y(r[1]) - Y(r[4])))); });
  // the agent's entry time
  if (t.openedAt || t.createdAt) { const ts = t.openedAt || t.createdAt, i = rows.findIndex(r => r[0] > ts) - 1; if (i >= 0) { const x = 6 + i * cw + cw / 2; ctx.strokeStyle = "rgba(232,195,90,.5)"; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); ctx.setLineDash([]); } }
  ctx.font = "700 16px Rajdhani, Inter";
  const used = [];
  for (const l of lines) {
    const y = Y(l.v); ctx.strokeStyle = l.c; ctx.lineWidth = 1.5; ctx.setLineDash(l.dash ? [4, 5] : []);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W - padR, y); ctx.stroke(); ctx.setLineDash([]);
    if (l.dash) continue;
    let ly = y; while (used.some(u => Math.abs(u - ly) < 17)) ly += 17;     // labels never overlap
    used.push(ly);
    ctx.fillStyle = l.c; ctx.fillRect(W - padR + 4, ly - 9, padR - 6, 18);
    ctx.fillStyle = "#05080c"; ctx.fillText(`${l.n} ${fmtPx(l.v)}`, W - padR + 8, ly + 5);
  }
  const last = rows[rows.length - 1][4]; ctx.fillStyle = "#EEF2F7"; ctx.font = "600 15px JetBrains Mono, monospace"; ctx.fillText(`${t.base}/USDT · ${TFS.find(x => x[0] === openChart.tf)[1]} · ${fmtPx(last)}`, 10, 20);
}

function drawSpark(cv, pts, pnl, hov = -1, ts = null) {
  // drawn at the size it is SHOWN (× devicePixelRatio) so text never stretches; sizes follow the panel scale (--s)
  const k = parseFloat(getComputedStyle(cv).getPropertyValue("--s")) || 1, dpr = Math.min(2, devicePixelRatio || 1);
  const W = Math.max(50, cv.clientWidth), H = Math.max(30, cv.clientHeight);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (pts.length < 2) pts = [START, pts[0] || START];
  let mn = Math.min(...pts, START), mx = Math.max(...pts, START); if (mx - mn < 0.01) { mn -= 1; mx += 1; }   // flat balance: line sits in the middle
  const r = mx - mn, pad = 5 * k;
  const X = i => (i / (pts.length - 1)) * W, Y = v => H - pad - ((v - mn) / r) * (H - pad * 2);
  const col = pnl >= 0 ? "#22C55E" : "#F43F5E";
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,255,255,.14)"; ctx.lineWidth = 1; ctx.setLineDash([4 * k, 5 * k]); ctx.beginPath(); ctx.moveTo(0, Y(START)); ctx.lineTo(W, Y(START)); ctx.stroke(); ctx.setLineDash([]);
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, col + "55"); g.addColorStop(1, col + "00");
  ctx.beginPath(); pts.forEach((v, i) => i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(0, Y(v))); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  ctx.beginPath(); pts.forEach((v, i) => i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(0, Y(v))); ctx.strokeStyle = col; ctx.lineWidth = 2 * k; ctx.lineJoin = ctx.lineCap = "round"; ctx.stroke();
  if (hov >= 0 && hov < pts.length && ts) {   // hover: exact balance + time of that point
    const hx = X(hov), hy = Y(pts[hov]), v = pts[hov], dv = v - START;
    ctx.strokeStyle = "rgba(232,195,90,.7)"; ctx.lineWidth = 1.2 * k; ctx.setLineDash([3 * k, 3 * k]); ctx.beginPath(); ctx.moveTo(hx, 0); ctx.lineTo(hx, H); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(hx, hy, 4.5 * k, 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 1.5 * k; ctx.strokeStyle = "#05080c"; ctx.stroke();
    const t1 = "$" + v.toFixed(2) + "  (" + (dv >= 0 ? "+" : "-") + "$" + Math.abs(dv).toFixed(2) + ")", t2 = new Date(ts[hov]).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " WIB";
    const f1 = `700 ${13 * k}px Inter, sans-serif`, f2 = `500 ${11 * k}px Inter, sans-serif`;
    ctx.font = f1; const w1 = ctx.measureText(t1).width; ctx.font = f2; const w = Math.max(w1, ctx.measureText(t2).width) + 18 * k, bh = 38 * k;
    let bx = hx + 10 * k; if (bx + w > W - 2) bx = hx - 10 * k - w; bx = Math.max(2, bx); const by = Math.max(2, Math.min(H - bh - 2, 3 * k));
    ctx.fillStyle = "rgba(8,11,16,.95)"; ctx.strokeStyle = "rgba(232,195,90,.55)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, w, bh, 7 * k) : ctx.rect(bx, by, w, bh); ctx.fill(); ctx.stroke();
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = dv >= 0 ? "#22C55E" : "#F43F5E"; ctx.font = f1; ctx.fillText(t1, bx + 9 * k, by + 16 * k);
    ctx.fillStyle = "rgba(238,242,247,.75)"; ctx.font = f2; ctx.fillText(t2, bx + 9 * k, by + 31 * k);
  }
}
addEventListener("resize", () => { applyPanelZoom(); const sp = document.getElementById("sp-spark"); if (sp && sp._sp) drawSpark(sp, sp._sp.vs, sp._sp.pnl, -1, sp._sp.ts); });

/* camera */
const desiredPos = new THREE.Vector3(), desiredTarget = new THREE.Vector3();
let userDragging = false;
renderer.domElement.addEventListener("pointerdown", () => { userDragging = true; });
addEventListener("pointerup", () => { userDragging = false; });
controls.addEventListener("start", () => { userDragging = true; });
controls.addEventListener("change", () => { if (userDragging) { tourMode = "free"; userUntil = performance.now() + 45000; } });
renderer.domElement.addEventListener("wheel", () => { tourMode = "free"; userUntil = performance.now() + 45000; }, { passive: true });

let PRESENT = false, presIdx = 0, presTimer = null;
function presSlides() {
  if (!live) return [];
  const A = live.agents, eq = A.reduce((s, a) => s + a.eq, 0), pnl = eq - startEq, closed = A.reduce((s, a) => s + a.trades, 0);
  const wins = A.reduce((s, a) => s + (a.winRate != null ? a.winRate * a.trades : 0), 0), open = A.reduce((s, a) => s + a.open, 0);
  const top = [...A].sort((a, b) => b.pnlPct - a.pnlPct)[0], tm = top && metaById(top.id), news = (NEWSWALL.items || [])[0];
  return [
    { k: "QUANTUM FORGE™ AGENT ARENA", t: "25 AI trading agents · live Bybit market", s: "● LIVE — every order, fee & liquidation simulated on real prices", live: true },
    { k: "COMBINED EQUITY", t: fmtUsd(eq), s: `<span class="${cls(pnl)}">${fmtUsd(pnl, true)} · ${fmtPct(pnl / startEq)}</span> since start` },
    { k: "TRACK RECORD", t: `${closed} trades closed · ${closed ? Math.round(wins / closed * 100) : 0}% win`, s: `${open} positions open right now` },
    tm ? { k: "LEADING AGENT", t: tm.name, s: `${tm.skill} · ${tm.lev}x · <span class="${cls(top.pnl)}">${fmtPct(top.pnlPct)}</span>` } : null,
    live.regime ? { k: "MARKET REGIME", t: `BTC ${live.regime.name.toUpperCase()}`, s: `24h ${(live.regime.chg24h * 100).toFixed(1)}% · agents adapt their rules per regime` } : null,
    { k: "SELF-LEARNING", t: "Rules earn their weight", s: "≥30 trades per rule · shadow-tested before use · weekly selection by return / drawdown" },
    news ? { k: "LIVE NEWS", t: news.title.length > 70 ? news.title.slice(0, 68) + "…" : news.title, s: news.src } : null,
  ].filter(Boolean);
}
function presShow() {
  const sl = presSlides(); if (!sl.length) return; const x = sl[presIdx++ % sl.length], el = $("present");
  el.classList.remove("in"); void el.offsetWidth;
  el.innerHTML = `<div class="pk">${x.k}</div><div class="pt">${x.t}</div><div class="ps"${x.live ? ' style="color:#22C55E"' : ""}>${x.s}</div><div class="pbar"><i></i></div>`;
  el.classList.add("in");
}
function togglePresent() {
  PRESENT = !PRESENT; document.body.classList.toggle("present", PRESENT); $("btn-present").classList.toggle("on", PRESENT);
  clearInterval(presTimer);
  if (PRESENT) { userUntil = 0; tourMode = "wide"; tourT = 0; presIdx = 0; presShow(); presTimer = setInterval(presShow, 7000); }
}
$("btn-present").onclick = togglePresent;
addEventListener("keydown", e => { if ((e.key === "p" || e.key === "P") && !e.target.closest("input,textarea")) togglePresent(); });
function updateCamera(dt, t) {
  const now = performance.now();
  if (tourMode === "free") { if (now < userUntil) return; tourMode = "wide"; tourT = 0; }
  if (now >= userUntil) {
    tourT += dt;
    if (tourMode === "wide" && tourT > 14) { tourMode = "focus"; tourT = 0; select(nextTourTarget(), false); }
    else if (tourMode === "focus" && tourT > 9) { tourMode = "wide"; tourT = 0; }
  }
  if (tourMode === "focus" && focusId && stations.get(focusId)) {
    const p = stations.get(focusId).pos;   // the avatar itself (it may be in the lounge / library), not its desk
    desiredTarget.set(p.x, 1.2, p.z);
    const yaw = Math.sin(t * 0.25) * 0.25;
    desiredPos.set(p.x + 4.2 * Math.cos(yaw) + 1.2, 3.6, p.z + 5.3 + Math.sin(yaw));
  } else {
    const yaw = PRESENT ? t * 0.07 : Math.sin(t * 0.05) * 0.1;          // presentation: slow cinematic orbit
    const off = WIDE_OFFSET.clone().multiplyScalar(wideScale()).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    desiredTarget.copy(WIDE_TARGET); desiredPos.copy(WIDE_TARGET).add(off);
  }
  if (userDragging) return;
  const k = 1 - Math.pow(0.0015, dt * 0.35);
  camera.position.lerp(desiredPos, k); controls.target.lerp(desiredTarget, k);
}

/* picking */
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener("pointerup", e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  // the avatar wins over desks/screens: clicking a person focuses that person, wherever they are
  const hits = ray.intersectObjects(pickables, false), hit = hits.find(h => h.object.userData.person) || hits[0];
  if (hit) select(hit.object.userData.station, true);
});
let hoverT = 0;
renderer.domElement.addEventListener("pointermove", e => {
  if (performance.now() - hoverT < 80) return; hoverT = performance.now();
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  renderer.domElement.style.cursor = ray.intersectObjects(pickables, false).length ? "pointer" : "grab";
});

/* mobile tabs */
document.querySelectorAll(".mobile-tabs button").forEach(b => b.onclick = () => {
  const el = $(b.dataset.show), on = !el.classList.contains("show");
  for (const id of ["board", "spot", "feed"]) $(id).classList.remove("show");
  document.querySelectorAll(".mobile-tabs button").forEach(x => x.classList.remove("on"));
  if (on) { el.classList.add("show"); b.classList.add("on"); }
});

/* ===================== animate ===================== */
const clock = new THREE.Clock();
let megaT = 0, lastLs = "";
const FPS_Q = +new URLSearchParams(location.search).get("fps") || 0;   // default: as fast as the screen refreshes (60/120/144 Hz)
const FPS_CAP = FPS_Q > 0 ? 1000 / FPS_Q - 2 : 0;
/* level of detail: parts under ~10 cm never cast shadows, under ~20 cm only up close; under ~5 cm hide in the wide/present view;
   glow (MeshBasic) parts stay so the bloom sparkle is unchanged */
const _lv = new THREE.Vector3();
function lodMesh(o, far) {
  if (!o.isMesh) return; let er = o.userData.er;
  if (er === undefined) { const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); o.getWorldScale(_lv); er = o.userData.er = g.boundingSphere.radius * Math.max(_lv.x, _lv.y, _lv.z);
    o.userData.cs = o.castShadow && er >= 0.1; if (er < 0.05 && !(o.material && o.material.isMeshBasicMaterial)) o.userData.tiny = true; }
  o.castShadow = o.userData.cs && (!far || er >= 0.2);   // wide view: only furniture-sized shadows
  if (o.userData.tiny) o.visible = !far;
}
let fpsEl = null;
function toggleFpsMeter() {
  if (fpsEl) { fpsEl.remove(); fpsEl = null; try { localStorage.removeItem("qf-fps"); } catch (_) {} return; }
  fpsEl = document.createElement("div"); fpsEl.id = "fps-meter"; fpsEl.textContent = "… FPS";
  fpsEl.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(62px*var(--s));z-index:1001;padding:4px 10px;border-radius:999px;background:rgba(0,0,0,.72);border:1px solid rgba(52,211,153,.5);color:#34d399;font:600 12px 'JetBrains Mono',monospace;pointer-events:none";
  document.body.appendChild(fpsEl); try { localStorage.setItem("qf-fps", "1"); } catch (_) {}
}
addEventListener("keydown", e => { if ((e.key === "i" || e.key === "I") && !e.target.closest("input,textarea")) toggleFpsMeter(); });
try { if (localStorage.getItem("qf-fps") || /[?&]fpsmeter/.test(location.search)) setTimeout(toggleFpsMeter, 500); } catch (_) {}
/* lite mode: while presenting, the sun casts no shadows (no shadow pass, cheaper pixels). ?lite=0 keeps shadows */
const LITE_OK = new URLSearchParams(location.search).get("lite") !== "0";
let liteOn = false;
let lodFar = null, lodT = 0, fpsN = 0, fpsT0 = 0, fpsGood = 0, shadowT = 0, tU = 0, tR = 0, tL = 0;
let lastFrameMs = 0, labelTick = 0;
function frame() {
  requestAnimationFrame(frame);
  const nowMs = performance.now();
  if (nowMs - lastFrameMs < FPS_CAP) return;
  lastFrameMs = nowMs;
  fpsN++; if (!fpsT0) fpsT0 = nowMs;
  if (nowMs - fpsT0 > 2000) { const fps = fpsN * 1000 / (nowMs - fpsT0), fpsN0 = fpsN; fpsN = 0; fpsT0 = nowMs;
    if (!document.hidden) {
      if (fps < 40 && qScale > 0.7) { qScale = Math.max(0.7, qScale - 0.15); fpsGood = 0; resize(); }
      else if (fps > 48 && qScale < 1 && ++fpsGood >= 3) { qScale = Math.min(1, qScale + 0.1); fpsGood = 0; resize(); }
    }
    if (fpsEl) fpsEl.textContent = `${Math.round(fps)} FPS · ${renderer.info.render.calls} draw · ${(tR / fpsN0).toFixed(1)} ms · res ${Math.round(prNow() * 100)}%${liteOn ? " · LITE" : ""}`;
    window.__qf = { fps: Math.round(fps), q: qScale, msUpdate: +(tU / fpsN0).toFixed(1), msRender: +(tR / fpsN0).toFixed(1), msLabels: +(tL / fpsN0).toFixed(1), calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; tU = tR = tL = 0; }
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  updateCamera(dt, t);
  for (let i = fx.length - 1; i >= 0; i--) if (!fx[i](dt)) fx.splice(i, 1);
  for (const u of FUT) u(t);
  for (const st of stations.values()) {
    const ph = st.phase, act = st.live && st.live.activity, P = st.P;
    const scanning = act && act.kind === "scanning";
    const typing = scanning ? 18 : 7;
    // movement along route
    if (st.route) {
      const tgt = st.route.pts[st.route.i], d = tgt.clone().sub(st.pos); d.y = 0;
      const step = dt * 1.9, len = d.length();
      if (len <= step) { st.pos.copy(tgt); st.route.i++; if (st.route.i >= st.route.pts.length) { st.rot = st.route.target.rot; st.mode = st.route.target.mode; st.route = null; } }
      else { st.pos.add(d.multiplyScalar(step / len)); const want = Math.atan2(-(tgt.x - st.pos.x), -(tgt.z - st.pos.z)); let dr = want - st.rot; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); st.rot += dr * Math.min(1, dt * 10); }
    }
    const mode = st.mode, walking = mode === "walk";
    P.p.position.set(st.pos.x - st.g.position.x, mode === "desk" ? 0.12 : 0, st.pos.z - st.g.position.z);
    P.p.rotation.y = st.rot;
    { // status chip next to the name whenever the agent is away from its desk
      const rd = act && act.kind === "read", txt = mode === "desk" ? "" : walking ? "🚶 Berjalan"
        : mode === "lounge" ? (act && act.kind === "chat" ? "💬 Ngobrol" : "☕ Istirahat")
        : rd && /^📚/.test(act.text || "") ? "📚 Baca buku" : "📰 Baca berita";
      if (txt !== st.sttTxt) { st.sttTxt = txt; st.stt.textContent = txt; st.stt.hidden = !txt; }
    }
    st.lbl.position.set(P.p.position.x, mode === "desk" ? 2.75 : walking ? 2.45 : 2.25, P.p.position.z + 0.1);
    if (st.cheer > 0) st.cheer = Math.max(0, st.cheer - dt * 0.55);
    if (st.sad > 0) st.sad = Math.max(0, st.sad - dt * 0.6);
    const sadPitch = st.sad > 0 ? -0.55 * Math.min(1, st.sad) : 0;
    if (walking) { st.walkPh += dt * 7.5; P.pose("walk", t, { phase: st.walkPh }); }
    else if (mode === "lounge") {
      const chatting = act && act.kind === "chat";
      P.pose("sitRelax", t, { talking: chatting, seatY: 0.5, headYaw: chatting ? Math.sin(t * 1.7 + ph) * 0.35 : Math.sin(t * 0.4 + ph) * 0.3, headPitch: sadPitch });
    } else if (mode === "library") {
      P.pose("sitRead", t, { seatY: 0.44, headYaw: Math.sin(t * 0.3 + ph) * 0.12 });
    } else if (st.cheer > 0.25) {
      P.pose("cheer", t, { seatY: 0.55 });
    } else {
      P.pose("sitType", t, { typing: scanning ? 16 : 7, seatY: 0.55, headYaw: scanning ? Math.sin(t * 2.4 + ph) * 0.5 : Math.sin(t * 0.5 + ph) * 0.12, headPitch: sadPitch || -0.05 });
    }
    for (const f of st.fans) f.rotation.x += dt * 12;
    st.screenGlow.material.opacity = 0.1 + Math.sin(t * 2 + ph) * 0.025 + (scanning ? 0.08 : 0);
    if (scanning && t > st.nextRing) { ring(st, 0xe8c35a, 4, 1.3); st.nextRing = t + 1; }
    st.sel.position.x = P.p.position.x; st.sel.position.z = P.p.position.z; st.sel.scale.setScalar(mode === "desk" ? 1 : 0.4);
    st.sel.material.opacity += ((selected === st.meta.id ? 1 : 0) - st.sel.material.opacity) * 0.12;
    st.holo.material.opacity += (((st.live && st.live.open > 0) ? 0.55 : 0) - st.holo.material.opacity) * 0.05;
    st.holo.rotation.z += dt * 0.8; st.holo.position.y = 2.55 + Math.sin(t * 1.6 + ph) * 0.05;
  }
  dust.rotation.y = t * 0.012; dust.position.y = Math.sin(t * 0.3) * 0.3;
  megaT += dt; if (megaT > 0.15) { megaT = 0; drawMega(); const tt = performance.now() / 1000; for (const [b, k] of MEGA_BARS) b.scale.x = b.scale.z = 1 + 0.08 * Math.max(0, Math.sin(tt * 2.2 - k * 0.7)); }
  { const dist = camera.position.distanceTo(controls.target); document.body.classList.toggle("far", dist > 26);
    const lod = dist > 24; if (lod !== lodFar || nowMs - lodT > 2000) { lodFar = lod; lodT = nowMs; scene.traverse(o => lodMesh(o, lod)); }
    const ls = Math.max(1, Math.min(1.12, dist / 22)).toFixed(2); if (ls !== lastLs) { lastLs = ls; document.documentElement.style.setProperty("--ls", ls); } }
  stepTweens(); stepTicker(dt);
  controls.update();
  { const lite = PRESENT && LITE_OK; if (lite !== liteOn) { liteOn = lite; key.castShadow = !lite; renderer.shadowMap.needsUpdate = true; } }
  if (!liteOn && nowMs - shadowT > 50) { shadowT = nowMs; renderer.shadowMap.needsUpdate = true; }
  const t1 = performance.now(); tU += t1 - nowMs; renderer.info.autoReset = false; renderer.info.reset();
  composer.render();
  const t2 = performance.now(); tR += t2 - t1;
  if (++labelTick % (PRESENT ? 3 : 2) === 0) { labels.render(scene, camera); tL += performance.now() - t2; } // CSS2D DOM writes are costly; every other frame is plenty smooth
}

/* ===================== boot ===================== */
setInterval(() => { $("clock").textContent = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Jakarta" }) + " WIB"; }, 1000);
setInterval(fillTickerIdle, 3000);

async function boot() {
  const r = await fetch("/api/meta");
  if (r.status === 401) { location.href = "/login"; return; }
  const meta = await r.json();
  META = meta.agents; startEq = meta.startEquity;
  totalHist = (meta.hist || []).map(h => h[1]).slice(-300);
  await loadPeople("/models/");
  META.forEach((m, i) => { PORTRAIT[m.id] = portrait(m, lookFor(m, i)); makeStation(m, i); });
  loadNews();
  buildBoard();
  frame();
  connect();
  select(META[0].id, false);
}
let lastEv = 0, firstMsg = true;
function connect() {
  const es = new EventSource("/api/stream");
  es.onopen = () => { lastEv = 0; firstMsg = true; };
  es.onmessage = msg => {
    live = JSON.parse(msg.data);
    updateStations(); updateBoard(); updateTop();
    for (const e of live.events) if (e.id > lastEv) { lastEv = e.id; onEvent(e, firstMsg); }
    firstMsg = false;
  };
  es.onerror = () => { $("feed-dot").className = "dot bad"; };
}
document.fonts && document.fonts.ready.then(() => { for (const st of stations.values()) drawMain(st); });
boot();

/* header auto-fit: step through compact levels until brand / KPIs / buttons stop overlapping */
function fitHeader() {
  const hd = document.querySelector(".hud-top"); if (!hd || innerWidth <= 900) { hd && hd.classList.remove("c1", "c2", "c3", "c4", "c5", "c6"); return; }
  const br = hd.querySelector(".brand"), kp = hd.querySelector(".kpis"), st = hd.querySelector(".st-row");
  const clash = () => { const b = br.getBoundingClientRect(), k = kp.getBoundingClientRect(), r = st.getBoundingClientRect(), ks = [...kp.children].filter(x => x.offsetParent);
    const kL = Math.min(...ks.map(x => x.getBoundingClientRect().left)), kR = Math.max(...ks.map(x => x.getBoundingClientRect().right));
    return kL < b.right + 12 || kR > r.left - 12 || ks.some(x => [...x.querySelectorAll("b,label")].some(t => t.scrollWidth > t.clientWidth + 2)); };
  hd.classList.remove("c1", "c2", "c3", "c4", "c5", "c6");
  for (const c of ["c1", "c2", "c3", "c4", "c5", "c6"]) { if (!clash()) break; hd.classList.add(c); }
}
addEventListener("resize", () => requestAnimationFrame(fitHeader));
setTimeout(fitHeader, 300); setTimeout(fitHeader, 1500); setInterval(fitHeader, 5000);

/* Academy graduation announcement: a new alumnus (last 24 h) gets one toast per browser, with GPA and balance */
(() => {
  const seen = (() => { try { return new Set(JSON.parse(localStorage.getItem("qf-grad-seen") || "[]")); } catch (_) { return new Set(); } })();
  const el = document.createElement("div"); el.id = "grad-toast";
  el.style.cssText = "position:fixed;left:50%;top:calc(96px*var(--s));transform:translate(-50%,-30px);opacity:0;z-index:1000;pointer-events:none;transition:opacity .6s,transform .6s;padding:12px 22px;border-radius:16px;border:1px solid rgba(52,211,153,.6);background:rgba(6,16,14,.92);box-shadow:0 12px 40px -12px rgba(52,211,153,.6);font:700 calc(15px*var(--s)) Rajdhani,Inter,sans-serif;letter-spacing:1px;color:#eafff6;text-align:center";
  document.body.appendChild(el);
  const queue = []; let busy = false;
  const next = () => { const g = queue.shift(); if (!g) { busy = false; return; } busy = true;
    el.innerHTML = `🎓 <span style="color:#34d399">WISUDA ACADEMY</span> · ${String(g.id).replace(/[<>&]/g, "")} · IPK ${g.ipk != null ? g.ipk.toFixed(2) : "—"}${g.balance != null ? " · saldo $" + g.balance.toFixed(2) : ""}<div style="font:500 calc(11px*var(--s)) Inter;opacity:.7;margin-top:2px">lulus Scout Tower + ujian Academy (paper)</div>`;
    const hb = document.querySelector(".hud-top"); el.style.top = ((hb ? hb.getBoundingClientRect().bottom : 90) + 12) + "px";   // always just below the header
    el.style.opacity = "1"; el.style.transform = "translate(-50%,0)";
    setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translate(-50%,-30px)"; setTimeout(next, 900); }, 9000); };
  async function poll() {
    try { const r = await fetch("/api/academy"); if (!r.ok) return; const d = await r.json();
      for (const g of d.graduates || []) if (g.fromTower && Date.now() - g.bornAt < 86400000 && !seen.has(g.id)) { seen.add(g.id); queue.push(g); }
      try { localStorage.setItem("qf-grad-seen", JSON.stringify([...seen].slice(-200))); } catch (_) {}
      if (!busy) next();
    } catch (_) {}
  }
  setTimeout(poll, 8000); setInterval(poll, 300000);
})();

/* floating tooltip for [data-ftip] (works inside panels with overflow hidden) */
(() => {
  const tip = document.createElement("div"); tip.className = "ftip"; document.body.appendChild(tip); let cur = null;
  const show = (el, x, y) => { tip.textContent = el.dataset.ftip; tip.classList.add("on"); const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14)) + "px"; tip.style.top = (y + 18 + h > innerHeight ? y - h - 12 : y + 18) + "px"; };
  addEventListener("pointermove", e => { const el = e.target.closest && e.target.closest("[data-ftip]"); if (!el) { if (cur) { cur = null; tip.classList.remove("on"); } return; } cur = el; show(el, e.clientX, e.clientY); });
  for (const ev of ["keydown", "click", "wheel", "blur"]) addEventListener(ev, () => { if (ev !== "click" || !cur) tip.classList.remove("on"); }, true);
  addEventListener("pointerdown", e => { const el = e.target.closest && e.target.closest("[data-ftip]"); if (el && e.pointerType !== "mouse") { cur = el; show(el, e.clientX, e.clientY); clearTimeout(tip._t); tip._t = setTimeout(() => tip.classList.remove("on"), 4000); } });
})();
/* presentation zoom: Leaderboard, Spotlight, Live activity bigger for projectors (Z) */
function togglePresZoom() {
  const on = !document.body.classList.contains("pzoom"); document.body.classList.toggle("pzoom", on);
  for (const id of ["board", "spot", "feed"]) PZ[id] = on ? 1.3 : 1;
  try { localStorage.setItem("qf-pz", JSON.stringify(PZ)); } catch (_) {} applyPanelZoom(); if (live) updateBoard();
  $("btn-zoom").classList.toggle("on", on);
}
$("btn-zoom").onclick = togglePresZoom;
if (["board", "spot", "feed"].every(id => PZ[id] >= 1.3)) { document.body.classList.add("pzoom"); $("btn-zoom").classList.add("on"); }
addEventListener("keydown", e => { if (e.target.closest && e.target.closest("input,textarea")) return; if (e.key === "z" || e.key === "Z") togglePresZoom(); });
/* weekly evolution banner (real schedule from the engine) */
function renderEvo() {
  const E = live && live.evo, el = $("evo-ban"); if (!E || !el) return;
  const d = new Date(E.next), wib = d.toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(/\./g, ":");
  const ms = Math.max(0, E.next - Date.now()), dd = Math.floor(ms / 864e5), hh = Math.floor(ms / 36e5) % 24, mm = Math.floor(ms / 6e4) % 60;
  const nd = E.nextDaily ? new Date(E.nextDaily).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" }).replace(/\./g, ":") : null;
  const txt = (nd ? `<b>🧬 Evolusi harian:</b> tiap ${nd} WIB${E.daily ? ` <i>· terakhir ${E.daily.changed} agent berubah</i>` : ""}<br>` : "") + `<b>🔁 Rotasi agent berikutnya:</b> ${wib} WIB <i>· ${dd} hari ${hh} jam ${mm} mnt lagi</i><span> — 3 agent terbawah (hingga 5 bila banyak yang rugi, skor return/drawdown) mewarisi salinan termutasi playbook agent teratas</span>` + (E.last ? `<span> · terakhir ${new Date(E.last.t).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta" })}: ${E.last.n} agent</span>` : "");
  if (el._h !== txt) { el._h = txt; el.innerHTML = txt; }
}
setInterval(renderEvo, 1000);
