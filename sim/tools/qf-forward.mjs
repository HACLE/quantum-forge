// Forward (live, paper) evidence for lab proposals + SHORT funding-rate research. Lab only, never touches worker.js.
//  A/B     : every live signal is also paper-traded with each PROPOSED setting (lib/shadow.js abFor); compared on the SAME signals
//            with the live setting (all-out at TP1). Verdict needs n >= 30 and the proposal's Wilson lower bound above live.
//  Funding : SHORT legs (lab mirror, every signal) bucketed by the coin's funding rate at signal time (recorded since 2026-11-15).
// Reads data/shadow.json + data/shadow-wide.json. Output: data/lab/ab.json, data/lab/funding.json.
// Usage: nice -n 10 node --no-warnings tools/qf-forward.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { wilson } from "../lib/qflab.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), LAB = path.join(ROOT, "data", "lab");
const read = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "data", f), "utf8")); } catch (_) { return []; } };
const rows = [...read("shadow.json").map(r => ({ ...r, src: "publik" })), ...read("shadow-wide.json").map(r => ({ ...r, src: "top20" }))];
const out1 = x => !x || !x.done ? null : x.tpHit >= 1 ? "TP1" : /^SL/.test(x.reason || "") ? "SL" : /MISSED|EXPIRED/.test(x.reason || "") ? "MISS" : "TIME";
const agg = xs => {  
  const res = xs.map(o => typeof o === "string" ? { res: o } : o), dec = res.filter(o => o.res === "TP1" || o.res === "SL"), w = dec.filter(o => o.res === "TP1").length, W = wilson(w, dec.length);
  const f = res.filter(o => o.ret != null);
  return { signals: res.length, n: dec.length, tp1: W.p, lo: W.lo, hi: W.hi, fill: res.length ? res.filter(o => o.res !== "MISS").length / res.length : null, avg: f.length ? f.reduce((a, o) => a + o.ret, 0) / f.length : null }; };
const pc = x => x == null ? "—" : (x * 100).toFixed(1) + "%";

// ---- A/B ----
const P = {};
for (const r of rows) for (const b of r.ab || []) {
  const pr = out1(b.tp1), base = b.side === "SHORT" ? r.short && r.short.tp1 : r.tp1, br = out1(base);
  if (!pr || !br) continue;                                                  // compare only when BOTH legs are finished
  const k = P[b.id] || (P[b.id] = { id: b.id, label: b.label, side: b.side, prop: [], live: [], since: r.t, src: {} });
  k.prop.push({ res: pr, ret: b.tp1.ret ?? null }); k.live.push({ res: br, ret: base.ret ?? null }); k.src[r.src] = (k.src[r.src] || 0) + 1; k.since = Math.min(k.since, r.t);
}
const ab = Object.values(P).map(k => { const p = agg(k.prop), l = agg(k.live);
  const verdict = p.n < 30 ? "kumpulkan data" : p.lo > (l.tp1 ?? 1) && (p.avg ?? -1) >= (l.avg ?? 0) ? "LEBIH BAIK (bukti maju)" : p.hi < (l.tp1 ?? 0) ? "LEBIH BURUK" : "belum beda nyata";
  return { id: k.id, label: k.label, side: k.side, since: k.since, src: k.src, prop: p, live: l, verdict }; }).sort((a, b) => b.prop.n - a.prop.n);
const pending = rows.filter(r => r.ab && !r.done).reduce((a, r) => a + r.ab.length, 0);
fs.mkdirSync(LAB, { recursive: true });
fs.writeFileSync(path.join(LAB, "ab.json"), JSON.stringify({ at: Date.now(), pending, rows: ab,
  note: "Uji maju (paper, data live) di sinyal yang sama: setting usulan vs setting live, exit semua di TP1. Butuh n ≥ 30 sebelum ada kesimpulan. Bukan jaminan." }));

// ---- funding (SHORT) ----
const B = [["< 0", f => f < 0], ["0 – 0.01%", f => f >= 0 && f < 0.0001], ["0.01 – 0.03%", f => f >= 0.0001 && f < 0.0003], ["≥ 0.03%", f => f >= 0.0003]];
const sh = rows.filter(r => r.short && r.ctx && r.ctx.funding != null).map(r => ({ f: r.ctx.funding, pub: r.side === "SHORT", res: out1(r.short.tp1), ret: r.short.tp1.ret ?? null })).filter(o => o.res);
const bucket = xs => B.map(([name, fn]) => ({ name, ...agg(xs.filter(o => fn(o.f))) }));
const fund = { at: Date.now(), signals: sh.length, all: agg(sh), buckets: bucket(sh), pubOnly: { all: agg(sh.filter(o => o.pub)), buckets: bucket(sh.filter(o => o.pub)) },
  ready: B.every((_, i) => bucket(sh)[i].n >= 30),
  note: "SHORT (cermin lab untuk setiap sinyal + sinyal SHORT publik). Funding per 8 jam saat sinyal muncul, dicatat sejak 15 Nov 2026. Kesimpulan baru valid bila tiap kelompok n ≥ 30." };
fs.writeFileSync(path.join(LAB, "funding.json"), JSON.stringify(fund));
// ---- news risk gate (recorded since 2026-11-15): published leg, gate pass vs blocked ----
const pubLeg = r => r.side === "SHORT" ? r.short && r.short.tp1 : r.tp1;
const gx = rows.filter(r => r.gate).map(r => ({ g: r.gate, res: out1(pubLeg(r)), ret: (pubLeg(r) || {}).ret ?? null })).filter(o => o.res);
const pass = agg(gx.filter(o => !o.g.block)), blk = agg(gx.filter(o => o.g.block));
const gate = { at: Date.now(), signals: gx.length, pass, blocked: blk, coin: agg(gx.filter(o => o.g.coin)), macro: agg(gx.filter(o => o.g.macro)), all: agg(gx),
  recent: rows.filter(r => r.gate && r.gate.block).slice(-8).reverse().map(r => ({ t: r.t, base: r.base, side: r.side, why: r.gate.macro ? "makro: " + r.gate.macro : r.gate.coin, res: out1(pubLeg(r)) })),
  verdict: pass.n < 100 || blk.n < 10 ? "kumpulkan data" : pass.lo > (blk.tp1 ?? 1) ? "GATE MEMBANTU (signifikan)" : "belum beda nyata",
  note: "Setiap sinyal publik tetap di-paper-trade; kolom ini membandingkan TP1 vs SL sinyal yang LOLOS gate berita dengan yang DIBLOK (berita negatif koin 24 jam atau delisting exchange 72 jam, atau ±30 menit event makro USD high-impact). Badge kartu baru diusulkan kalau Wilson bawah 'lolos' > TP1 'diblok' dengan n ≥ 100. Bukan jaminan." };
fs.writeFileSync(path.join(LAB, "newsgate.json"), JSON.stringify(gate));
console.log(`News gate: lolos TP1 ${pc(pass.tp1)} n ${pass.n} vs diblok ${pc(blk.tp1)} n ${blk.n} → ${gate.verdict}`);
console.log(`A/B: ${ab.length} usulan, ${pending} leg masih berjalan`); for (const a of ab) console.log(` - ${a.label}: usulan TP1 ${pc(a.prop.tp1)} n ${a.prop.n} vs live ${pc(a.live.tp1)} → ${a.verdict}`);
console.log(`Funding SHORT: ${sh.length} sinyal selesai` + (fund.ready ? "" : " (data belum cukup)"));
