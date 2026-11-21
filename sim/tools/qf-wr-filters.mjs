// WR filter study: which single filters / pairs raise QF win rate on OUT-OF-SAMPLE data?
// 1-year archive, signals as published (ladder exit, 1x, fees). Only FILLED entries count (missed / no-fill excluded).
// Chosen on TRAIN (first 9 months), judged on TEST (last 3 months, never used to choose).
// LOLOS = test WR >= base +3 pt, test n >= 100, train WR also up, and avg return per trade not lower than base.
// Live check: same filters on the shadow ledger (real published signals) where the feature exists.
// Output: data/wr-filters.json. Usage: node --no-warnings tools/qf-wr-filters.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";
import { ema } from "../lib/indicators.js";
import { shadowTrades } from "../lib/recap.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), DATA = path.join(ROOT, "data");
const t0 = Date.now();
const { K, samples, btc } = buildSamples(365);
const bIdx = new Map(btc.map((r, i) => [r[0], i])), idx = {}; for (const s in K) idx[s] = new Map(K[s].map((r, i) => [r[0], i]));
function regimeAt(T) { const i = bIdx.get(T), c = btc.slice(i - 199, i + 1).map(r => r[4]), last = c[c.length - 1]; const c4 = last / c[c.length - 5] - 1, c24 = last / c[c.length - 25] - 1, up = ema(25, c) > ema(99, c); return c4 < -0.025 || c24 < -0.06 ? "CRASH" : !up && c24 < -0.015 ? "DOWN" : up && c24 > 0.01 ? "UP" : "RANGE"; }
const rc = new Map(); function rankAt(T, sym) { if (!rc.has(T)) { const v = []; for (const s in K) { const i = idx[s].get(T); if (i == null || i < 24) continue; v.push([s, K[s].slice(i - 23, i + 1).reduce((a, x) => a + x[6], 0)]); } rc.set(T, new Map(v.sort((a, b) => b[1] - a[1]).map((x, k) => [x[0], k + 1]))); } return rc.get(T).get(sym) || 999; }
// live grade 1.8.3 (same as worker.js gradeSignal)
function g183(x) { const { isS, rr, dist, pos, rank } = x; let s = 0; s += rr < 0.3 ? 35 : rr < 0.45 ? 25 : rr < 0.6 ? 12 : 0; const st = isS ? pos >= .6 : pos <= .4, half = isS ? pos >= .45 : pos <= .55; s += st ? 0 : half ? 12 : 30; s += dist > .05 ? 20 : dist <= .015 ? 14 : 6; s += rank <= 30 ? 15 : rank <= 80 ? 8 : 0; return s >= 70 ? "A" : s >= 45 ? "B" : "C"; }

const V = { exit: "ladder", sl: "qf", ttl: 24, hold: 72 };
const rows = samples.map(x => { const L = levels(x.I, DEFAULT), lv = L.pub, isS = L.side === "SHORT";
  const f = { isS, side: L.side, rn: regimeAt(x.T), btcUp: x.btcUp, rr: Math.abs(lv.tps[0] - lv.avg) / Math.abs(lv.avg - lv.sl), dist: Math.abs(lv.entries[0] - x.I.p) / x.I.p,
    pos: (x.I.p - x.I.lowBB) / (x.I.upBB - x.I.lowBB), atrPct: x.I.atrPct, rank: rankAt(x.T, x.s) }; f.grade = g183(f);
  return { T: x.T, f, r: simulate(K[x.s], x.i, lv, x.I.atr, V) }; });
const cut = rows[Math.floor(rows.length * 0.75)].T;
const S = rs => { const s = summarize(rs.map(r => r.r)); return { n: s.trades, signals: s.signals, wr: s.wr, tp1: s.tp1, avg: s.avg, pf: s.pf }; };
const base = { train: S(rows.filter(r => r.T < cut)), test: S(rows.filter(r => r.T >= cut)) };

const F = {
  "Hanya grade A": f => f.grade === "A", "Grade A atau B": f => f.grade !== "C", "Buang grade C": f => f.grade !== "C",
  "R:R TP1 ≥ 0,3": f => f.rr >= 0.3, "R:R TP1 ≥ 0,5": f => f.rr >= 0.5, "R:R TP1 ≤ 0,45 (TP1 dekat)": f => f.rr <= 0.45,
  "Hanya LONG": f => !f.isS, "Hanya SHORT": f => f.isS,
  "Skip LONG saat BTC UP": f => !(!f.isS && f.rn === "UP"), "Skip SHORT saat BTC UP": f => !(f.isS && f.rn === "UP"),
  "Skip LONG saat BTC DOWN/CRASH": f => !(!f.isS && (f.rn === "DOWN" || f.rn === "CRASH")), "Skip SHORT saat BTC DOWN/CRASH": f => !(f.isS && (f.rn === "DOWN" || f.rn === "CRASH")),
  "Hanya saat BTC RANGE": f => f.rn === "RANGE", "Skip saat BTC CRASH": f => f.rn !== "CRASH",
  "Searah EMA BTC (LONG↔naik, SHORT↔turun)": f => f.isS ? !f.btcUp : f.btcUp,
  "Entry ≤ 1,5% dari harga": f => f.dist <= 0.015, "Entry > 5% dari harga (pullback dalam)": f => f.dist > 0.05,
  "Likuid: top-30 volume": f => f.rank <= 30, "Likuid: top-80 volume": f => f.rank <= 80,
  "ATR 0,6–3%": f => f.atrPct >= 0.006 && f.atrPct <= 0.03,
  "Posisi Bollinger berpihak (LONG bawah / SHORT atas)": f => f.isS ? f.pos >= 0.6 : f.pos <= 0.4,
};
const MIN_TEST = 100, MIN_TRAIN = 300;
const judge = (name, fn) => {
  const tr = S(rows.filter(r => r.T < cut && fn(r.f))), te = S(rows.filter(r => r.T >= cut && fn(r.f)));
  const up = te.wr != null ? te.wr - base.test.wr : null, upTr = tr.wr != null ? tr.wr - base.train.wr : null;
  const verdict = te.n < MIN_TEST || tr.n < MIN_TRAIN ? "N KECIL" : up >= 0.03 && upTr > 0 && te.avg >= base.test.avg ? "LOLOS" : up >= 0.03 && upTr > 0 ? "WR NAIK, PROFIT TURUN" : up > 0 ? "NAIK TIPIS" : "GAGAL";
  return { name, train: tr, test: te, wrUpTest: up, wrUpTrain: upTr, keep: te.signals / Math.max(1, base.test.signals), verdict };
};
const singles = Object.entries(F).map(([k, fn]) => judge(k, fn));
// pairs: top 6 by TRAIN uplift only (no peeking at test), combined two at a time
const top = [...singles].filter(s => s.train.n >= MIN_TRAIN).sort((a, b) => b.wrUpTrain - a.wrUpTrain).slice(0, 6).map(s => s.name);
const pairs = []; for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) pairs.push(judge(top[i] + " + " + top[j], f => F[top[i]](f) && F[top[j]](f)));

// live check on the shadow ledger (real published signals; features available there: side, BTC EMA trend, R:R)
let live = null;
try {
  const sh = JSON.parse(fs.readFileSync(path.join(DATA, "shadow.json"), "utf8")), SR = Array.isArray(sh) ? sh : sh.rows;
  const rrOf = r => { const p = r.side === "SHORT" ? r.short : r; if (!p || !p.entries || !(p.tps || p.targets)) return null; const e = p.entries, avg = e.reduce((a, b) => a + b, 0) / e.length, t1 = (p.tps || p.targets)[0]; return Math.abs(t1 - avg) / Math.abs(avg - p.sl); };
  const T = shadowTrades(SR).map((x, i) => x);
  const byT = new Map(SR.map(r => [r.t + (r.base || r.sym), r]));
  const st = xs => ({ n: xs.length, wr: xs.length ? xs.filter(x => x.win).length / xs.length : null, tp1: (() => { const h = xs.filter(x => x.tp1).length, sl = xs.filter(x => !x.tp1 && /^SL/.test(x.reason || "")).length; return h + sl ? h / (h + sl) : null; })(), avg: xs.length ? xs.reduce((a, x) => a + x.ret, 0) / xs.length : null });
  const tagged = T.map(x => { const r = byT.get(x.t + x.sym); return { ...x, rr: r ? rrOf(r) : null }; });
  live = { all: st(tagged), rows: {
    "Hanya LONG": st(tagged.filter(x => x.side === "LONG")), "Hanya SHORT": st(tagged.filter(x => x.side === "SHORT")),
    "R:R TP1 ≥ 0,3": st(tagged.filter(x => x.rr != null && x.rr >= 0.3)), "R:R TP1 < 0,3": st(tagged.filter(x => x.rr != null && x.rr < 0.3)),
    "Searah EMA BTC": st(tagged.filter(x => x.side === "SHORT" ? !x.btcUp : x.btcUp)) } };
} catch (e) { live = { error: e.message }; }

const out = { at: Date.now(), secs: Math.round((Date.now() - t0) / 1000), cutoff: cut, minTest: MIN_TEST, base, singles: singles.sort((a, b) => (b.wrUpTest ?? -9) - (a.wrUpTest ?? -9)), pairs: pairs.sort((a, b) => (b.wrUpTest ?? -9) - (a.wrUpTest ?? -9)), live,
  note: "WR = trade terisi yang ditutup net ≥ 0 (missed/tidak terisi tidak dihitung). Dipilih di 9 bulan pertama, dinilai di 3 bulan terakhir. Backtest, bukan janji hasil." };
fs.writeFileSync(path.join(DATA, "wr-filters.json"), JSON.stringify(out));
const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%", U = x => x == null ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(1);
console.log(`base test WR ${P(base.test.wr)} n${base.test.n} avg ${P(base.test.avg)} | train WR ${P(base.train.wr)} n${base.train.n} (${out.secs}s)`);
for (const s of [...out.singles, ...out.pairs.slice(0, 8)]) console.log(s.verdict.padEnd(22), U(s.wrUpTest).padStart(6), "pt test", `WR ${P(s.test.wr)} n${s.test.n} avg ${P(s.test.avg)} keep ${P(s.keep)} | train ${U(s.wrUpTrain)}`, s.name);
console.log("LIVE", JSON.stringify(live));
