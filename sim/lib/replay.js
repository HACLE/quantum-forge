// Shared replay sampler: every 6h QF ranks coins (top 60 by QF score), picks 6 at random (seeded),
// and we store the indicators at that moment. Used by the 1-year backtest and the parameter sweep.
import { openDb, loadAll } from "./candles.js";
import { indicatorsAt, rng } from "./qfsim.js";
import { clamp, ema } from "./indicators.js";

const H = 3600000;
export function buildSamples(days = 365, seed = 20261109) {
  const K = loadAll(openDb(), Date.now() - (days + 10) * 24 * H);
  const idx = {}; for (const s in K) idx[s] = new Map(K[s].map((r, i) => [r[0], i]));
  const btc = K.BTCUSDT; if (!btc) throw new Error("BTCUSDT missing in archive");
  const rand = rng(seed), samples = [];
  for (let bi = 210; bi < btc.length - 1; bi += 6) {
    const T = btc[bi][0], cands = [];
    for (const s in K) {
      const i = idx[s].get(T); if (i == null || i < 200) continue;
      const r = K[s].slice(i - 23, i + 1), p = r[23][4];
      const h = Math.max(...r.map(x => x[2])), l = Math.min(...r.map(x => x[3])), v = r.reduce((a, x) => a + x[6], 0), c = p / r[0][1] - 1;
      if (v <= 1e6) continue;
      cands.push({ s, i, score: (v * (0.15 + Math.abs(c))) * (0.25 + clamp(0, 1, (h - l) / p * 6)) });
    }
    const pick = cands.sort((a, b) => b.score - a.score).slice(0, 60).map(x => [rand(), x]).sort((a, b) => a[0] - b[0]).slice(0, 6).map(x => x[1]);
    const bc = btc.slice(bi - 199, bi + 1).map(r => r[4]);
    const btcUp = ema(25, bc) > ema(99, bc);
    for (const c of pick) { const I = indicatorsAt(K[c.s], c.i); if (I) samples.push({ s: c.s, T, i: c.i, I, btcUp }); }
  }
  return { K, samples, btc };
}
