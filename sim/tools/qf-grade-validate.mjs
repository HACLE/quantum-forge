// Validates worker.js 1.7.0 gradeSignal (A/B/C) on the 1-year archive: win rate / return per grade and per factor.
// Usage: node --no-warnings tools/qf-grade-validate.mjs [days=365]
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";
import { ema } from "../lib/indicators.js";
import fs from "node:fs";

const days = +(process.argv[2] || 365);
const { K, samples, btc } = buildSamples(days);
const bIdx = new Map(btc.map((r, i) => [r[0], i]));
const idx = {}; for (const s in K) idx[s] = new Map(K[s].map((r, i) => [r[0], i]));

function regimeAt(T) {
  const i = bIdx.get(T), c = btc.slice(i - 199, i + 1).map(r => r[4]), last = c[c.length - 1];
  const chg4h = last / c[c.length - 5] - 1, chg24h = last / c[c.length - 25] - 1, up = ema(25, c) > ema(99, c);
  if (chg4h < -0.025 || chg24h < -0.06) return "CRASH";
  if (!up && chg24h < -0.015) return "DOWN";
  if (up && chg24h > 0.01) return "UP";
  return "RANGE";
}
const rankCache = new Map();
function rankAt(T, sym) {
  if (!rankCache.has(T)) {
    const v = [];
    for (const s in K) { const i = idx[s].get(T); if (i == null || i < 24) continue; v.push([s, K[s].slice(i - 23, i + 1).reduce((a, x) => a + x[6], 0)]); }
    rankCache.set(T, new Map(v.sort((a, b) => b[1] - a[1]).map((x, k) => [x[0], k + 1])));
  }
  return rankCache.get(T).get(sym) || 999;
}

// same as worker.js gradeSignal, but returns factor points too
function grade({ side, price, e1, avg, sl, tp1, atrPct, lowBB, upBB, rank, rn }) {
  const isS = side === "SHORT", f = {};
  const regOk = isS ? (rn === "DOWN" || rn === "CRASH" || rn === "RANGE") : (rn === "UP" || rn === "RANGE");
  f.btc = regOk ? (rn === "RANGE" ? 15 : 25) : 0;
  const rr = Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl));
  f.rr = Math.round(Math.min(1, rr / 0.6) * 20);
  const dist = Math.abs(e1 - price) / price;
  f.dist = dist <= 0.015 ? 20 : dist <= 0.03 ? 13 : dist <= 0.05 ? 6 : 0;
  const pos = (price - lowBB) / (upBB - lowBB);
  f.bb = (isS ? pos >= 0.6 : pos <= 0.4) ? 15 : (isS ? pos >= 0.45 : pos <= 0.55) ? 7 : 0;
  f.atr = atrPct >= 0.006 && atrPct <= 0.03 ? 10 : 0;
  f.liq = rank <= 30 ? 10 : rank <= 80 ? 5 : 0;
  const score = Object.values(f).reduce((a, x) => a + x, 0);
  return { score, g: score >= 70 ? "A" : score >= 50 ? "B" : "C", f };
}

// v2 (2026-11-10): grade = chance the trade WINS once filled. Fill chance is reported separately.
// Points follow the 1-year factor table: modest R:R, price not stretched to the band, deeper entry, deep liquidity win more often.
export function gradeV2({ side, price, e1, avg, sl, tp1, lowBB, upBB, rank }) {
  const isS = side === "SHORT", f = {};
  const rr = Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl));
  f.rr = rr < 0.3 ? 35 : rr < 0.45 ? 25 : rr < 0.6 ? 12 : 0;
  const pos = (price - lowBB) / Math.max(1e-12, upBB - lowBB), stretched = isS ? pos >= 0.6 : pos <= 0.4, half = isS ? pos >= 0.45 : pos <= 0.55;
  f.bb = stretched ? 0 : half ? 12 : 30;
  const dist = Math.abs(e1 - price) / price;
  f.dist = dist > 0.05 ? 20 : dist <= 0.015 ? 14 : 6;
  f.liq = rank <= 30 ? 15 : rank <= 80 ? 8 : 0;
  const score = Object.values(f).reduce((a, x) => a + x, 0);
  const fill = dist <= 0.015 ? "TINGGI" : dist <= 0.03 ? "SEDANG" : "RENDAH";
  return { score, g: score >= 70 ? "A" : score >= 45 ? "B" : "C", f, fill };
}

const rows = samples.map(x => {
  const L = levels(x.I, DEFAULT), lv = L.pub;
  const gr = grade({ side: L.side, price: x.I.p, e1: lv.entries[0], avg: lv.avg, sl: lv.sl, tp1: lv.tps[0], atrPct: x.I.atrPct,
    lowBB: x.I.lowBB, upBB: x.I.upBB, rank: rankAt(x.T, x.s), rn: regimeAt(x.T) });
  const g2 = gradeV2({ side: L.side, price: x.I.p, e1: lv.entries[0], avg: lv.avg, sl: lv.sl, tp1: lv.tps[0], lowBB: x.I.lowBB, upBB: x.I.upBB, rank: rankAt(x.T, x.s) });
  return { ...gr, g2: g2.g, fill2: g2.fill, T: x.T, tp1: simulate(K[x.s], x.i, lv, x.I.atr, { exit: "tp1", sl: "qf", ttl: 24, hold: 72 }),
    lad: simulate(K[x.s], x.i, lv, x.I.atr, { exit: "ladder", sl: "qf", ttl: 24, hold: 72 }) };
});
const S = (rs, k) => { const s = summarize(rs.map(r => r[k])); return { n: s.signals, trades: s.trades, fill: +(s.fill * 100).toFixed(1), wr: s.wr == null ? null : +(s.wr * 100).toFixed(1), avg: s.avg == null ? null : +(s.avg * 100).toFixed(2), perSig: s.perSignal == null ? null : +(s.perSignal * 100).toFixed(2), pf: s.pf && +s.pf.toFixed(2) }; };
const group = (f) => { const m = {}; for (const r of rows) (m[f(r)] = m[f(r)] || []).push(r); return m; };
const cut = rows[Math.floor(rows.length * 0.75)].T;
const out = { samples: rows.length, grade: {}, gradeOOS: {}, factors: {} };
for (const [g, rs] of Object.entries(group(r => r.g)).sort()) { out.grade[g] = { tp1: S(rs, "tp1"), ladder: S(rs, "lad") }; out.gradeOOS[g] = S(rs.filter(r => r.T >= cut), "tp1"); }
out.gradeV2 = {}; for (const [g, rs] of Object.entries(group(r => r.g2)).sort()) out.gradeV2[g] = { tp1: S(rs, "tp1"), ladder: S(rs, "lad"), oos: S(rs.filter(r => r.T >= cut), "lad"), oosTp1: S(rs.filter(r => r.T >= cut), "tp1") };
out.fillV2 = Object.fromEntries(Object.entries(group(r => r.fill2)).map(([g, rs]) => [g, S(rs, "lad")]));
for (const k of ["btc", "rr", "dist", "bb", "atr", "liq"])
  out.factors[k] = Object.fromEntries(Object.entries(group(r => r.f[k])).sort((a, b) => a[0] - b[0]).map(([p, rs]) => [p, S(rs, "tp1")]));
out.scoreBuckets = Object.fromEntries(Object.entries(group(r => Math.min(90, Math.floor(r.score / 10) * 10))).map(([p, rs]) => [p, S(rs, "tp1")]));
out.at = Date.now();
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(out));
else console.log(JSON.stringify(out, null, 1));
