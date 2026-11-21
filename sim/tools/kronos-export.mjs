// Export QF v1.5.0 signals from the unseen last 3 months (same sampler as the sweep) with their actual outcomes,
// so kronos/tm_backtest.py can score each one with Kronos and we can check if the score separates winners from losers.
// Usage: node --no-warnings tools/kronos-export.mjs [n=600]
import fs from "node:fs";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, DEFAULT, rng } from "../lib/qfsim.js";
const N = +(process.argv[2] || 600);
const { K, samples } = buildSamples(365);
const cut = samples[Math.floor(samples.length * 0.75)].T;          // Kronos was released 2025-08, so this window is unseen by it
const test = samples.filter(x => x.T >= cut), R = rng(7);
const pick = test.map(x => [R(), x]).sort((a, b) => a[0] - b[0]).slice(0, N).map(x => x[1]).sort((a, b) => a.T - b.T);
const out = pick.map(x => {
  const L = levels(x.I, DEFAULT), lv = L.pub;
  const lad = simulate(K[x.s], x.i, lv, x.I.atr, { exit: "ladder", sl: "qf", ttl: 24, hold: 72 });
  const tp1 = simulate(K[x.s], x.i, lv, x.I.atr, { exit: "tp1", sl: "qf", ttl: 24, hold: 72 });
  return { sym: x.s, t: x.T, side: L.side, btcUp: x.btcUp, price: x.I.p, entries: lv.entries, sl: lv.sl, tp1: lv.tps[0], ladder: lad, tp1Exit: tp1 };
});
fs.writeFileSync("data/kronos-samples.json", JSON.stringify(out));
console.log(`${out.length} signals from ${new Date(cut).toISOString().slice(0, 10)} · filled ${out.filter(o => o.ladder.filled).length}`);
