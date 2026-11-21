// KRONOS 3D desk: 1H history + Kronos-small AI futures + 1,000-path replay as a rotatable, clickable 3D fan.
// Data: /api/kronos (local FORGE VISION engine). Simulation for the lab, not a prediction.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const $ = id => document.getElementById(id);
const HX = 0.13, FX = 0.52, YH = 13, ZW = 9;     // scale: history x / future x per hour, price height, fan depth
const C = { y: 0xf2e14c, w: 0xd9dde4, red: 0xff5a4f, grn: 0x3ddc84, cy: 0x4cc9f0, dim: 0x5a606b };

/* ---------- renderer / scene ---------- */
const host = $("gl");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
host.appendChild(renderer.domElement);
const css = new CSS2DRenderer(); css.domElement.style.cssText = "position:absolute;inset:0;pointer-events:none"; host.appendChild(css.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1b1f27); scene.fog = new THREE.Fog(0x1b1f27, 70, 140);
const cam = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
const ctl = new OrbitControls(cam, renderer.domElement); ctl.enableDamping = true; ctl.dampingFactor = 0.07; ctl.maxDistance = 110; ctl.minDistance = 8;
const comp = new EffectComposer(renderer); comp.addPass(new RenderPass(scene, cam));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.45, 0.35); comp.addPass(bloom); comp.addPass(new OutputPass());
scene.add(new THREE.AmbientLight(0xffffff, 0.9)); const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(5, 20, 12); scene.add(dl);
function resize() { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h); css.setSize(w, h); comp.setSize(w, h); bloom.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }
addEventListener("resize", resize);

let world = new THREE.Group(); scene.add(world);
let revealAt = 0, D = null, S = null, MODE = "lean", SEL = null, revealT = 0, tour = true, tourT = 0, lastTouch = 0;
const label = (html, cls, pos) => { const d = document.createElement("div"); d.className = "lbl " + (cls || ""); d.innerHTML = html; const o = new CSS2DObject(d); o.position.copy(pos); world.add(o); return o; };
const fmt = v => v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 1 }) : v >= 1 ? v.toFixed(3) : v.toPrecision(4);
const pct = v => (v >= 0 ? "+" : "") + (v * 100).toFixed(2) + "%";

/* ---------- build the desk from one /api/kronos answer ---------- */
function build(d) {
  scene.remove(world); world.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  [...css.domElement.querySelectorAll(".lbl")].forEach(e => e.remove());
  world = new THREE.Group(); scene.add(world); SEL = null; $("det").style.display = "none";
  const now = d.now, hist = d.hist.slice(-120), H = d.hours;
  const ai = d.ai.paths, rp = d.replay.paths;
  const all = [...rp, ...ai], ends = all.map(p => p[p.length - 1] / now - 1);
  const se = [...ends].sort((a, b) => a - b), q = f => se[Math.min(se.length - 1, Math.floor(f * se.length))], h48 = hist.slice(-10);
  const lvp = d.levels ? [d.levels.sl, d.levels.tp1, d.levels.e1].map(v => v / now - 1) : [];
  const lo = Math.min(q(0.03), ...h48.map(r => r[3] / now - 1), ...lvp, 0), hi = Math.max(q(0.97), ...h48.map(r => r[2] / now - 1), ...lvp, 0);
  const K = YH / Math.max(0.004, hi - lo), y0 = -((hi + lo) / 2) * K;
  const Y = p => (p / now - 1) * K + y0;
  const XH = i => -(hist.length - 1 - i) * HX, XF = h => (h + 1) * FX;
  S = { now, K, Y, XH, XF, H, n: { rp: rp.length, ai: ai.length }, hist, lv: d.levels || null };

  // floor grid + time axis
  const grid = new THREE.GridHelper(120, 60, 0x333944, 0x262b33); grid.position.set(4, Y(now * (1 + lo)) - 1.2, 0); world.add(grid);
  const baseY = grid.position.y;
  for (const h of [-96, -72, -48, -24, -12]) if (-h < hist.length) label(h + "h", "ax", new THREE.Vector3(XH(hist.length - 1 + h), baseY, ZW / 2 + 1));
  label("NOW", "ax", new THREE.Vector3(0, baseY, ZW / 2 + 1));
  for (const h of [12, 24, 36, 48]) label("+" + h + "h", "ax", new THREE.Vector3(XF(h - 1), baseY, ZW / 2 + 1));
  const fl = label("FORECAST · next " + H + "h →", "ax", new THREE.Vector3(XF(H / 2), baseY - 0.9, ZW / 2 + 1)); fl.element.style.color = "#f2e14c";
  // vertical now-wall (thin glass)
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(ZW + 2, YH + 4), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.025, side: THREE.DoubleSide, depthWrite: false }));
  wall.rotation.y = Math.PI / 2; wall.position.set(0, y0, 0); world.add(wall);

  // candles (instanced) — clickable
  const n = hist.length, body = new THREE.InstancedMesh(new THREE.BoxGeometry(HX * 0.7, 1, 0.35), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1 }), n);
  const wick = new THREE.InstancedMesh(new THREE.BoxGeometry(0.025, 1, 0.025), new THREE.MeshBasicMaterial({ color: 0x8a909a }), n);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  hist.forEach((r, i) => {
    const [t, o, h, l, c] = r, top = Math.max(Y(o), Y(c)), bot = Math.min(Y(o), Y(c)), hgt = Math.max(0.03, top - bot);
    m.makeScale(1, hgt, 1).setPosition(XH(i), (top + bot) / 2, 0); body.setMatrixAt(i, m);
    body.setColorAt(i, col.set(c >= o ? 0xf4f6f8 : 0x4a505b));
    m.makeScale(1, Math.max(0.03, Y(h) - Y(l)), 1).setPosition(XH(i), (Y(h) + Y(l)) / 2, 0); wick.setMatrixAt(i, m);
  });
  body.userData.kind = "candle"; world.add(wick, body); S.candles = body;

  // NOW marker
  const nowP = new THREE.Vector3(0, Y(now), 0);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffffff })); dot.position.copy(nowP); world.add(dot);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.34, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide })); ring.position.copy(nowP); world.add(ring); S.ring = ring;
  label("NOW $" + fmt(now) + "<small>prediction starts here ↘</small>", "now", nowP.clone().add(new THREE.Vector3(-2.2, 2.2, 0)));

  // paths: time-major vertex order so drawRange grows the fan forward in time
  const mk = (paths, src) => {
    const N = paths.length, rank = paths.map((p, i) => [p[p.length - 1], i]).sort((a, b) => a[0] - b[0]), zr = new Float32Array(N);
    rank.forEach(([, i], k) => zr[i] = (k / Math.max(1, N - 1) - 0.5) * ZW);
    const pos = new Float32Array(H * N * 6), colA = new Float32Array(H * N * 6), pts = [];
    for (let h = 0; h < H; h++) for (let i = 0; i < N; i++) {
      const p = paths[i], f0 = h / H, f1 = (h + 1) / H, k = (h * N + i) * 6;
      pos.set([h === 0 ? 0 : XF(h - 1), h === 0 ? Y(now) : Y(p[h - 1]), zr[i] * f0, XF(h), Y(p[h]), zr[i] * f1], k);
    }
    paths.forEach((p, i) => pts.push(XF(H - 1), Y(p[H - 1]), zr[i]));
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(colA, 3));
    const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: src === "ai" ? 0.9 : 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
    ls.userData = { kind: "path", src, paths, zr, N }; world.add(ls);
    const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); pg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const cloud = new THREE.Points(pg, new THREE.PointsMaterial({ size: src === "ai" ? 0.22 : 0.12, vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    world.add(cloud); return { ls, cloud, N, paths, zr, src };
  };
  S.rp = mk(rp, "replay"); S.ai = mk(ai, "ai");

  // percentile ribbons (replay p10/p50/p90 + AI p50) at z = 0
  const band = (arr, color, name, z = 0) => {
    const g = new THREE.BufferGeometry().setFromPoints([nowP.clone(), ...arr.map((v, h) => new THREE.Vector3(XF(h), Y(v), z))]);
    world.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 })));
    label(name + " " + fmt(arr[H - 1]), "pc", new THREE.Vector3(XF(H - 1) + 0.6, Y(arr[H - 1]), z));
  };
  const b = d.replay.band; band(b[0], 0xffffff, "p10"); band(b[1], 0xffffff, "p50"); band(b[2], 0xffffff, "p90");
  if (d.ai.band) band(d.ai.band[1], C.cy, "kronos p50", 0.01);

  // stop / target walls
  if (S.lv) {
    const wallAt = (price, color, cls, txt) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(XF(H - 1) + 0.6, ZW + 1), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false }));
      mesh.rotation.x = -Math.PI / 2; mesh.position.set((XF(H - 1) + 0.6) / 2 - 0.3, Y(price), 0); world.add(mesh);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color })); e.rotation.copy(mesh.rotation); e.position.copy(mesh.position); world.add(e);
      label(txt + " " + fmt(price), cls, new THREE.Vector3(XF(H / 2), Y(price) + 0.35, -ZW / 2));
    };
    wallAt(S.lv.sl, C.red, "stop", "stop"); wallAt(S.lv.tp1, C.grn, "tgt", "target"); wallAt(S.lv.e1, C.y, "", "entry 1");
    S.out = { rp: rp.map(p => outcome(p)), ai: ai.map(p => outcome(p)) };
  } else S.out = null;
  recolor(); revealAt = performance.now(); setCam("3d", true);
}

// per path: fill at E1, then target or stop first (on hourly closes; the engine's odds use highs/lows)
function outcome(p) {
  const L = S.lv, sh = L.side === "SHORT"; let fill = -1;
  for (let h = 0; h < p.length; h++) {
    if (fill < 0 && (sh ? p[h] >= L.e1 : p[h] <= L.e1)) fill = h;
    if (fill >= 0) { if (sh ? p[h] >= L.sl : p[h] <= L.sl) return { r: "stop", h, fill }; if (sh ? p[h] <= L.tp1 : p[h] >= L.tp1) return { r: "target", h, fill }; }
  }
  return { r: fill >= 0 ? "open" : "nofill", fill };
}

function colorOf(set, i) {
  const p = set.paths[i], end = p[p.length - 1] / S.now - 1, down = D.replay["48"] ? D.replay["48"].pUp < 0.5 : end < 0;
  if (MODE === "rainbow") return new THREE.Color().setHSL(0.78 * (1 - (set.zr[i] / ZW + 0.5)), 0.95, 0.55);
  if (MODE === "ai") return set.src === "ai" ? new THREE.Color(C.cy) : null;
  if (MODE === "replay") return set.src === "ai" ? null : new THREE.Color(down === end < 0 ? C.y : C.w);
  if ((MODE === "stop" || MODE === "target") && S.out) {
    const o = S.out[set.src === "ai" ? "ai" : "rp"][i].r;
    if (MODE === "stop") return new THREE.Color(o === "stop" ? C.red : 0x3a3f48);
    return new THREE.Color(o === "target" ? C.grn : 0x3a3f48);
  }
  if (set.src === "ai") return new THREE.Color(C.cy);
  return new THREE.Color((down === end < 0) ? C.y : C.w);
}
function recolor() {
  if (S.hl) { world.remove(S.hl); S.hl.geometry.dispose(); S.hl = null; }
  if (SEL && SEL.set) {
    const p = SEL.set.paths[SEL.i], z = SEL.set.zr[SEL.i];
    const pts = [new THREE.Vector3(0, S.Y(S.now), 0), ...p.map((v, h) => new THREE.Vector3(S.XF(h), S.Y(v), z * (h + 1) / S.H))];
    S.hl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffd84a })); world.add(S.hl);
  }
  for (const set of [S.rp, S.ai]) {
    const ca = set.ls.geometry.attributes.color, cc = set.cloud.geometry.attributes.color, N = set.N, H = S.H;
    for (let i = 0; i < N; i++) {
      let c = colorOf(set, i); const hide = !c; if (hide) c = new THREE.Color(0); if (SEL && SEL.set === set && SEL.i !== i) c.multiplyScalar(0.35);
      for (let h = 0; h < H; h++) { const k = (h * N + i) * 6; const f = hide ? 0 : 0.55 + 0.45 * (h / H); ca.array.set([c.r * f, c.g * f, c.b * f, c.r, c.g, c.b], k); }
      cc.array.set([c.r, c.g, c.b], i * 3);
    }
    ca.needsUpdate = true; cc.needsUpdate = true;
  }
  const cap = { lean: S.lv ? "SIGNAL " + S.lv.side + " @" + fmt(S.lv.e1) : "WATCH · " + (S.n.rp + S.n.ai) + " paths", ai: "KRONOS AI · " + S.n.ai + " futures", replay: "REPLAY · " + S.n.rp + " shown of 1,000",
    stop: S.out ? "STOP FIRST " + share("stop") + " · SIM" : "no levels — pick a QF setup", target: S.out ? "TARGET FIRST " + share("target") + " · SIM" : "no levels — pick a QF setup", rainbow: "WHERE IT CAN GO · " + (S.n.rp + S.n.ai) + " futures" }[MODE];
  $("cap").textContent = cap; $("cap").style.color = MODE === "stop" ? "#ff5a4f" : MODE === "target" ? "#3ddc84" : "#f2e14c";
}
const share = r => { const a = [...S.out.rp, ...S.out.ai]; return (a.filter(x => x.r === r).length / a.length * 100).toFixed(1) + "%"; };

/* ---------- picking ---------- */
const ray = new THREE.Raycaster(); ray.params.Line.threshold = 0.12; ray.params.Points.threshold = 0.15;
const mouse = new THREE.Vector2();
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect(); mouse.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse, cam);
  const objs = [S.candles, S.ai.ls, S.rp.ls].filter(Boolean);
  const hit = ray.intersectObjects(objs, false)[0]; if (!hit) return null;
  if (hit.object === S.candles) return { kind: "candle", i: hit.instanceId };
  const set = hit.object === S.ai.ls ? S.ai : S.rp, seg = Math.floor(hit.index / 2);
  if (colorOf(set, seg % set.N) === null) return null;
  return { kind: "path", set, i: seg % set.N, h: Math.floor(seg / set.N) };
}
renderer.domElement.addEventListener("pointermove", ev => {
  if (!S) return; const p = pick(ev), tip = $("tip");
  if (!p) { tip.style.display = "none"; renderer.domElement.style.cursor = "grab"; return; }
  renderer.domElement.style.cursor = "pointer"; tip.style.display = "block";
  const r = host.getBoundingClientRect(); tip.style.left = ev.clientX - r.left + 14 + "px"; tip.style.top = ev.clientY - r.top + 10 + "px";
  if (p.kind === "candle") { const c = S.hist[p.i]; tip.textContent = new Date(c[0]).toISOString().slice(5, 16).replace("T", " ") + " · O " + fmt(c[1]) + " H " + fmt(c[2]) + " L " + fmt(c[3]) + " C " + fmt(c[4]); }
  else { const v = p.set.paths[p.i][p.h]; tip.textContent = (p.set.src === "ai" ? "kronos " : "path ") + String(p.i).padStart(4, "0") + " · h+" + (p.h + 1) + " · " + fmt(v) + " (" + pct(v / S.now - 1) + ")"; }
});
let downAt = null;
renderer.domElement.addEventListener("pointerdown", ev => { downAt = [ev.clientX, ev.clientY]; lastTouch = performance.now(); setTour(false); });
renderer.domElement.addEventListener("pointerup", ev => {
  if (!S || !downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) return;
  const p = pick(ev); const det = $("det");
  if (!p) { SEL = null; det.style.display = "none"; recolor(); return; }
  const kv = (a, b) => '<div class="kv"><span>' + a + "</span><b>" + b + "</b></div>";
  if (p.kind === "candle") {
    const c = S.hist[p.i]; SEL = null; recolor();
    det.innerHTML = "<h4>CANDLE 1H<span onclick=\"this.parentNode.parentNode.style.display='none'\">✕</span></h4>" + kv("Waktu (UTC)", new Date(c[0]).toISOString().slice(0, 16).replace("T", " ")) + kv("Open", fmt(c[1])) + kv("High", fmt(c[2])) + kv("Low", fmt(c[3])) + kv("Close", fmt(c[4])) + kv("Gerak", pct(c[4] / c[1] - 1)) + kv("Range", pct((c[2] - c[3]) / c[1])) + kv("Volume", fmt(c[5]));
  } else {
    SEL = p; recolor(); const pth = p.set.paths[p.i], end = pth[pth.length - 1], mx = Math.max(...pth), mn = Math.min(...pth);
    const o = S.out ? S.out[p.set.src === "ai" ? "ai" : "rp"][p.i] : null;
    const oTxt = !o ? "—" : o.r === "target" ? '<span style="color:#3ddc84">TARGET h+' + (o.h + 1) + "</span>" : o.r === "stop" ? '<span style="color:#ff5a4f">STOP h+' + (o.h + 1) + "</span>" : o.r === "open" ? "masih open" : "tidak ter-entry";
    det.innerHTML = "<h4>" + (p.set.src === "ai" ? "KRONOS AI " : "REPLAY PATH ") + String(p.i).padStart(4, "0") + "<span onclick=\"this.parentNode.parentNode.style.display='none'\">✕</span></h4>"
      + kv("Sumber", p.set.src === "ai" ? "Kronos-small (model AI)" : "Replay 30 hari (blok 6 jam)") + kv("Harga +48h", fmt(end) + " (" + pct(end / S.now - 1) + ")") + kv("Tertinggi", fmt(mx) + " (" + pct(mx / S.now - 1) + ")") + kv("Terendah", fmt(mn) + " (" + pct(mn / S.now - 1) + ")")
      + kv("Hasil vs level QF", oTxt) + (o && o.fill >= 0 ? kv("Entry 1 tersentuh", "h+" + (o.fill + 1)) : "")
      + '<div style="color:var(--dim);margin-top:6px;font-size:9.5px">Satu dari ' + (S.n.rp + S.n.ai) + " masa depan simulasi. Bukan prediksi.</div>";
  }
  det.style.display = "block";
});

/* ---------- camera ---------- */
function setCam(v, instant) {
  const tgt = new THREE.Vector3(3, S ? S.Y(S.now) : 0, 0), pos = v === "2d" ? new THREE.Vector3(3, tgt.y, 42) : new THREE.Vector3(-14, tgt.y + 13, 30);
  if (instant) { cam.position.copy(pos); ctl.target.copy(tgt); } else { camFly = { from: cam.position.clone(), to: pos, tf: ctl.target.clone(), tt: tgt, t: 0 }; }
}
let camFly = null;
function setTour(on) { tour = on; $("tour").classList.toggle("on", on); }
$("v3d").onclick = () => { setTour(false); setCam("3d"); };
$("v2d").onclick = () => { setTour(false); setCam("2d"); };
$("tour").onclick = () => setTour(!tour);
$("replay").onclick = () => { revealAt = performance.now(); };
$("modes").onclick = e => { const b = e.target.closest("[data-m]"); if (!b || !S) return; MODE = b.dataset.m; [...$("modes").children].forEach(x => x.classList.toggle("on", x === b)); recolor(); };

/* ---------- loop ---------- */
const clock = new THREE.Clock(); let capT = 0;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());
  if (S) {
    revealT = Math.min(1, (performance.now() - revealAt) / 3200);
    const e = 1 - Math.pow(1 - revealT, 3);
    for (const set of [S.rp, S.ai]) set.ls.geometry.setDrawRange(0, Math.floor(e * S.H) * set.N * 2 + 2 * set.N), set.cloud.material.opacity = revealT > 0.95 ? 0.9 : 0;
    const t = performance.now() / 1000; S.ring.scale.setScalar(1 + 0.35 * Math.sin(t * 3)); S.ring.material.opacity = 0.6 - 0.3 * Math.sin(t * 3); S.ring.lookAt(cam.position);
    if (tour && !camFly) { tourT += dt * 0.12; const r = 34, tg = ctl.target; cam.position.set(tg.x + Math.sin(tourT) * r * 0.75 - 4, tg.y + 9 + Math.sin(tourT * 0.7) * 5, tg.z + Math.cos(tourT) * r); }
    if (camFly) { camFly.t = Math.min(1, camFly.t + dt / 1.1); const k = camFly.t * camFly.t * (3 - 2 * camFly.t); cam.position.lerpVectors(camFly.from, camFly.to, k); ctl.target.lerpVectors(camFly.tf, camFly.tt, k); if (camFly.t >= 1) camFly = null; }
    if (tour && (capT += dt) > 4) { capT = 0; const ms = S.lv ? ["lean", "stop", "target", "ai", "rainbow", "replay"] : ["lean", "ai", "rainbow", "replay"]; MODE = ms[(ms.indexOf(MODE) + 1) % ms.length]; [...$("modes").children].forEach(x => x.classList.toggle("on", x.dataset.m === MODE)); recolor(); }
  }
  ctl.update(); comp.render(); css.render(scene, cam);
}

/* ---------- HUD + panels ---------- */
function hud(d) {
  const base = d.sym.replace("USDT", ""), t0 = new Date(d.t + 3600000);
  $("b-pair").textContent = base + " 1H"; $("f-pair").textContent = base + "/USDT · 1h · Bybit";
  $("pair").textContent = base + " 1H · " + t0.toISOString().slice(11, 16) + " - " + new Date(d.t + 7200000).toISOString().slice(11, 16) + " UTC";
  const r48 = d.replay["48"], a48 = d.ai["48"], up = (r48.pUp * d.nReplay + a48.pUp * d.nAi) / (d.nReplay + d.nAi), lean = up < 0.5 ? "DOWN" : "UP";
  $("p-up").textContent = up.toFixed(3); $("p-dn").textContent = (1 - up).toFixed(3);
  $("tr-lean").textContent = lean + " · REPLAY vs KRONOS"; $("tr-rp").textContent = "replay " + (r48.pUp * 100).toFixed(1);
  $("tr-m").style.width = (100 - a48.pUp * 100).toFixed(1) + "%"; $("tr-ai").textContent = "kronos " + ((1 - a48.pUp) * 100).toFixed(1);
  $("tr-edge").textContent = d.edge == null ? "EDGE —" : "EDGE " + (d.edge >= 0 ? "+" : "") + d.edge.toFixed(1);
  $("tr-sub").innerHTML = (d.levels ? "TP1 sebelum SL (jika ter-entry): AI " + (d.ai.odds.tp1GivenFill == null ? "—" : (d.ai.odds.tp1GivenFill * 100).toFixed(1) + "%") + " · replay " + (d.replay.odds.tp1GivenFill == null ? "—" : (d.replay.odds.tp1GivenFill * 100).toFixed(1) + "%") + "<br>" : "")
    + "p10 " + fmt(r48.p10) + " · p50 " + fmt(r48.p50) + " · p90 " + fmt(r48.p90) + "<br>" + d.nReplay + " replay + " + d.nAi + " AI futures · " + d.model;
  $("tk").textContent = "forge vision › sample " + (d.nReplay + d.nAi) + " · P(up) " + up.toFixed(3) + " · p10 " + fmt(r48.p10) + " · p50 " + fmt(r48.p50) + " · p90 " + fmt(r48.p90);
  $("tk-sig").textContent = d.levels ? "SIGNAL " + d.levels.side : "WATCH";
  LASTH = d.hist; heat(d.hist); flow(d.hist); logStart(d);
}
function cv(id) { const c = $(id), r = c.getBoundingClientRect(); c.width = r.width * devicePixelRatio; c.height = r.height * devicePixelRatio; const g = c.getContext("2d"); g.scale(devicePixelRatio, devicePixelRatio); return [g, r.width, r.height]; }
function heat(h) {
  const [g, W, Hh] = cv("hm"), rows = h.slice(-96), lo = Math.min(...rows.map(r => r[3])), hi = Math.max(...rows.map(r => r[2])), vmax = Math.max(...rows.map(r => r[5]));
  g.fillStyle = "#0e1015"; g.fillRect(0, 0, W, Hh); const bw = W / rows.length, py = p => Hh - 14 - (p - lo) / (hi - lo || 1) * (Hh - 24);
  rows.forEach((r, i) => { const v = r[5] / vmax, top = py(r[2]), bot = py(r[3]);
    const gr = g.createLinearGradient(0, top, 0, bot); gr.addColorStop(0, "rgba(255,138,61,0)"); gr.addColorStop(0.5, "rgba(255," + (120 + 100 * v | 0) + ",40," + (0.25 + v * 0.75) + ")"); gr.addColorStop(1, "rgba(255,138,61,0)");
    g.fillStyle = gr; g.fillRect(i * bw, top - 2, bw + 0.5, bot - top + 4); g.fillStyle = "rgba(255,240,200," + (0.4 + v * 0.6) + ")"; g.fillRect(i * bw, py(r[4]) - 0.8, bw, 1.6); });
  let big = 0; rows.forEach((r, i) => { if (r[5] > rows[big][5]) big = i; });
  g.fillStyle = "#fff"; g.font = "600 9px JetBrains Mono"; g.fillText("volume terbesar: " + fmt(rows[big][5]) + " @ " + fmt(rows[big][4]), 6, 11);
  g.strokeStyle = "rgba(255,255,255,.5)"; g.beginPath(); g.moveTo(big * bw + bw / 2, 14); g.lineTo(big * bw + bw / 2, py(rows[big][4])); g.stroke();
  $("hm-n").textContent = rows.length + " jam · " + fmt(lo) + "–" + fmt(hi);
}
function flow(h) {
  const [g, W, Hh] = cv("fl"), rows = h.slice(-168), vals = rows.map(r => (r[4] >= r[1] ? 1 : -1) * r[5] * Math.min(1, Math.abs(r[4] - r[1]) / Math.max(1e-12, r[2] - r[3]) + 0.25)), m = [...vals.map(Math.abs)].sort((a, b) => a - b)[Math.floor(vals.length * 0.95)] || 1, mid = Hh / 2, bw = W / rows.length;
  g.fillStyle = "#0e1015"; g.fillRect(0, 0, W, Hh);
  const area = (sign, c1, c2) => { const gr = g.createLinearGradient(0, sign > 0 ? 0 : Hh, 0, mid); gr.addColorStop(0, c1); gr.addColorStop(1, c2); g.fillStyle = gr; g.beginPath(); g.moveTo(0, mid);
    vals.forEach((v, i) => { const s = Math.sign(v) === sign ? Math.min(1, Math.abs(v) / m) : 0; g.lineTo(i * bw, mid - sign * s * (mid - 10)); }); g.lineTo(W, mid); g.fill(); };
  area(1, "rgba(79,156,255,.95)", "rgba(79,156,255,.15)"); area(-1, "rgba(255,138,61,.95)", "rgba(255,138,61,.15)");
  g.strokeStyle = "rgba(255,255,255,.25)"; g.beginPath(); g.moveTo(0, mid); g.lineTo(W, mid); g.stroke();
  const buy = vals.filter(v => v > 0).reduce((a, v) => a + v, 0), sell = -vals.filter(v => v < 0).reduce((a, v) => a + v, 0);
  g.fillStyle = "#fff"; g.font = "600 9px JetBrains Mono"; g.fillText("+buy " + (buy / (buy + sell) * 100).toFixed(1) + "%", 6, 11); g.fillText("-sell " + (sell / (buy + sell) * 100).toFixed(1) + "%", 6, Hh - 5);
}
let logT = null;
function logStart(d) {
  clearInterval(logT); const el = $("log"), all = [...d.replay.paths.map((p, i) => ["rp", i, p]), ...d.ai.paths.map((p, i) => ["ai", i, p])]; let k = 0, shown = 0;
  const line = () => { const [src, i, p] = all[(Math.random() * all.length) | 0]; shown++;
    let cls = "o", txt = "open   h+48  " + pct(p[p.length - 1] / d.now - 1) + " pnl";
    const o = S.out ? S.out[src === "ai" ? "ai" : "rp"][i] : null;
    if (o && o.r === "target") { cls = "t"; txt = "target h+" + (o.h + 1) + "  " + pct(Math.abs(d.levels.tp1 / d.levels.e1 - 1)) + " pnl"; }
    else if (o && o.r === "stop") { cls = "s"; txt = "stop   h+" + (o.h + 1) + "  -" + (Math.abs(d.levels.sl / d.levels.e1 - 1) * 100).toFixed(1) + "% pnl"; }
    const div = document.createElement("div"); div.className = src === "ai" ? "k" : cls;
    div.textContent = (src === "ai" ? "kronos " : "path ") + String(i).padStart(4, "0") + "  " + txt; el.prepend(div);
    if (++k % 9 === 0 && S.out) { const s = document.createElement("div"); s.textContent = shown + " shown · target " + share("target") + " · stop " + share("stop"); el.prepend(s); }
    while (el.children.length > 30) el.lastChild.remove(); };
  for (let i = 0; i < 14; i++) line(); logT = setInterval(line, 650);
}
setInterval(() => { const n = new Date(); $("utc").textContent = n.toISOString().slice(11, 19) + " UTC";
  const ms = 3600000 - (n.getTime() % 3600000); $("clock").textContent = "T-" + String(Math.floor(ms / 60000)).padStart(2, "0") + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0"); }, 250);

/* ---------- data ---------- */
let CUR = null, pollT = null;
async function load(c) {
  CUR = c; clearTimeout(pollT); [...$("coins").children].forEach(b => b.classList.toggle("on", b._c === c));
  const q = new URLSearchParams({ sym: c.base }); if (c.e1) { q.set("side", c.side); q.set("e1", c.e1); q.set("sl", c.sl); q.set("tp1", c.tp1); }
  let j = null, st = 0; try { const r = await fetch("/api/kronos?" + q); st = r.status; j = await r.json(); } catch (_) {}
  if (CUR !== c) return;
  if (j && j.status === "ready") { D = j; $("load").style.display = "none"; build(j); hud(j); return; }
  $("load").style.display = "flex";
  $("load-t").textContent = j && j.status === "computing" ? "Kronos sedang menggambar 1.000 masa depan " + c.base + " … ±" + j.eta + " dtk" : st === 503 ? "Mesin FORGE VISION offline / sibuk — mencoba lagi…" : "Gagal memuat (" + ((j && j.msg) || st) + ") — mencoba lagi…";
  pollT = setTimeout(() => load(c), 5000);
}
async function coins() {
  let rows = []; try { rows = (await (await fetch("/api/kronos/signals")).json()).rows || []; } catch (_) {}
  const list = [{ base: "BTC", side: "LONG" }, ...rows.filter((r, i, a) => r.tp1 && a.findIndex(x => x.base === r.base) === i)].slice(0, 12);
  $("coins").innerHTML = "";
  for (const c of list) { const b = document.createElement("button"); b.className = "b " + (c.e1 ? (c.side === "SHORT" ? "s" : "l") : ""); b.textContent = c.base + (c.e1 ? " · " + c.side : ""); b.title = c.e1 ? "Setup QF: E1 " + c.e1 + " · SL " + c.sl + " · TP1 " + c.tp1 : "Tanpa level"; b._c = c; b.onclick = () => load(c); $("coins").appendChild(b); }
  return list;
}
window.__kronos = () => S;
resize(); frame();
coins().then(l => load(l.find(c => c.e1) || l[0]));

// keep HEAT MAP / FLOW crisp: redraw at the panel's real size whenever it changes (no stretched bitmap)
let LASTH = null, rzT = null;
const RO = new ResizeObserver(() => { clearTimeout(rzT); rzT = setTimeout(() => { if (LASTH) { heat(LASTH); flow(LASTH); } }, 80); });
addEventListener("resize", () => { clearTimeout(rzT); rzT = setTimeout(() => { if (LASTH) { heat(LASTH); flow(LASTH); } }, 120); });
for (const id of ["hm", "fl"]) { const c = document.getElementById(id); if (c && c.parentElement) RO.observe(c.parentElement); }
