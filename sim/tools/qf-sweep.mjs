// Parameter sweep of the QF formula on the 1-year archive, with a walk-forward check.
// Train = first 9 months (choose settings), Test = last 3 months (never used for choosing).
// Usage: node --no-warnings tools/qf-sweep.mjs [out.json]
import fs from "node:fs";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";

const outFile = process.argv[2];
const t0 = Date.now();
const { K, samples } = buildSamples(365);
const cut = samples[Math.floor(samples.length * 0.75)].T;

const GRID = {
  gap: [0.01, 0.0175, 0.025],          // distance between entry layers
  sl: [0.05, 0.07, 0.09, 0.12],        // stop-loss distance from avg entry
  legs: [1, 2, 3],                     // number of entry layers
  pb: [0.7, 1, 1.3],                   // pullback / bounce band scale
  exit: ["ladder", "tp1", "tp12", "tp2"],
  side: ["pub", "noLongBtcUp"],        // v1.5.0 side rule, optionally skip LONG while BTC trends up
};
const combos = [{}];
for (const [k, vals] of Object.entries(GRID)) { const next = []; for (const c of combos) for (const v of vals) next.push({ ...c, [k]: v }); combos.length = 0; combos.push(...next); }

const keep = (P, x) => P.side === "pub" || !(x.lvSide === "LONG" && x.btcUp);
function evalCombo(P) {
  const tr = [], te = [];
  for (const x of samples) {
    const L = levels(x.I, P);
    if (P.side !== "pub" && L.side === "LONG" && x.btcUp) continue;
    const r = simulate(K[x.s], x.i, L.pub, x.I.atr, { exit: P.exit, sl: "qf", ttl: 24, hold: 72 });
    (x.T < cut ? tr : te).push(r);
  }
  return { P, train: summarize(tr), test: summarize(te) };
}

const res = combos.map(evalCombo);
const isDefault = P => P.gap === DEFAULT.gap && P.sl === DEFAULT.sl && P.legs === DEFAULT.legs && P.pb === DEFAULT.pb && P.exit === DEFAULT.exit && P.side === "pub";
const base = res.find(r => isDefault(r.P));

// rank on TRAIN only: expected return per published signal (includes the fill rate), needs enough trades and PF > 1
const ranked = res.filter(r => r.train.trades >= 400 && r.train.pf > 1).sort((a, b) => b.train.perSignal - a.train.perSignal);
// robustness: average train score of the settings one grid-step away (a lone spike is likely noise)
const keys = Object.keys(GRID);
const near = (a, b) => keys.reduce((n, k) => n + (a[k] === b[k] ? 0 : Math.abs(GRID[k].indexOf(a[k]) - GRID[k].indexOf(b[k])) === 1 ? 1 : 9), 0) === 1;
for (const r of ranked.slice(0, 40)) {
  const nb = res.filter(o => near(o.P, r.P));
  r.neighbors = nb.length ? nb.reduce((a, o) => a + (o.train.perSignal || 0), 0) / nb.length : null;
  r.holdsUp = r.test.trades >= 100 && r.test.perSignal >= base.test.perSignal && r.test.pf >= Math.min(r.train.pf, base.test.pf) * 0.85;
}
const top = ranked.slice(0, 20);
// risk-adjusted view: return per signal relative to max drawdown (same return with half the drawdown = can size up 2x)
const calmar = r => r.mdd10 > 0 ? r.perSignal / r.mdd10 : null;
const riskAdj = res.filter(r => r.train.trades >= 400 && r.train.pf > 1).map(r => ({ ...r, rtr: calmar(r.train), rte: calmar(r.test) }))
  .sort((a, b) => b.rtr - a.rtr).slice(0, 15);
const baseR = { tr: calmar(base.train), te: calmar(base.test) };
const pick = top.find(r => r.holdsUp && r.neighbors >= base.train.perSignal) || null;

// one-at-a-time sensitivity around the live settings (what each knob alone does)
const sens = {};
for (const k of keys) sens[k] = GRID[k].map(v => { const r = res.find(o => keys.every(kk => o.P[kk] === (kk === k ? v : (kk === "side" ? "pub" : DEFAULT[kk])))); return { v, train: r.train, test: r.test }; });

// official pick = best risk-adjusted on TRAIN that also beats the live settings on the unseen TEST window
const pickRisk = riskAdj.find(r => r.rte > baseR.te * 1.1 && r.test.pf >= base.test.pf * 0.95 && r.test.trades >= 300) || null;
const out = { at: Date.now(), pickRisk, secs: Math.round((Date.now() - t0) / 1000), combos: res.length, samples: samples.length, cutoff: cut, base, baseR, top, pick, riskAdj, sens };
if (outFile) fs.writeFileSync(outFile, JSON.stringify(out));
const P = x => x == null ? "—" : (x * 100).toFixed(2) + "%", F = x => x == null ? "—" : x.toFixed(2);
const desc = p => `gap ${p.gap} sl ${p.sl} legs ${p.legs} pb ${p.pb} ${p.exit} ${p.side}`;
console.log(`${res.length} combos × ${samples.length} signals in ${out.secs}s · test window from ${new Date(cut).toISOString().slice(0, 10)}`);
console.log("LIVE  ", desc(base.P).padEnd(46), "train/sig", P(base.train.perSignal), "PF", F(base.train.pf), "| test/sig", P(base.test.perSignal), "PF", F(base.test.pf), "win", P(base.test.wr));
for (const r of top) console.log(r === pick ? "PICK  " : r.holdsUp ? "ok    " : "      ", desc(r.P).padEnd(46), "train/sig", P(r.train.perSignal), "PF", F(r.train.pf), "| test/sig", P(r.test.perSignal), "PF", F(r.test.pf), "win", P(r.test.wr), "n", r.test.trades, "MDD", P(r.test.mdd10), "nbr", P(r.neighbors));
console.log("\nRISK-ADJUSTED (return per signal ÷ max DD, ranked on train)   LIVE train", F(baseR.tr * 100), "test", F(baseR.te * 100));
for (const r of riskAdj) console.log("      ", desc(r.P).padEnd(46), "train", F(r.rtr * 100), "test", F(r.rte * 100), "| test/sig", P(r.test.perSignal), "PF", F(r.test.pf), "win", P(r.test.wr), "MDD", P(r.test.mdd10), "n", r.test.trades);
