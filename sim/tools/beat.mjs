// Original 60 s background beat (no samples, no licensing): 120 BPM, A minor, Am-F-C-G.
//   node tools/beat.mjs [out.wav]   default reels/music/beat.wav
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = process.argv[2] || path.join(ROOT, "reels", "music", "beat.wav");
const SR = 44100, BPM = 120, DUR = 60, N = SR * DUR, beat = 60 / BPM, bar = beat * 4;
const L = new Float32Array(N), R = new Float32Array(N);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const hz = m => 440 * 2 ** ((m - 69) / 12);
const add = (t0, len, fn, gl = 1, gr = gl) => { const a = Math.floor(t0 * SR), n = Math.floor(len * SR);
  const e = Math.floor(0.006 * SR);   // 6 ms fade at both ends: hard note cut-offs were audible clicks
  for (let i = 0; i < n && a + i < N; i++) { const v = fn(i / SR) * Math.min(1, i / e, (n - i) / e); L[a + i] += v * gl; R[a + i] += v * gr; } };

const kick = t => Math.sin(2 * Math.PI * (45 * t + 90 * (1 - Math.exp(-t * 28)) / 28)) * Math.exp(-t * 7) * 0.9;
// no white noise (it read as "kresek"): hat = inharmonic metallic sines, snare = tone + smoothed noise
const HAT = [3140, 4370, 5210, 6430, 7590, 8810];
const hat = t => HAT.reduce((a, f) => a + Math.sign(Math.sin(2 * Math.PI * f * t)), 0) / 6 * Math.exp(-t * 120) * 0.035;
let sn = 0; const clap = t => { if (t === 0) sn = 0; sn += (rnd() - sn) * 0.18; return (Math.sin(2 * Math.PI * 185 * t) * 0.6 + sn * 0.9) * Math.exp(-t * 26) * 0.3; };
const sub = f => t => Math.sin(2 * Math.PI * f * t) * Math.min(1, t * 80) * Math.exp(-t * 1.2) * 0.38;
const pluck = f => t => { let s = 0; for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * f * h * t) / h; return s * Math.exp(-t * 5) * 0.07; };
const pad = f => t => (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 1.003 * t)) * 0.035;

const CH = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];   // Am F C G
const ARP = [0, 1, 2, 1, 2, 0, 1, 2];
const BARS = DUR / bar;
for (let b = 0; b < BARS; b++) {
  const t = b * bar, ch = CH[b % 4], intro = b < 2, drop = b >= 2 && b < BARS - 1;
  ch.forEach(m => add(t, bar, pad(hz(m)), 0.8, 0.8));                       // soft pad, whole song
  for (let s = 0; s < 8; s++) add(t + s * beat / 2, beat, pluck(hz(ch[ARP[s]] + 12)), s % 2 ? 0.6 : 1, s % 2 ? 1 : 0.6);   // stereo arp
  for (let s = 0; s < (intro ? 8 : 16); s++) add(t + s * beat / (intro ? 2 : 4), 0.05, hat, s % 4 === 2 ? 1.1 : 0.7, s % 4 === 2 ? 0.7 : 1.1);
  if (!drop) continue;
  [0, 1.5, 2].forEach(k => add(t + k * beat, 0.6, kick));                   // kick 1, and-of-2, 3
  if (b % 4 === 3) add(t + 3.5 * beat, 0.6, kick);
  [1, 3].forEach(k => add(t + k * beat, 0.25, clap));
  add(t, bar, sub(hz(ch[0] - 24)));
}
// master: fade in/out, soft clip, 16-bit stereo WAV
let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
const buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  const t = i / SR, g = Math.min(1, t / 0.5, (DUR - t) / 2) / pk * 1.3;
  buf.writeInt16LE(Math.round(Math.tanh(L[i] * g) * 30000), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * g) * 30000), 46 + i * 4);
}
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, buf);
console.log("beat ->", out);
