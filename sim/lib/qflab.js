// Shared helpers for the QF accuracy lab (Mac mini, launchd jobs, no Claude involved).
// Backtest only: results are PROPOSALS for /lab, never written into worker.js.
import { buildSamples } from "./replay.js";
import { levels, simulate, summarize } from "./qfsim.js";
import { rsi } from "./indicators.js";
import { PUB } from "./scan.js";

export const z95 = 1.96;
export function wilson(w, n) {
  if (!n) return { lo: 0, hi: 1, p: null };
  const p = w / n, d = 1 + z95 * z95 / n, c = p + z95 * z95 / (2 * n), m = z95 * Math.sqrt(p * (1 - p) / n + z95 * z95 / (4 * n * n));
  return { lo: Math.max(0, (c - m) / d), hi: Math.min(1, (c + m) / d), p };
}

/** BTC regime at time T (same 1H archive): bull = EMA25 > EMA99; crash = 24h <= -3% or 72h <= -6%; else bear */
export function regimeAt(btc, T, btcUp) {
  let i = btc.findIndex(r => r[0] >= T); if (i < 0) i = btc.length - 1;
  const c = btc[i][4], c24 = btc[Math.max(0, i - 24)][4], c72 = btc[Math.max(0, i - 72)][4];
  if (c / c24 - 1 <= -0.03 || c / c72 - 1 <= -0.06) return "crash";
  return btcUp ? "bull" : "bear";
}

/** samples with indicators + RSI + regime, sorted by time; split into train (older) / test (newer, unseen) */
export function labSamples(days = 365, trainFrac = 0.7) {
  const { K, samples, btc } = buildSamples(days);
  for (const x of samples) {
    const rows = K[x.s], closes = rows.slice(Math.max(0, x.i - 120), x.i + 1).map(r => r[4]);
    x.rsi = rsi(14, closes); x.reg = regimeAt(btc, x.T, x.btcUp);
  }
  samples.sort((a, b) => a.T - b.T);
  const cut = samples[Math.floor(samples.length * trainFrac)].T;
  return { K, btc, samples, cut, train: samples.filter(x => x.T < cut), test: samples.filter(x => x.T >= cut) };
}

/** run one side/config over a sample set. cfg: { tpk = TP1 distance ×, side: "short"|"long", gate, rsiMin, rsiMax, pb, sl, gap, exit, ttl } */
export function runCfg(K, xs, cfg) {
  const out = [];
  for (const x of xs) {
    if (cfg.gate === "pub" && (cfg.side === "short") !== !!x.I.trendDown) continue;            // only when QF would publish this side
    if (cfg.gate === "pub+btc" && ((cfg.side === "short") !== !!x.I.trendDown || (cfg.side === "short" ? x.btcUp : !x.btcUp))) continue;
    if (cfg.rsiMin != null && (x.rsi == null || x.rsi < cfg.rsiMin)) continue;
    if (cfg.rsiMax != null && (x.rsi == null || x.rsi > cfg.rsiMax)) continue;
    const L = levels(x.I, { gap: cfg.gap ?? PUB.gap, sl: cfg.sl ?? PUB.sl, legs: 3, pb: cfg.pb ?? PUB.pb });
    let lv = cfg.side === "short" ? L.short : L.long;
    if (cfg.tpk != null && cfg.tpk !== 1) { const t1 = lv.avg + (lv.tps[0] - lv.avg) * cfg.tpk; lv = { ...lv, tps: [t1, ...lv.tps.slice(1).map(t => lv.dir > 0 ? Math.max(t, t1) : Math.min(t, t1))] }; }   // TP1 distance scale (lab only)
    out.push(simulate(K[x.s], x.i, lv, x.I.atr, { exit: cfg.exit || "tp1", sl: "qf", ttl: cfg.ttl || 24, hold: 72 }));
  }
  const s = summarize(out), hits = Math.round((s.tp1 || 0) * s.tp1N), W = wilson(hits, s.tp1N);
  return { ...s, tp1Lo: W.lo, tp1Hi: W.hi };
}
export const LIVE = { gap: PUB.gap, sl: PUB.sl, pb: PUB.pb };
