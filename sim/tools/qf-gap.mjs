// Why does live TP1 accuracy differ from the backtest? (lab only, never touches worker.js)
// For every finished PUBLIC shadow-ledger signal (the real QF card, all-out at TP1) it:
//  1) replays the SAME card levels on the 1H archive candles (backtest engine) -> does the backtest agree with live?
//     disagreements = execution / intrabar effects (live ticks every few seconds; 1H bars assume "SL first" when both are touched)
//  2) recomputes the levels the backtest would have produced from the archive at that hour -> level drift (live price mid-hour vs bar close)
//  3) splits live TP1 accuracy by side, grade, BTC regime, number of legs filled, hour (WIB) and coin
// Output: data/lab/gap.json. Usage: nice -n 10 node --no-warnings tools/qf-gap.mjs [days=30]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, loadAll, sync } from "../lib/candles.js";
import { indicatorsAt, levels, simulate } from "../lib/qfsim.js";
import { wilson, LIVE, labSamples } from "../lib/qflab.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), LAB = path.join(ROOT, "data", "lab"), H = 3600000, D = 86400000;
const days = +(process.argv[2] || 30), since = Date.now() - days * D;
const db = openDb();
try { await sync(db, { days: 30, topN: 80 }); } catch (_) {}            // bring the archive up to date (best effort)
const K = loadAll(db, since - 10 * D);
const rows = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "shadow.json"), "utf8"));
const pubOf = r => r.side === "SHORT" ? r.short : r;

const out = [];
for (const r of rows) {
  if (r.t < since || !r.side) continue; const L = pubOf(r); if (!L || !L.tp1 || !L.tp1.done) continue;
  const x = L.tp1, live = x.tpHit >= 1 ? "TP1" : /^SL/.test(x.reason || "") ? "SL" : /MISSED|EXPIRED/.test(x.reason || "") ? "MISS" : "TIME";
  const o = { t: r.t, sym: r.sym, side: r.side, grade: r.grade || "?", regime: r.regime || "?", legs: x.legs || 0, live, hourWIB: new Date(r.t + 7 * H).getUTCHours() };
  const bars = K[r.sym];
  if (bars) {
    const bt = Math.floor(r.t / H) * H, i = bars.findIndex(b => b[0] === bt);
    if (i > 0 && i + 2 < bars.length) {
      const dir = r.side === "SHORT" ? -1 : 1, ent = L.entries, avg = ent.reduce((a, b) => a + b, 0) / ent.length;
      const lv = { dir, entries: ent, avg, sl: L.sl, tps: L.tps };
      const s = simulate(bars, i, lv, null, { exit: "tp1", sl: "qf", ttl: 24, hold: 72 });
      o.replay = !s.filled ? "MISS" : s.tpHit >= 1 ? "TP1" : s.exit === "sl" ? "SL" : "TIME";
      o.replayDone = i + 72 < bars.length || o.replay !== "TIME";
      const I = indicatorsAt(bars, i - 1);                                  // what the backtest sees: last CLOSED bar before the signal
      if (I) { const B = levels(I, { ...LIVE, legs: 3 })[r.side === "SHORT" ? "short" : "long"];
        o.drift = { e1: B.entries[0] / ent[0] - 1, sl: B.sl / L.sl - 1, tp1: B.tps[0] / L.tps[0] - 1, sideSame: (I.trendDown ? "SHORT" : "LONG") === r.side }; }
    }
  }
  out.push(o);
}

const acc = xs => { const d = xs.filter(o => o.live === "TP1" || o.live === "SL"), w = d.filter(o => o.live === "TP1").length, W = wilson(w, d.length);
  return { n: d.length, tp1: W.p, lo: W.lo, hi: W.hi, miss: xs.filter(o => o.live === "MISS").length }; };
const by = (key, min = 1) => { const g = {}; for (const o of out) (g[o[key]] = g[o[key]] || []).push(o);
  return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, acc(v)]).filter(([, v]) => v.n >= min).sort((a, b) => b[1].n - a[1].n)); };

// replay agreement on decided trades (both sides reached TP1 or SL)
const both = out.filter(o => o.replayDone && ["TP1", "SL"].includes(o.live) && ["TP1", "SL"].includes(o.replay));
const cm = { liveTP_btTP: 0, liveTP_btSL: 0, liveSL_btTP: 0, liveSL_btSL: 0 };
for (const o of both) cm[`live${o.live === "TP1" ? "TP" : "SL"}_bt${o.replay === "TP1" ? "TP" : "SL"}`]++;
const fillMis = out.filter(o => o.replay && ((o.live === "MISS") !== (o.replay === "MISS"))).length;
const dr = out.filter(o => o.drift), med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const drift = dr.length ? { n: dr.length, e1Med: med(dr.map(o => Math.abs(o.drift.e1))), slMed: med(dr.map(o => Math.abs(o.drift.sl))), tp1Med: med(dr.map(o => Math.abs(o.drift.tp1))), sideDiff: dr.filter(o => !o.drift.sideSame).length } : null;
const btAcc = (() => { const d = both, w = d.filter(o => o.replay === "TP1").length; return { n: d.length, tp1: d.length ? w / d.length : null }; })();
const liveSame = (() => { const w = both.filter(o => o.live === "TP1").length; return { n: both.length, tp1: both.length ? w / both.length : null }; })();

// backtest (1 year, live settings, published side) split by legs filled — to see whether "deep fill = weak TP1" is normal or new
const btLegs = (() => { const { K: KK, samples } = labSamples(365, 0.7), g = {};
  for (const x of samples) { const side = x.I.trendDown ? "short" : "long", lv = levels(x.I, { ...LIVE, legs: 3 })[side];
    const s = simulate(KK[x.s], x.i, lv, x.I.atr, { exit: "tp1", sl: "qf", ttl: 24, hold: 72 }); if (!s.filled || !(s.tpHit >= 1 || s.exit === "sl")) continue;
    const k = g[s.legs] || (g[s.legs] = { n: 0, w: 0 }); k.n++; if (s.tpHit >= 1) k.w++; }
  return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, { n: v.n, tp1: v.w / v.n }])); })();
const legsMix = (() => { const L = by("legs"), tot = Object.values(L).reduce((a, v) => a + v.n, 0), bt = Object.values(btLegs).reduce((a, v) => a + v.n, 0);
  return Object.fromEntries(["1", "2", "3"].map(k => [k, { liveShare: L[k] ? L[k].n / tot : 0, btShare: btLegs[k] ? btLegs[k].n / bt : 0 }])); })();

// plain-language findings (only from the numbers above)
const pc = x => x == null ? "—" : (x * 100).toFixed(1) + "%", find = [];
if (both.length >= 10) {
  find.push(`Pada ${both.length} sinyal yang sama, live TP1 ${pc(liveSame.tp1)} vs replay backtest ${pc(btAcc.tp1)}.`);
  if (cm.liveSL_btTP) find.push(`${cm.liveSL_btTP} sinyal kena SL di live tapi TP1 di backtest (eksekusi/urutan harga dalam 1 jam).`);
  if (cm.liveTP_btSL) find.push(`${cm.liveTP_btSL} sinyal TP1 di live tapi SL di backtest (backtest konservatif: SL dianggap duluan).`);
}
if (drift) find.push(`Level backtest vs kartu live: selisih median Entry1 ${pc(drift.e1Med)}, SL ${pc(drift.slMed)}, TP1 ${pc(drift.tp1Med)}; sisi berbeda pada ${drift.sideDiff} dari ${drift.n} sinyal.`);
if (btLegs["3"] && legsMix["3"]) find.push(`Sinyal yang terisi sampai Entry 3: live ${(legsMix["3"].liveShare * 100).toFixed(0)}% dari trade vs backtest ${(legsMix["3"].btShare * 100).toFixed(0)}%; TP1 untuk kelompok ini di backtest ${pc(btLegs["3"].tp1)} (n ${btLegs["3"].n}).`);
const worst = (g, label) => Object.entries(g).filter(([, v]) => v.n >= 10).sort((a, b) => a[1].tp1 - b[1].tp1)[0];
for (const [g, label] of [[by("grade"), "grade"], [by("regime"), "rezim"], [by("legs"), "jumlah entry terisi"], [by("side"), "sisi"]]) { const w = worst(g, label); if (w) find.push(`Terlemah per ${label}: ${w[0]} — TP1 ${pc(w[1].tp1)} (n ${w[1].n}).`); }

const res = { at: Date.now(), days, signals: out.length, overall: acc(out), confusion: cm, fillMismatch: fillMis, replayTp1: btAcc, liveSameTp1: liveSame, drift,
  by: { side: by("side"), grade: by("grade"), regime: by("regime"), legs: by("legs"), hourWIB: by("hourWIB", 5), coin: Object.fromEntries(Object.entries(by("sym", 5)).slice(0, 15)) },
  btLegs, legsMix, findings: find, note: "Data live (shadow ledger, kartu QF asli 1x). Replay = level kartu yang sama di candle 1H arsip, mulai jam berikutnya. Bukan jaminan." };
fs.mkdirSync(LAB, { recursive: true }); fs.writeFileSync(path.join(LAB, "gap.json"), JSON.stringify(res));
console.log(`gap: ${out.length} sinyal ${days} hari · live TP1 ${pc(res.overall.tp1)} n ${res.overall.n}`); for (const f of find) console.log(" - " + f);
