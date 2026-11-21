// SHORT walk-forward search per BTC regime (lab only, never touches worker.js).
// Grid over gate (when to short), RSI filter, entry offset (pullback scale) and SL width; exit = all-out at TP1.
// Train = older 70% of the 1H archive, test = newest 30% (unseen). Ranked on TRAIN by TP1 Wilson lower bound,
// then reported on TEST next to the live v1.5.1 settings. Funding is not in the 1H archive, so it is not searched yet
// (the wide shadow ledger records it going forward).
// Output: data/short-search.json (+ proposal rows for /lab). Usage: nice -n 10 node --no-warnings tools/qf-short-search.mjs [days=365]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { labSamples, runCfg, LIVE } from "../lib/qflab.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const days = +(process.argv[2] || 365), t0 = Date.now();
const { K, train, test, cut } = labSamples(days);
const GATES = ["pub", "pub+btc", "any"], RSI = [[null, null], [55, null], [null, 45]], PB = [0.5, 0.7, 1.0, 1.3], SL = [0.03, 0.05, 0.07, 0.09];
const REG = ["all", "bull", "bear", "crash"], MIN_N = 40;
const pick = (xs, r) => r === "all" ? xs : xs.filter(x => x.reg === r);
const live = { side: "short", gate: "pub", ...LIVE, exit: "tp1" };
const cfgName = c => `${c.gate} · RSI ${c.rsiMin != null ? "≥" + c.rsiMin : c.rsiMax != null ? "≤" + c.rsiMax : "bebas"} · entry ×${c.pb} · SL ${(c.sl * 100).toFixed(0)}%`;
const brief = s => ({ n: s.tp1N, tp1: s.tp1, tp1Lo: s.tp1Lo, tp1Hi: s.tp1Hi, fill: s.fill, pf: s.pf, signals: s.signals, trades: s.trades, avg: s.avg, perSignal: s.perSignal, mdd10: s.mdd10 });

const out = { at: Date.now(), days, cut, trainN: train.length, testN: test.length, note: "Backtest, bukan jaminan. Exit semua di TP1. Funding belum diuji (tidak ada histori).", regimes: {} };
for (const r of REG) {
  const tr = pick(train, r), te = pick(test, r), rows = [];
  for (const gate of GATES) for (const [rsiMin, rsiMax] of RSI) for (const pb of PB) for (const sl of SL) {
    const c = { side: "short", gate, rsiMin, rsiMax, pb, sl, gap: LIVE.gap, exit: "tp1" }, s = runCfg(K, tr, c);
    if (s.tp1N >= MIN_N) rows.push({ c, train: s });
  }
  // a high TP1 rate is easy to buy with a wide SL / tiny TP; so a config must also earn at least as much per trade as LIVE on TRAIN
  const liveTr = runCfg(K, tr, live);
  const fair = rows.filter(x => (x.train.pf || 0) >= (liveTr.pf || 0) && (x.train.avg || -1) >= (liveTr.avg || 0));
  fair.sort((a, b) => b.train.tp1Lo - a.train.tp1Lo); rows.length = 0; rows.push(...fair);
  const top = rows.slice(0, 5).map(x => { const s = runCfg(K, te, x.c); return { name: cfgName(x.c), cfg: x.c, train: brief(x.train), test: brief(s) }; });
  const base = { name: "LIVE v1.5.1 " + cfgName(live), train: brief(runCfg(K, tr, live)), test: brief(runCfg(K, te, live)) };
  out.regimes[r] = { samplesTrain: tr.length, samplesTest: te.length, live: base, top,
    // a proposal only when the test lower bound beats the live test point estimate, with enough test trades
    proposal: top.find(x => x.test.n >= 30 && base.test.tp1 != null && x.test.tp1Lo > base.test.tp1 && (x.test.pf || 0) >= (base.test.pf || 0) && (x.test.avg || -1) >= (base.test.avg || 0)) || null };
}
out.secs = Math.round((Date.now() - t0) / 1000);
fs.mkdirSync(path.join(ROOT, "data", "lab"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "data", "lab", "short-search.json"), JSON.stringify(out, null, 1));
const pc = x => x == null ? "—" : (x * 100).toFixed(1) + "%";
for (const r of REG) { const R = out.regimes[r], b = R.live.test, t = R.top[0];
  console.log(`[${r}] LIVE test TP1 ${pc(b.tp1)} (lo ${pc(b.tp1Lo)}, n ${b.n}) | best-train → test ${t ? `${t.name}: TP1 ${pc(t.test.tp1)} (lo ${pc(t.test.tp1Lo)}, n ${t.test.n}, PF ${t.test.pf?.toFixed(2)} vs ${b.pf?.toFixed(2)})` : "—"}${R.proposal ? "  ⇒ USULAN" : ""}`); }
console.log(`selesai ${out.secs}s · train ${train.length} / test ${test.length} sampel`);
