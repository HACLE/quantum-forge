// Validate arena-journal recommendations on QF published-signal backtest (train 9m / test 3m, per side).
// Metric: TP1 WR = TP1 ÷ (TP1+SL); waiting/miss excluded. Pass = test tp1N>=100, Wilson LB (z=2.8, ~Bonferroni 40 tests) > base test TP1,
// train TP1 also up, profit per signal (incl. no-fill) test >= base. Output data/lab-recs.json. Backtest, bukan jaminan.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { buildSamples } from "../lib/replay.js"; import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js"; import { rsi } from "../lib/indicators.js";
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { K, samples } = buildSamples(365);
const V = { exit: "ladder", sl: "qf", ttl: 24, hold: 72 }, P1 = { ...DEFAULT, legs: 1 };
const rows = samples.map(x => { const L = levels(x.I, DEFAULT), isS = L.side === "SHORT", c = K[x.s].slice(Math.max(0, x.i - 120), x.i + 1).map(r => r[4]);
  return { T: x.T, isS, f: { rsi: rsi(14, c), atr: x.I.atrPct, nearHi: x.I.p >= x.I.high48 * 0.98, nearLo: x.I.p <= x.I.low48 * 1.02 },
    r: simulate(K[x.s], x.i, L.pub, x.I.atr, V), r1: simulate(K[x.s], x.i, levels(x.I, P1).pub, x.I.atr, V) }; });
const cut = rows[Math.floor(rows.length * 0.75)].T, z = 2.8;
const wil = (p, n) => { if (!n) return null; const d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return (c - m) / d; };
const S = (rs, k = "r") => { const s = summarize(rs.map(r => r[k])); return { sig: s.signals, fill: s.fill, tp1: s.tp1, n: s.tp1N, lb: wil(s.tp1, s.tp1N), perSig: s.perSignal }; };
const F = { "Dekat high 48j (≤2%)": f => f.nearHi, "Dekat low 48j (≤2%)": f => f.nearLo, "ATR 0,3–1,6%": f => f.atr >= .003 && f.atr <= .016, "ATR 0,8–3%": f => f.atr >= .008 && f.atr <= .03,
  "Buang RSI<50": f => !(f.rsi < 50), "Buang RSI 30–50": f => !(f.rsi >= 30 && f.rsi < 50), "Buang RSI<38": f => !(f.rsi < 38),
  "Buang RSI>50": f => !(f.rsi > 50), "Buang RSI>62": f => !(f.rsi > 62) };
const out = { at: Date.now(), cut, z, sides: {} };
for (const side of ["LONG", "SHORT"]) { const R = rows.filter(r => r.isS === (side === "SHORT")), tr = R.filter(r => r.T < cut), te = R.filter(r => r.T >= cut);
  const base = { train: S(tr), test: S(te) }, res = [];
  res.push({ name: "Hanya E1 (1 entry, tanpa E2/E3)", train: S(tr, "r1"), test: S(te, "r1") });
  for (const [k, fn] of Object.entries(F)) res.push({ name: k, train: S(tr.filter(r => fn(r.f))), test: S(te.filter(r => fn(r.f))) });
  for (const x of res) x.verdict = x.test.n < 100 ? "N KECIL" : x.test.lb > base.test.tp1 && x.train.tp1 > base.train.tp1 && x.test.perSig >= base.test.perSig ? "LOLOS" : x.test.tp1 > base.test.tp1 ? "naik, belum signifikan/profit" : "GAGAL";
  out.sides[side] = { base, res }; }
// shadow (published cards): fill rate + live check where ctx exists
const sh = JSON.parse(fs.readFileSync(path.join(ROOT, "data/shadow.json"), "utf8")), SR = Array.isArray(sh) ? sh : sh.rows;
const done = SR.filter(r => r.ladder && r.ladder.done), fl = done.filter(r => r.ladder.legs > 0);
out.shadow = { done: done.length, filled: fl.length, fill: fl.length / done.length, e1only: fl.filter(r => r.ladder.legs === 1).length,
  tp1ByLegs: [1, 2, 3].map(l => { const q = fl.filter(r => r.ladder.legs === l), h = q.filter(r => r.ladder.tpHit >= 1).length, s = q.filter(r => !(r.ladder.tpHit >= 1) && /^SL/.test(r.ladder.reason || "")).length; return { legs: l, n: h + s, tp1: h + s ? h / (h + s) : null }; }) };
fs.writeFileSync(path.join(ROOT, "data/lab-recs.json"), JSON.stringify(out));
const p = v => v == null ? "—" : (v * 100).toFixed(1);
for (const [sd, o] of Object.entries(out.sides)) { console.log(`\n${sd} base test TP1 ${p(o.base.test.tp1)} n${o.base.test.n} fill ${p(o.base.test.fill)} perSig ${p(o.base.test.perSig)} | train ${p(o.base.train.tp1)}`);
  for (const x of o.res) console.log(x.verdict.padEnd(30), `test TP1 ${p(x.test.tp1)} LB ${p(x.test.lb)} n${x.test.n} fill ${p(x.test.fill)} perSig ${p(x.test.perSig)} | train ${p(x.train.tp1)} n${x.train.n}`, x.name); }
console.log("\nSHADOW", JSON.stringify(out.shadow));
