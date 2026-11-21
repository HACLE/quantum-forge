// Meta-label dataset: every QF signal on the 1-year archive + features known at signal time + outcome (TP1 exit, same sim as qf-grade-compare).
// Output: data/lab/metalabel.csv → read by tools/qf-metalabel.py. Usage: node --no-warnings tools/qf-metalabel-export.mjs [days=365]
import fs from "node:fs";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, DEFAULT } from "../lib/qfsim.js";
import { ema } from "../lib/indicators.js";

const { K, samples, btc } = buildSamples(parseInt(process.argv[2] || "365", 10));
const bIdx = new Map(btc.map((r, i) => [r[0], i])); const idx = {}; for (const s in K) idx[s] = new Map(K[s].map((r, i) => [r[0], i]));
const REG = { UP: 0, RANGE: 1, DOWN: 2, CRASH: 3 };
// same regime / rank / grade 1.8.3 definitions as tools/qf-grade-compare.mjs
function btcAt(T) { const i = bIdx.get(T), c = btc.slice(i - 199, i + 1).map(r => r[4]), last = c[c.length - 1]; const c4 = last / c[c.length - 5] - 1, c24 = last / c[c.length - 25] - 1, up = ema(25, c) > ema(99, c);
  return { c4, c24, rn: c4 < -0.025 || c24 < -0.06 ? "CRASH" : !up && c24 < -0.015 ? "DOWN" : up && c24 > 0.01 ? "UP" : "RANGE" }; }
const rc = new Map(); function rankAt(T, sym) { if (!rc.has(T)) { const v = []; for (const s in K) { const i = idx[s].get(T); if (i == null || i < 24) continue; v.push([s, K[s].slice(i - 23, i + 1).reduce((a, x) => a + x[6], 0)]); } rc.set(T, new Map(v.sort((a, b) => b[1] - a[1]).map((x, k) => [x[0], k + 1]))); } return rc.get(T).get(sym) || 999; }
function g183(isS, rr, dist, pos, rank) { let s = 0; s += rr < 0.3 ? 35 : rr < 0.45 ? 25 : rr < 0.6 ? 12 : 0; const st = isS ? pos >= .6 : pos <= .4, half = isS ? pos >= .45 : pos <= .55; s += st ? 0 : half ? 12 : 30; s += dist > .05 ? 20 : dist <= .015 ? 14 : 6; s += rank <= 30 ? 15 : rank <= 80 ? 8 : 0; return s; }

const cols = ["T", "sym", "isS", "reg", "btc4", "btc24", "rr", "dist", "pos", "atrPct", "rank", "emaGap", "pos24", "hour", "g183", "filled", "ret"];
const out = [cols.join(",")];
for (const x of samples) {
  if (bIdx.get(x.T) == null || bIdx.get(x.T) < 199) continue;
  const L = levels(x.I, DEFAULT), lv = L.pub, isS = L.side === "SHORT", I = x.I, b = btcAt(x.T);
  const rr = Math.abs(lv.tps[0] - lv.avg) / Math.abs(lv.avg - lv.sl), dist = Math.abs(lv.entries[0] - I.p) / I.p, pos = (I.p - I.lowBB) / (I.upBB - I.lowBB), rank = rankAt(x.T, x.s);
  const r = simulate(K[x.s], x.i, lv, I.atr, { exit: "tp1", sl: "qf", ttl: 24, hold: 72 });
  out.push([x.T, x.s, +isS, REG[b.rn], b.c4, b.c24, rr, dist, pos, I.atrPct, rank, I.ema25 / I.ema99 - 1, (I.p - I.l24) / ((I.h24 - I.l24) || 1),
    new Date(x.T).getUTCHours(), g183(isS, rr, dist, pos, rank), +!!r.filled, r.filled ? r.ret : 0].map(v => typeof v === "number" ? +v.toFixed(6) : v).join(","));
}
fs.mkdirSync("data/lab", { recursive: true });
fs.writeFileSync("data/lab/metalabel.csv", out.join("\n") + "\n");
console.log(`metalabel.csv: ${out.length - 1} signals`);
