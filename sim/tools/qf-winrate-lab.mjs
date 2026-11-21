// Win-rate lab: tests 7 ideas against the live QF v1.5.0 formula, one at a time.
// Backtest ideas use the 1-year archive (train = first 9 months, test = last 3 months, never used to choose).
// Funding / hour also use the agents' live journal; Kronos uses the saved Kronos replay (data/kronos-bt.jsonl).
// An idea "LOLOS" only if it beats the live formula on the TEST window on win rate AND return per signal.
// Output: data/winrate-lab.json (shown in the LAB). Usage: node --no-warnings tools/qf-winrate-lab.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = path.join(ROOT, "data");
const t0 = Date.now();
const { K, samples } = buildSamples(365);
const cut = samples[Math.floor(samples.length * 0.75)].T;
const V = { exit: "ladder", sl: "qf", ttl: 24, hold: 72 };
const hourWib = T => (new Date(T).getUTCHours() + 7) % 24;
const rrOf = lv => Math.abs(lv.tps[0] - lv.avg) / Math.max(1e-12, Math.abs(lv.avg - lv.sl));

// limit order waits for a 1H candle that touches entry 1 and CLOSES back on the right side (reversal confirmation),
// then buys the whole size at that close. Same SL/TP as the card. (Archive is 1H, so this stands in for the 15m idea.)
function simConfirm(rows, t, lv, v) {
  const D = lv.dir, e1 = lv.entries[0], end = Math.min(rows.length, t + 1 + v.hold);
  for (let i = t + 1; i < end && i - t <= v.ttl; i++) {
    const [, , H, L, C] = rows[i];
    const touched = D > 0 ? L <= e1 : H >= e1;
    if (D > 0 ? H >= lv.tps[2] && L > e1 : L <= lv.tps[2] && H < e1) return { filled: false };
    if (!touched) continue;
    if (D > 0 ? L <= lv.sl : H >= lv.sl) return { filled: true, net: -(Math.abs(e1 - lv.sl) / e1) - 0.00075, ret: -(Math.abs(e1 - lv.sl) / e1) - 0.00075, tpHit: 0, legs: 3, slHit: true };
    const ok = D > 0 ? C > e1 : C < e1;
    if (!ok) continue;
    if (D > 0 ? C >= lv.tps[0] : C <= lv.tps[0]) continue;   // already ran to TP1, no edge left
    const one = { dir: D, entries: [C], avg: C, sl: lv.sl, tps: lv.tps };
    const r = simulate(rows, i, one, 0, { ...v, ttl: 1 });
    return r.filled ? { ...r, legs: 3 } : { filled: false };
  }
  return { filled: false };
}

function run(name, pick) {
  const tr = [], te = [];
  for (const x of samples) { const r = pick(x); if (r === undefined) continue; (x.T < cut ? tr : te).push(r); }
  return { name, train: summarize(tr), test: summarize(te) };
}
const pub = (x, P = DEFAULT) => levels(x.I, P).pub;
const base = run("live", x => simulate(K[x.s], x.i, pub(x), x.I.atr, V));

// hour filter: choose the worst 4 WIB hours on TRAIN only
const byH = {}; for (const x of samples) if (x.T < cut) { const r = simulate(K[x.s], x.i, pub(x), x.I.atr, V); if (!r.filled) continue; const h = hourWib(x.T); (byH[h] = byH[h] || []).push(r); }
const hours = Object.entries(byH).map(([h, rs]) => ({ h: +h, ...summarize(rs) })).sort((a, b) => a.h - b.h);
// replay scans every 6h, so only a few WIB hours exist; skip the single worst one
const badH = [...hours].filter(h => h.trades >= 100).sort((a, b) => a.wr - b.wr).slice(0, hours.length > 4 ? 4 : 1).map(h => h.h);

const ideas = [
  { id: "entry-closer", no: 1, title: "Entry lebih dekat ke harga (pullback ×0,7)", r: run("pb0.7", x => simulate(K[x.s], x.i, pub(x, { ...DEFAULT, pb: 0.7 }), x.I.atr, V)) },
  { id: "min-rr-0.3", no: 2, title: "Hanya ambil sinyal dengan R:R TP1 ≥ 0,3", r: run("rr0.3", x => { const lv = pub(x); return rrOf(lv) >= 0.3 ? simulate(K[x.s], x.i, lv, x.I.atr, V) : { filled: false }; }) },
  { id: "confirm-candle", no: 3, title: "Masuk setelah candle pembalikan di area entry", r: run("confirm", x => simConfirm(K[x.s], x.i, pub(x), V)) },
  { id: "breakeven", no: 5, title: "SL pindah ke entry setelah TP1", r: run("be", x => simulate(K[x.s], x.i, pub(x), x.I.atr, { ...V, be: true })) },
  { id: "be-rr", no: 8, title: "Kombinasi: SL ke entry setelah TP1 + R:R TP1 ≥ 0,3", r: run("be+rr", x => { const lv = pub(x); return rrOf(lv) >= 0.3 ? simulate(K[x.s], x.i, lv, x.I.atr, { ...V, be: true }) : { filled: false }; }) },
  { id: "hour-filter", no: 7, title: `Lewati jam WIB terburuk (${badH.map(h => String(h).padStart(2, "0") + ":00").join(", ")})`, r: run("hours", x => badH.includes(hourWib(x.T)) ? { filled: false } : simulate(K[x.s], x.i, pub(x), x.I.atr, V)) },
];
const verdict = r => {
  if (!r.test.trades || r.test.trades < 100) return "DATA KURANG";
  const wrUp = r.test.wr - base.test.wr, retUp = r.test.perSignal - base.test.perSignal;
  return wrUp >= 0.02 && retUp >= 0 && r.train.wr > base.train.wr ? "LOLOS" : wrUp > 0 && retUp < 0 ? "WR NAIK, PROFIT TURUN" : "GAGAL";
};
for (const i of ideas) { i.verdict = verdict(i.r); i.src = "backtest 1 tahun"; }

// 4) funding — live journal only (no funding history in the archive). crowded = funding paid by our side > 0.03%
let journal = []; try { journal = JSON.parse(fs.readFileSync(path.join(DATA, "journal.json"), "utf8")).filter(r => r.filled); } catch (_) {}
const wr = a => a.length ? a.filter(r => r.win).length / a.length : null;
const crowd = r => r.funding != null && (r.side === "short" ? -r.funding : r.funding) > 0.0003;
const fC = journal.filter(crowd), fN = journal.filter(r => !crowd(r));
ideas.splice(3, 0, { id: "funding", no: 4, title: "Hindari sisi yang funding-nya terlalu ramai (> 0,03%)", src: "jurnal live agent",
  live: { n: journal.length, crowded: { n: fC.length, wr: wr(fC) }, rest: { n: fN.length, wr: wr(fN) }, all: wr(journal) },
  verdict: fC.length < 30 ? "DATA KURANG" : wr(fN) - wr(journal) >= 0.02 ? "LOLOS" : "GAGAL" });

// 6) Kronos — saved replay: does a high Kronos "TP1 before SL" score pick better trades?
let kr = []; try { kr = fs.readFileSync(path.join(DATA, "kronos-bt.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l)).filter(r => r.ladder && r.ladder.filled && r.k); } catch (_) {}
const kwin = r => r.ladder.net >= 0;
const kAll = kr.length ? kr.filter(kwin).length / kr.length : null;
const kTh = [0.4, 0.5, 0.6].map(th => { const s = kr.filter(r => (r.k.tp1GivenFill ?? 0) >= th); return { th, n: s.length, wr: s.length ? s.filter(kwin).length / s.length : null }; });
const kBest = kTh.filter(x => x.n >= 40).sort((a, b) => b.wr - a.wr)[0];
ideas.splice(5, 0, { id: "kronos", no: 6, title: "Kronos sebagai filter (peluang TP1 sebelum SL)", src: `replay Kronos (${kr.length} trade terisi)`,
  kronos: { all: kAll, n: kr.length, thresholds: kTh, best: kBest || null },
  verdict: !kBest ? "DATA KURANG" : kBest.wr - kAll >= 0.03 ? "LOLOS (sampel kecil)" : "GAGAL" });

const out = { at: Date.now(), secs: Math.round((Date.now() - t0) / 1000), samples: samples.length, cutoff: cut, base, hours, badHours: badH, ideas };
fs.writeFileSync(path.join(DATA, "winrate-lab.json"), JSON.stringify(out));
const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%";
console.log(`base test: win ${P(base.test.wr)} ret/sig ${P(base.test.perSignal)} n ${base.test.trades}  (${out.secs}s)`);
for (const i of ideas) console.log(i.no, i.verdict.padEnd(22), i.title, i.r ? `| test win ${P(i.r.test.wr)} ret/sig ${P(i.r.test.perSignal)} n ${i.r.test.trades}` : i.kronos ? `| all ${P(kAll)} best ${kBest ? kBest.th + " → " + P(kBest.wr) + " n" + kBest.n : "—"}` : `| crowded ${P(wr(fC))} n${fC.length} vs rest ${P(wr(fN))}`);
