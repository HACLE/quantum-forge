// FORGE VISION accuracy check on REAL Bybit 1H candles (sim/data/candles.db). No mock data.
// A) the 600 QF signals Kronos was tested on (data/kronos-bt.jsonl): Kronos vs the 1,000-path replay —
//    direction at +24h (median vs real) and calibration (is the real +24h close inside p10-p90? should be ~80%).
// B) false-break and liquidity-hunt (stop-sweep) detectors with FIXED rules (no tuning), every coin every 6h for a year;
//    hit = price reverses (lower after an upside fake-out / sweep, higher after a downside one) at +12h and +24h,
//    compared with the base rate of the same move on all samples. First 75% = in-sample, last 25% = out-of-sample.
// Usage: node --no-warnings tools/vision-check.mjs [out.json]
import fs from "node:fs";
import { openDb, loadAll } from "../lib/candles.js";
import { rng } from "../lib/qfsim.js";

const H = 3600000, K = loadAll(openDb(), Date.now() - 400 * 24 * H);
const idx = {}; for (const s in K) idx[s] = new Map(K[s].map((r, i) => [r[0], i]));
const out = {};

/* ---------- A: Kronos vs replay on the 600-signal set ---------- */
function replayClose24(rows, i, n, seed) {      // same block bootstrap as vision_server.replay (block 6h, last 30 days), closes only
  const a = rows.slice(Math.max(0, i - 720), i + 1), r = [];
  for (let k = 1; k < a.length; k++) r.push(a[k][4] / a[k - 1][4]);
  const rand = rng(seed), endV = [];
  for (let p = 0; p < n; p++) { let v = a[a.length - 1][4], h = 0; while (h < 24) { const st = Math.floor(rand() * (r.length - 6)); for (let j = 0; j < 6 && h < 24; j++, h++) v *= r[st + j]; } endV.push(v); }
  return endV.sort((x, y) => x - y);
}
const kb = fs.readFileSync("data/kronos-bt.jsonl", "utf8").trim().split("\n").map(l => JSON.parse(l));
const A = { n: 0, kronosDir: 0, kronosCover: 0, replayDir: 0, replayCover: 0, replayWide: 0, skipped: 0 };
for (const r of kb) {
  const rows = K[r.sym], i = rows && idx[r.sym].get(r.t);
  if (i == null || i < 720 || i + 24 >= rows.length || r.k.dirOk24 == null) { A.skipped++; continue; }
  const last = rows[i][4], real = rows[i + 24][4], e = replayClose24(rows, i, 1000, r.t / H);
  const p10 = e[100], p50 = e[500], p90 = e[900];
  A.n++; A.kronosDir += r.k.dirOk24 ? 1 : 0; A.kronosCover += r.k.cover24 ? 1 : 0;
  A.replayDir += ((p50 > last) === (real > last)) ? 1 : 0; A.replayCover += (p10 <= real && real <= p90) ? 1 : 0; A.replayWide += (p90 - p10) / last;
}
out.signals600 = { n: A.n, skipped: A.skipped, kronosDir24: A.kronosDir / A.n, kronosCover24: A.kronosCover / A.n, replayDir24: A.replayDir / A.n, replayCover24: A.replayCover / A.n, replayBandWidth: A.replayWide / A.n,
  from: new Date(Math.min(...kb.map(r => r.t))).toISOString().slice(0, 10), to: new Date(Math.max(...kb.map(r => r.t))).toISOString().slice(0, 10) };

/* ---------- B: false break + liquidity hunt ---------- */
function atr(rows, i, n = 14) { let s = 0; for (let k = i - n + 1; k <= i; k++) s += Math.max(rows[k][2] - rows[k][3], Math.abs(rows[k][2] - rows[k - 1][4]), Math.abs(rows[k][3] - rows[k - 1][4])); return s / n; }
export function detect(rows, i) {                // rows = [t,o,h,l,c,v,q], i = last CLOSED candle
  const c = rows[i], prev = rows.slice(i - 48, i), prevHi = Math.max(...prev.map(r => r[2])), prevLo = Math.min(...prev.map(r => r[3]));
  const hi24 = Math.max(...prev.slice(-24).map(r => r[2])), lo24 = Math.min(...prev.slice(-24).map(r => r[3]));
  const a = atr(rows, i), vAvg = prev.slice(-24).reduce((s, r) => s + (r[6] || r[5] * r[4]), 0) / 24, vNow = c[6] || c[5] * c[4], range = c[2] - c[3] || 1e-12;
  const ev = [];
  // false break: candle pokes beyond the 48h extreme but CLOSES back inside, rejection wick >= 50% of the candle
  if (c[2] > prevHi && c[4] < prevHi && (c[2] - Math.max(c[1], c[4])) / range >= 0.5) ev.push({ type: "falseBreakUp", dir: -1, level: prevHi });
  if (c[3] < prevLo && c[4] > prevLo && (Math.min(c[1], c[4]) - c[3]) / range >= 0.5) ev.push({ type: "falseBreakDown", dir: 1, level: prevLo });
  // liquidity hunt (stop sweep): wick runs >= 0.25 ATR past the 24h extreme, closes back inside, volume >= 2x the 24h average
  if (c[2] > hi24 + 0.25 * a && c[4] < hi24 && vNow >= 2 * vAvg) ev.push({ type: "sweepHigh", dir: -1, level: hi24 });
  if (c[3] < lo24 - 0.25 * a && c[4] > lo24 && vNow >= 2 * vAvg) ev.push({ type: "sweepLow", dir: 1, level: lo24 });
  return ev;
}
const samples = [], btc = K.BTCUSDT;
for (let bi = 60; bi < btc.length - 25; bi += 6) {
  const T = btc[bi][0];
  for (const s in K) { const i = idx[s].get(T); if (i == null || i < 60 || i + 24 >= K[s].length) continue;
    const rows = K[s], c0 = rows[i][4], r12 = rows[i + 12][4] / c0 - 1, r24 = rows[i + 24][4] / c0 - 1;
    samples.push({ T, s, r12, r24, ev: detect(rows, i) }); }
}
const cut = samples[Math.floor(samples.length * 0.75)].T;
const evalSet = (rs, label) => {
  const base = { up12: rs.filter(x => x.r12 > 0).length / rs.length, up24: rs.filter(x => x.r24 > 0).length / rs.length };
  const res = { n: rs.length, base };
  for (const type of ["falseBreakUp", "falseBreakDown", "sweepHigh", "sweepLow"]) {
    const hit = rs.filter(x => x.ev.some(e => e.type === type)), dir = type.endsWith("Up") || type === "sweepHigh" ? -1 : 1;
    const ok12 = hit.filter(x => x.r12 * dir > 0).length, ok24 = hit.filter(x => x.r24 * dir > 0).length;
    const baseRate = dir > 0 ? base.up24 : 1 - base.up24, wr = hit.length ? ok24 / hit.length : null;
    const se = hit.length ? Math.sqrt(baseRate * (1 - baseRate) / hit.length) : null;
    res[type] = { n: hit.length, hit12: hit.length ? ok12 / hit.length : null, hit24: wr, base24: baseRate, z: se ? (wr - baseRate) / se : null,
      avgRet24InDir: hit.length ? hit.reduce((a, x) => a + x.r24 * dir, 0) / hit.length : null };
  }
  return res;
};
out.detectors = { samples: samples.length, coins: Object.keys(K).length, cutoff: new Date(cut).toISOString().slice(0, 10),
  inSample: evalSet(samples.filter(x => x.T < cut)), outOfSample: evalSet(samples.filter(x => x.T >= cut)) };
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
