// QF v1.5.0 signal math + bar-by-bar trade simulation for long-history backtests on the local archive.
// Same formulas as worker.js handleGlobalScan (deterministic 1.4.4 levels, 1.5.0 side from the coin's 1H trend).
// Split in two so parameter sweeps compute indicators once: indicatorsAt() -> levels(ind, params).
import { clamp, mean3, sma, stdev, ema, atr } from "./indicators.js";

/** the live worker.js v1.5.0 settings */
export const DEFAULT = { gap: 0.0175, sl: 0.09, legs: 3, pb: 1, exit: "ladder", side: "pub" };

export function indicatorsAt(rows, t) {
  const w = rows.slice(Math.max(0, t - 199), t + 1);
  if (w.length < 120) return null;
  const closes = w.map(r => r[4]), highs = w.map(r => r[2]), lows = w.map(r => r[3]);
  const p = closes[closes.length - 1];
  const h24 = Math.max(...highs.slice(-24)), l24 = Math.min(...lows.slice(-24));
  const ema25 = ema(25, closes), ema99 = ema(99, closes), midBB = sma(20, closes), sd = stdev(20, closes);
  const atr14 = atr(14, highs, lows, closes);
  return { t, p, h24, l24, ema25, ema99, midBB, lowBB: midBB - 2 * sd, upBB: midBB + 2 * sd, atr: atr14,
    high48: Math.max(...highs.slice(-48)), low48: Math.min(...lows.slice(-48)),
    atrPct: atr14 ? atr14 / p : clamp(0.01, 0.05, (h24 - l24) / p * 0.45), trendDown: ema25 < ema99 };
}

/** entries / SL / TPs for both sides. P.gap = layer gap, P.sl = SL distance from avg, P.legs = 1..3, P.pb = pullback-band scale */
export function levels(I, P = DEFAULT) {
  const { p, h24, l24, ema99, midBB, lowBB, upBB, high48, low48, atrPct } = I;
  const minPB = clamp(0.012, 0.040, 0.006 + atrPct * 1.25) * P.pb, maxPB = clamp(minPB + 0.015, 0.085, 0.020 + atrPct * 2.80) * P.pb;
  const d = P.gap, r = P.sl, n = P.legs;

  let e1 = lowBB * 0.45 + ema99 * 0.35 + l24 * 0.20;
  if (!isFinite(e1)) e1 = p * (1 - (minPB + maxPB) / 2);
  e1 = Math.min(clamp(p * (1 - maxPB), p * (1 - minPB), e1), p * 0.999);
  const le = [e1, e1 * (1 - d), e1 * (1 - d) * (1 - d)].slice(0, n), avg = le.reduce((a, x) => a + x, 0) / n;
  let tp1 = midBB, tp2 = upBB; if (tp1 <= avg) tp1 = avg * 1.001; if (tp1 < e1 * 1.006) tp1 = e1 * 1.006; if (tp2 <= tp1) tp2 = tp1 * 1.002;   // 1.8.2: LONG TP1 above E1
  const tp3 = Math.max(h24, high48, tp2, tp2 * (1 + clamp(0.045, 0.140, atrPct * 2.40)));
  const long = { dir: 1, entries: le, avg, sl: avg * (1 - r), tps: [tp1, tp2, tp3] };

  let s1 = upBB * 0.45 + ema99 * 0.35 + h24 * 0.20;
  s1 = Math.max(clamp(p * (1 + minPB), p * (1 + maxPB), s1), p * 1.001);
  const se = [s1, s1 * (1 + d), s1 * (1 + d) * (1 + d)].slice(0, n), sAvg = se.reduce((a, x) => a + x, 0) / n;
  let st1 = midBB, st2 = lowBB; if (st1 >= s1 * 0.994) st1 = s1 * 0.994; if (st2 >= st1) st2 = st1 * 0.998;
  const st3 = Math.min(l24, low48, st2, st2 * (1 - clamp(0.045, 0.140, atrPct * 2.40)));
  const short = { dir: -1, entries: se, avg: sAvg, sl: sAvg * (1 + r), tps: [st1, st2, st3] };
  return { long, short, pub: I.trendDown ? short : long, side: I.trendDown ? "SHORT" : "LONG" };
}

/** backwards-compatible: levels with the live settings */
export function signalAt(rows, t) {
  const I = indicatorsAt(rows, t); if (!I) return null;
  return { ...I, ...levels(I, DEFAULT) };
}

const EXITS = { ladder: [1 / 3, 1 / 3, 1], tp1: [1], tp12: [0.5, 1], tp2: [0, 1] };

/** walk forward from bar t+1. v = { exit: "ladder"|"tp1"|"tp12"|"tp2", sl: "qf"|"atr", ttl: 24, hold: 72 } */
export function simulate(rows, t, lv, atrAbs, v) {
  const D = lv.dir, adv = (a, b) => D > 0 ? a <= b : a >= b;
  const N = lv.entries.length, w = 1 / N;
  const legs = lv.entries.map(px => ({ px, f: false }));
  let qty = 0, cost = 0, pnl = 0, fees = 0, tpHit = 0, filledQty = 0, exit = "time";   // exit: tp | sl | time (held to the end, neither)
  let sl = v.sl === "atr" ? (D > 0 ? Math.max(lv.avg - 2 * atrAbs, lv.avg * 0.9) : Math.min(lv.avg + 2 * atrAbs, lv.avg * 1.1)) : lv.sl;
  const tps = EXITS[v.exit].map((f, k) => [lv.tps[k], f]);
  const end = Math.min(rows.length, t + 1 + v.hold);
  for (let i = t + 1; i < end; i++) {
    const r = rows[i], H = r[2], L = r[3], C = r[4];
    const fav = D > 0 ? H : L, bad = D > 0 ? L : H;
    if (qty === 0 && tpHit === 0) {
      if (i - t > v.ttl) return { filled: false };
      if ((D > 0 ? fav >= lv.tps[2] : fav <= lv.tps[2]) && !adv(bad, legs[0].px)) return { filled: false };
    }
    if (tpHit === 0) for (const lg of legs) if (!lg.f && adv(bad, lg.px)) { lg.f = true; const q = w / lg.px; qty += q; filledQty += q; cost += q * lg.px; fees += w * 0.0002; }
    if (qty <= 0) continue;
    const avgE = cost / filledQty;
    if (adv(bad, sl)) { pnl += (sl - avgE) * qty * D; fees += sl * qty * 0.00055; qty = 0; exit = "sl"; break; }   // worst case: stop first
    for (let k = tpHit; k < tps.length; k++) {
      if (D > 0 ? fav < tps[k][0] : fav > tps[k][0]) break;
      const q = k === tps.length - 1 ? qty : Math.min(qty, filledQty * tps[k][1]);
      if (q > 0) { pnl += (tps[k][0] - avgE) * q * D; fees += tps[k][0] * q * 0.0002; qty -= q; }
      tpHit = k + 1;
      if (v.be && k === 0) sl = avgE;   // breakeven: stop moves to average entry after TP1
    }
    if (qty <= 1e-12) { qty = 0; exit = "tp"; break; }
    if (i === end - 1) { pnl += (C - avgE) * qty * D; fees += C * qty * 0.00055; qty = 0; }
  }
  const n = legs.filter(x => x.f).length;
  if (!n) return { filled: false };
  if (qty > 0) { const C = rows[end - 1][4], avgE = cost / filledQty; pnl += (C - avgE) * qty * D; qty = 0; }
  const net = pnl - fees;
  return { filled: true, net, ret: net / (n * w), tpHit, legs: n, exit, slHit: exit === "sl" && tpHit === 0 };
}

/** seeded RNG so nightly runs are comparable */
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function summarize(rs) {
  const f = rs.filter(r => r.filled), w = f.filter(r => r.net >= 0);
  const gw = w.reduce((a, r) => a + r.ret, 0), gl = -f.filter(r => r.net < 0).reduce((a, r) => a + r.ret, 0);
  const sumRet = f.reduce((a, r) => a + r.ret, 0);
  // equity curve at 1x with 10% of equity per trade (sequential approximation) -> max drawdown
  let eq = 1, peak = 1, mdd = 0; const cv = [1];
  for (const r of f) { eq *= 1 + 0.10 * r.ret; peak = Math.max(peak, eq); mdd = Math.max(mdd, 1 - eq / peak); cv.push(eq); }
  const curve = cv.length <= 60 ? cv : Array.from({ length: 60 }, (_, i) => cv[Math.round(i * (cv.length - 1) / 59)]);   // equity multiple, for the Academy balance chart
  return {
    signals: rs.length, trades: f.length, fill: rs.length ? f.length / rs.length : null,
    wr: f.length ? w.length / f.length : null, avg: f.length ? sumRet / f.length : null, perSignal: rs.length ? sumRet / rs.length : null,
    pf: gl > 0 ? gw / gl : null,
    // TP1 win rate (user rule 2026-11-13): TP1 hit ÷ (TP1 hit + SL before TP1). Never-filled (miss) and still-open/time-out are not counted.
    tp1: (() => { const h = f.filter(r => r.tpHit >= 1).length, s = f.filter(r => r.tpHit === 0 && r.exit === "sl").length; return h + s ? h / (h + s) : null; })(),
    tp1N: f.filter(r => r.tpHit >= 1 || r.exit === "sl").length, waitN: f.filter(r => r.tpHit === 0 && r.exit !== "sl").length, missN: rs.length - f.length,
    sl: f.length ? f.filter(r => r.slHit).length / f.length : null,
    worst: f.length ? Math.min(...f.map(r => r.ret)) : null, mdd10: mdd, eqEnd: eq, curve: curve.map(v => +v.toFixed(4)),
    liq5x: f.length ? f.filter(r => r.ret <= -(1 / 5 - 0.005)).length / f.length : null,
  };
}
