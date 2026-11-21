// Shared futuristic scenery for the Scout Tower and Quantum Academy scenes. Everything is instanced or a handful of meshes,
// so it adds a few draw calls only. Palette: pearl white, glass blue, champagne gold. Each helper returns an update(t).
import * as THREE from "three";

export const GOLD = 0xc9a24b, PEARL = 0xf4f7fc, GLASS = 0xbcd9f5, SKYBLUE = 0x7cc4f5;
const glow = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, toneMapped: false });
function rng(seed) { let h = seed >>> 0; return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507), h = Math.imul(h ^ (h >>> 13), 3266489909), (h ^= h >>> 16) >>> 0) / 4294967296); }

/** distant glass city on the horizon (one instanced mesh + gold roof lights) */
export function skyline(scene, { inner = 120, outer = 230, count = 70, seed = 7 } = {}) {
  const r = rng(seed), m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x1a2236, metalness: 0.5, roughness: 0.3, emissive: 0x0e1a3a, emissiveIntensity: 0.6 }), count);
  const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glow(GOLD), count), d = new THREE.Object3D();
  for (let i = 0; i < count; i++) { const a = r() * Math.PI * 2, rad = inner + r() * (outer - inner), w = 7 + r() * 11, h = 22 + r() * r() * 110, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    d.position.set(x, h / 2 - 1, z); d.rotation.y = r() * Math.PI; d.scale.set(w, h, w); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
    d.position.y = h - 0.6; d.scale.set(w * 0.5, 0.5, w * 0.5); d.updateMatrix(); caps.setMatrixAt(i, d.matrix); }
  // lit window bands (night city)
  const win = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glow(0x7cc4f5, 0.55), count * 3);
  for (let i = 0; i < count; i++) { const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(); m.getMatrixAt(i, M); M.decompose(P, Q, S);
    for (let k = 0; k < 3; k++) { d.position.set(P.x, S.y * (0.25 + k * 0.25) - 1, P.z); d.quaternion.copy(Q); d.rotation.setFromQuaternion(Q); d.scale.set(S.x * 1.01, 0.35, S.z * 1.01); d.updateMatrix(); win.setMatrixAt(i * 3 + k, d.matrix); } }
  scene.add(m, caps, win); return () => {};
}

/** stylised trees: pearl trunk + soft teal canopy */
export function trees(scene, spots, scale = 1) {
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 1.6, 8), new THREE.MeshStandardMaterial({ color: 0x3a3f4c, roughness: 0.5 }), spots.length);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x1f6b57, roughness: 0.75, flatShading: true }), spots.length), d = new THREE.Object3D();
  spots.forEach(([x, z, s = 1], i) => { const k = s * scale; d.rotation.set(0, i * 1.3, 0); d.position.set(x, 0.8 * k, z); d.scale.setScalar(k); d.updateMatrix(); trunk.setMatrixAt(i, d.matrix);
    d.position.y = 2.3 * k; d.scale.set(1.15 * k, 1.35 * k, 1.15 * k); d.updateMatrix(); crown.setMatrixAt(i, d.matrix); });
  scene.add(trunk, crown); return () => {};
}

/** small courier drones circling on tilted orbits */
export function drones(scene, { count = 6, radius = 30, y = 14, center = [0, 0, 0] } = {}) {
  const list = [];
  for (let i = 0; i < count; i++) { const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 10), new THREE.MeshStandardMaterial({ color: PEARL, metalness: 0.5, roughness: 0.25 })); body.scale.set(1.5, 0.45, 1); g.add(body);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 6, 24), glow(i % 2 ? GOLD : SKYBLUE)); ring.rotation.x = Math.PI / 2; g.add(ring);
    scene.add(g); list.push({ g, r: radius * (0.75 + (i % 3) * 0.2), sp: 0.12 + i * 0.021, ph: i * 2.1, tilt: 0.12 + (i % 4) * 0.05, y: y + (i % 3) * 4 }); }
  return t => { for (const o of list) { const a = t * o.sp + o.ph; o.g.position.set(center[0] + Math.cos(a) * o.r, center[1] + o.y + Math.sin(a * 2) * o.r * o.tilt * 0.3, center[2] + Math.sin(a) * o.r); o.g.rotation.y = -a; } };
}

/** holographic globe: wire sphere, two orbit rings, gold core */
export function holoGlobe(parent, { pos = [0, 4, 0], r = 1.6, color = SKYBLUE } = {}) {
  const g = new THREE.Group(); g.position.set(...pos); parent.add(g);
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(r, 2)), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 })); g.add(wire);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(r * 0.32, 0), glow(GOLD)); g.add(core);
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(r * 1.35, r * 0.02, 6, 80), glow(GOLD, 0.9)), r2 = new THREE.Mesh(new THREE.TorusGeometry(r * 1.6, r * 0.015, 6, 80), glow(color, 0.8)); g.add(r1, r2);
  return t => { wire.rotation.y = t * 0.25; core.rotation.set(t * 0.6, t * 0.8, 0); r1.rotation.set(Math.PI / 2 + Math.sin(t * 0.4) * 0.35, t * 0.3, 0); r2.rotation.set(1.1, -t * 0.22, 0.4); g.position.y = pos[1] + Math.sin(t * 0.8) * 0.15; };
}

/** calm reflecting pool with a thin gold rim. shape: { ring: [inner, outer] } or { rect: [w, d] } */
export function pool(scene, { ring, rect, pos = [0, 0, 0] } = {}) {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x0e2a4c, metalness: 0.2, roughness: 0.1, clearcoat: 1, emissive: 0x0b4a80, emissiveIntensity: 0.35 });
  const geo = ring ? new THREE.RingGeometry(ring[0], ring[1], 96) : new THREE.PlaneGeometry(rect[0], rect[1]);
  const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.set(pos[0], pos[1] + 0.02, pos[2]); scene.add(m);
  if (ring) for (const rr of ring) { const e = new THREE.Mesh(new THREE.RingGeometry(rr - 0.12, rr + 0.12, 96), glow(GOLD, 0.9)); e.rotation.x = -Math.PI / 2; e.position.set(pos[0], pos[1] + 0.04, pos[2]); scene.add(e); }
  else { const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(rect[0], 0.05, rect[1])), new THREE.LineBasicMaterial({ color: GOLD })); e.position.set(pos[0], pos[1] + 0.05, pos[2]); scene.add(e); }
  return () => {};
}

/** slim lamp posts with a glowing gold orb */
export function lamps(scene, spots, h = 3.2) {
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, h, 8), new THREE.MeshStandardMaterial({ color: PEARL, metalness: 0.5, roughness: 0.3 }), spots.length);
  const orb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 12, 10), glow(0xffe6a8), spots.length), d = new THREE.Object3D();
  spots.forEach(([x, z], i) => { d.position.set(x, h / 2, z); d.updateMatrix(); pole.setMatrixAt(i, d.matrix); d.position.y = h + 0.15; d.updateMatrix(); orb.setMatrixAt(i, d.matrix); });
  scene.add(pole, orb); return () => {};
}

/** a few soft clouds drifting high above */
export function clouds(scene, { count = 9, y = 70, spread = 260, seed = 3 } = {}) {
  const r = rng(seed), mat = new THREE.MeshBasicMaterial({ color: 0x8fa6d9, transparent: true, opacity: 0.12, depthWrite: false, fog: false }), list = [];
  for (let i = 0; i < count; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat); m.scale.set(18 + r() * 22, 3 + r() * 3, 9 + r() * 10); m.position.set((r() - 0.5) * spread * 2, y + r() * 30, (r() - 0.5) * spread * 2); scene.add(m); list.push({ m, sp: 0.6 + r() }); }
  return t => { for (const o of list) { o.m.position.x += 0.012 * o.sp; if (o.m.position.x > spread) o.m.position.x = -spread; } };
}
