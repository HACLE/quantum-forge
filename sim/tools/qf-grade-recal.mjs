// Grade recalibration for a parameter set (default v1.5.1: SL 5%, gap 2.5%, pullback ×0.7) with the 1.9.5 exit (all-out TP1).
// Fits on the first 75% of the 1-year archive, judges on the last 25% (unseen). Filled entries only.
// Usage: node --no-warnings tools/qf-grade-recal.mjs [bins|eval] [out.json]
import fs from "node:fs";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";
import { ema } from "../lib/indicators.js";
const PRM = { ...DEFAULT, sl: 0.05, gap: 0.025, pb: 0.7, ...JSON.parse(process.env.QF_PARAMS || "{}") };
const { K, samples, btc } = buildSamples(365);
const bIdx = new Map(btc.map((r, i) => [r[0], i])); const idx = {}; for (const s in K) idx[s] = new Map(K[s].map((r, i) => [r[0], i]));
function regimeAt(T) { const i = bIdx.get(T), c = btc.slice(i - 199, i + 1).map(r => r[4]), last = c[c.length - 1]; const c4 = last / c[c.length - 5] - 1, c24 = last / c[c.length - 25] - 1, up = ema(25, c) > ema(99, c); return c4 < -0.025 || c24 < -0.06 ? "CRASH" : !up && c24 < -0.015 ? "DOWN" : up && c24 > 0.01 ? "UP" : "RANGE"; }
const rc = new Map(); function rankAt(T, sym) { if (!rc.has(T)) { const v = []; for (const s in K) { const i = idx[s].get(T); if (i == null || i < 24) continue; v.push([s, K[s].slice(i - 23, i + 1).reduce((a, x) => a + x[6], 0)]); } rc.set(T, new Map(v.sort((a, b) => b[1] - a[1]).map((x, k) => [x[0], k + 1]))); } return rc.get(T).get(sym) || 999; }
export const rows = samples.map(x => { const L = levels(x.I, PRM), lv = L.pub, isS = L.side === "SHORT";
  const f = { T: x.T, isS, rn: regimeAt(x.T), rr: Math.abs(lv.tps[0] - lv.avg) / Math.abs(lv.avg - lv.sl), dist: Math.abs(lv.entries[0] - x.I.p) / x.I.p,
    pos: (x.I.p - x.I.lowBB) / (x.I.upBB - x.I.lowBB), atrPct: x.I.atrPct, rank: rankAt(x.T, x.s) };
  f.r = simulate(K[x.s], x.i, lv, x.I.atr, { exit: "tp1", sl: "qf", ttl: 24, hold: 72 }); return f; });
const cut = rows[Math.floor(rows.length * .75)].T, train = rows.filter(r => r.T < cut), test = rows.filter(r => r.T >= cut);
const S = rs => { const s = summarize(rs.map(r => r.r)); return { n: s.trades, sig: s.signals, fill: s.fill, wr: s.wr, pf: s.pf, perSig: s.perSignal }; };
const P = x => x == null ? "—" : (x * 100).toFixed(1);
const mode = process.argv[2] || "bins";
if (mode === "bins") {
  const show = (name, f, edges) => { console.log("\n" + name); for (let k = 0; k <= edges.length; k++) { const lo = edges[k - 1] ?? -Infinity, hi = edges[k] ?? Infinity; const a = S(train.filter(r => f(r) >= lo && f(r) < hi)), b = S(test.filter(r => f(r) >= lo && f(r) < hi)); console.log(`  [${lo}, ${hi})`.padEnd(18), "train n", String(a.n).padStart(4), "fill", P(a.fill), "WR", P(a.wr), "| test n", String(b.n).padStart(4), "WR", P(b.wr)); } };
  console.log("ALL train", JSON.stringify(S(train)), "\nALL test", JSON.stringify(S(test)));
  show("R:R TP1", r => r.rr, [0.3, 0.45, 0.6, 0.8, 1.0, 1.3]);
  show("BB position (side-adjusted: 0 = stretched toward entry side)", r => r.isS ? 1 - r.pos : r.pos, [0.2, 0.4, 0.55, 0.7, 0.85]);
  show("E1 distance", r => r.dist, [0.01, 0.015, 0.025, 0.035, 0.05]);
  show("liquidity rank", r => r.rank, [15, 30, 50, 80]);
  show("ATR%", r => r.atrPct, [0.006, 0.01, 0.015, 0.02, 0.03]);
  show("SHORT?", r => r.isS ? 1 : 0, [1]);
}
export { train, test, S, cut };
// live grade (= worker.js 1.9.6 gradeSignal / sim/lib/scan.js gradeOf)
export function liveGrade(r) { const room = r.isS ? 1 - r.pos : r.pos; let s = 0;
  s += r.rr < 0.8 ? 40 : r.rr < 1.0 ? 22 : r.rr < 1.3 ? 12 : 0;
  s += room >= 0.85 ? 30 : room >= 0.7 ? 22 : room >= 0.4 ? 10 : 0;
  s += r.atrPct < 0.01 ? 10 : 0; s += r.isS ? 8 : 0; s += r.dist > 0.05 ? 5 : 0;
  return s >= 70 ? "A" : s >= 39 ? "B" : "C"; }
if (mode === "eval") {   // same JSON shape as qf-grade-compare.mjs ("g3" = live grade), used by nightly.mjs
  // wr = TP1 win rate = TP1 ÷ (TP1 + SL); trades = that n; wait = filled but neither by the 72 h hold; miss = never filled
  const T = rs => { const s = summarize(rs.map(r => r.r)); return { n: s.signals, trades: s.tp1N, wait: s.waitN, miss: s.missN, fill: +(s.fill * 100).toFixed(1), wr: s.tp1 == null ? null : +(s.tp1 * 100).toFixed(1), closeWr: s.wr == null ? null : +(s.wr * 100).toFixed(1), perSig: +(s.perSignal * 100).toFixed(2), pf: s.pf && +s.pf.toFixed(2) }; };
  const out = { g3: {} };
  for (const g of ["A", "B", "C"]) out.g3[g] = { all: T(rows.filter(r => liveGrade(r) === g)), oos: T(test.filter(r => liveGrade(r) === g)) };
  console.log(JSON.stringify(out));
}
