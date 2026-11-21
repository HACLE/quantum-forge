// Rolling 7-day QF accuracy monitor (lab only, no Telegram, never touches worker.js).
// Live = shadow ledger (what the QF card published, 1x paper, all-out at TP1): TP1 ÷ (TP1 + SL before TP1), per side and grade.
// Baseline = 1-year backtest of the live v1.5.1 settings on the local archive (recomputed at most once a day).
// ALERT when the 7-day Wilson UPPER bound is below the baseline: then live is statistically worse, not just noise.
// Output: data/lab/accuracy.json (latest) + data/lab/accuracy-history.jsonl (one line per run, for the /lab chart).
// Usage: nice -n 10 node --no-warnings tools/qf-accuracy-monitor.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { wilson, labSamples, runCfg, LIVE } from "../lib/qflab.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), LAB = path.join(ROOT, "data", "lab"), D = 86400000;
fs.mkdirSync(LAB, { recursive: true });
const read = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { return null; } };

// ---- baseline (cached a day) ----
let base = read(path.join(LAB, "baseline.json"));
if (!base || Date.now() - base.at > D) {
  const { K, samples } = labSamples(365, 0.7);
  const b = side => { const s = runCfg(K, samples, { side, gate: "pub", ...LIVE, exit: "tp1" }); return { tp1: s.tp1, n: s.tp1N, lo: s.tp1Lo, hi: s.tp1Hi, fill: s.fill }; };
  base = { at: Date.now(), days: 365, LONG: b("long"), SHORT: b("short") };
  base.ALL = { tp1: (base.LONG.tp1 * base.LONG.n + base.SHORT.tp1 * base.SHORT.n) / (base.LONG.n + base.SHORT.n), n: base.LONG.n + base.SHORT.n };
  fs.writeFileSync(path.join(LAB, "baseline.json"), JSON.stringify(base));
}

// ---- live 7 days from the shadow ledger ----
const rows = read(path.join(ROOT, "data", "shadow.json")) || [], since = Date.now() - 7 * D;
const legOf = r => (r.side === "SHORT" ? r.short : r)?.tp1;
const res = [];
for (const r of rows) {
  if (r.t < since || !r.side) continue; const x = legOf(r); if (!x || !x.done) continue;
  const hit = x.tpHit >= 1, sl = !hit && /^SL/.test(x.reason || "");
  if (hit || sl) res.push({ side: r.side, grade: r.grade || "?", hit, t: r.t, reg: r.regime });
  else if (/MISSED|EXPIRED/.test(x.reason || "")) res.push({ side: r.side, grade: r.grade || "?", miss: true, t: r.t });
}
const grp = (xs, baseTp1) => { const d = xs.filter(x => !x.miss), w = d.filter(x => x.hit).length, W = wilson(w, d.length);
  return { n: d.length, wins: w, tp1: W.p, lo: W.lo, hi: W.hi, missed: xs.filter(x => x.miss).length, base: baseTp1 ?? null,
    status: d.length < 20 ? "n kecil" : baseTp1 != null && W.hi < baseTp1 ? "ALERT" : baseTp1 != null && W.lo > baseTp1 ? "di atas baseline" : "normal" }; };
const out = { at: Date.now(), window: "7 hari", baseline: base, all: grp(res, base.ALL.tp1), side: {}, grade: {} };
for (const s of ["LONG", "SHORT"]) out.side[s] = grp(res.filter(x => x.side === s), base[s].tp1);
for (const g of [...new Set(res.map(x => x.grade))].sort()) out.grade[g] = grp(res.filter(x => x.grade === g), base.ALL.tp1);
out.alerts = [["Semua", out.all], ...Object.entries(out.side), ...Object.entries(out.grade).map(([g, v]) => ["Grade " + g, v])]
  .filter(([, v]) => v.status === "ALERT").map(([k, v]) => `${k}: TP1 7 hari ${(v.tp1 * 100).toFixed(1)}% (n ${v.n}, batas atas ${(v.hi * 100).toFixed(1)}%) di bawah baseline backtest ${(v.base * 100).toFixed(1)}%`);
fs.writeFileSync(path.join(LAB, "accuracy.json"), JSON.stringify(out));
fs.appendFileSync(path.join(LAB, "accuracy-history.jsonl"), JSON.stringify({ t: out.at, all: [out.all.tp1, out.all.n], LONG: [out.side.LONG.tp1, out.side.LONG.n], SHORT: [out.side.SHORT.tp1, out.side.SHORT.n], base: base.ALL.tp1, alerts: out.alerts.length }) + "\n");
const pc = x => x == null ? "—" : (x * 100).toFixed(1) + "%";
console.log(`${new Date().toISOString()} 7d TP1 semua ${pc(out.all.tp1)} n ${out.all.n} [${pc(out.all.lo)}–${pc(out.all.hi)}] vs baseline ${pc(base.ALL.tp1)} · LONG ${pc(out.side.LONG.tp1)} n ${out.side.LONG.n} · SHORT ${pc(out.side.SHORT.tp1)} n ${out.side.SHORT.n}`);
for (const a of out.alerts) console.log("ALERT " + a);

// hourly: refresh forward A/B + funding and the weekly digest (cheap, reads ledgers only)
try { await import("./qf-forward.mjs"); await import("./qf-digest.mjs"); } catch (e) { console.log("forward/digest gagal: " + e.message); }
