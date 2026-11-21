export const QF_VERSION = "1.5.1";   // = worker.js 1.9.6 levels (gap 2.5%, SL 5%, pullback x0.7)
// Port of worker.js handleGlobalScan (v1.5.0-BETA: deterministic levels, one side per coin from 1H trend) — same selection + level math.
// Differences: returns raw numbers (not formatted strings) and an extra `ctx`
// block with the indicators, so each agent can run its own analysis on top.
import { clamp, rand, mean3, sma, stdev, ema, atr, rsi } from "./indicators.js";
import { getTickerList, getKlines } from "./market.js";

export const CONFIG = {
  R_MIN: 0.015, R_MAX: 0.020,
  S_MIN: 0.08, S_MAX: 0.10,
};
/** published levels — keep equal to worker.js CONFIG (1.9.6) */
export const PUB = { gap: 0.025, sl: 0.05, pb: 0.7 };

/** v1.5.1 candidate settings (lab only, from tools/qf-sweep.mjs pickRisk) */
export const V151 = { gap: 0.025, sl: 0.05, pb: 0.7, exit: "tp1", noLongBtcUp: true };

export async function scanMarket(opts = {}) {   // opts.wide = N: also build signals for the top-N coins by 24h turnover (lab ledger only)
  const list = await getTickerList();
  if (!list) return { ok: false, msg: "MARKET_DATA_UNAVAILABLE", data: [] };

  const markets = list
    .filter(m => typeof m.symbol === "string" && m.symbol.endsWith("USDT"))
    .map(m => {
      const p = parseFloat(m.lastPrice);
      const h = parseFloat(m.highPrice24h);
      const l = parseFloat(m.lowPrice24h);
      const v = parseFloat(m.turnover24h);
      const c = parseFloat(m.price24hPcnt);
      if (!isFinite(p) || !isFinite(h) || !isFinite(l) || !isFinite(v) || !isFinite(c)) return null;
      if (p <= 0 || v <= 0) return null;
      const range = Math.max(0, h - l);
      const volPct = range / p;
      const chgAbs = Math.abs(c);
      const score = (v * (0.15 + chgAbs)) * (0.25 + clamp(0, 1, volPct * 6));
      const fr = parseFloat(m.fundingRate);
      return { sym: m.symbol, base: m.symbol.replace("USDT", ""), p, h, l, v, c, volPct, chgAbs, score, funding: isFinite(fr) ? fr : null };
    })
    .filter(Boolean)
    .filter(x => x.v > 1_000_000);

  if (markets.length < 6) return { ok: false, msg: "INSUFFICIENT_MARKETS", data: [] };

  const ranked = markets.sort((a, b) => b.score - a.score);
  const volRank = new Map([...markets].sort((a, b) => b.v - a.v).map((x, i) => [x.sym, i + 1]));
  const top = ranked.slice(0, 60);
  top.sort(() => 0.5 - Math.random());
  const picked = top.slice(0, 12);   // worker.js 1.9.5+: grade 12 candidates, publish the best 6
  const wideSet = new Set(opts.wide ? [...markets].sort((a, b) => b.v - a.v).slice(0, opts.wide).map(m => m.sym) : []);
  if (opts.wide) for (const m of markets) if (wideSet.has(m.sym) && !picked.includes(m)) picked.push(m);

  const out = [];
  for (const x of picked) {
    const rows0 = await getKlines(x.sym);
    let closes = null, highs = null, lows = null;
    if (rows0 && rows0.length > 30) {
      const rows = [...rows0].reverse();
      closes = rows.map(r => parseFloat(r[4])).filter(v => isFinite(v));
      highs = rows.map(r => parseFloat(r[2])).filter(v => isFinite(v));
      lows = rows.map(r => parseFloat(r[3])).filter(v => isFinite(v));
      if (closes.length < 30 || highs.length < 30 || lows.length < 30) closes = highs = lows = null;
    }

    const price = x.p;
    // higher timeframe (4H) trend for multi-timeframe confirmation
    let trend4h = null;
    const k4 = await getKlines(x.sym, "240", 120);
    if (k4 && k4.length > 100) {
      const c4 = [...k4].reverse().map(r => parseFloat(r[4])).filter(v => isFinite(v));
      const a = ema(25, c4), b = ema(99, c4);
      if (a != null && b != null) trend4h = a > b;
    }
    let ema25 = null, ema99 = null, midBB = null, lowBB = null, upBB = null, atr14 = null;
    let low24 = null, high48 = null, low48 = null, rsi14 = null, ema25Prev = null;

    if (closes) {
      ema25 = ema(25, closes);
      ema99 = ema(99, closes);
      ema25Prev = ema(25, closes.slice(0, -6));
      midBB = sma(20, closes);
      const sd = stdev(20, closes);
      if (midBB != null && sd != null) { lowBB = midBB - 2 * sd; upBB = midBB + 2 * sd; }
      atr14 = atr(14, highs, lows, closes);
      rsi14 = rsi(14, closes);
      const last24 = lows.slice(-24);
      low24 = last24.length ? Math.min(...last24) : null;
      const last48h = highs.slice(-48);
      high48 = last48h.length ? Math.max(...last48h) : null;
      const lows48 = lows.slice(-48);
      low48 = lows48.length ? Math.min(...lows48) : null;
    }

    const atrPct = (atr14 && isFinite(atr14)) ? (atr14 / price) : clamp(0.01, 0.05, x.volPct * 0.45);
    const minPB0 = clamp(0.012, 0.040, 0.006 + atrPct * 1.25), maxPB0 = clamp(minPB0 + 0.015, 0.085, 0.020 + atrPct * 2.80);   // pre-1.9.6 zone (v151 track)
    const minPullback = minPB0 * PUB.pb;
    const maxPullback = clamp(minPullback + 0.015, 0.085, 0.020 + atrPct * 2.80) * PUB.pb;   // same as worker.js 1.9.6 / qfsim levels()
    const targetPullback = (minPullback + maxPullback) / 2;
    const e1FromPB = price * (1 - targetPullback);

    let supportBlend = null;
    if (lowBB && ema99 && low24) supportBlend = (lowBB * 0.45) + (ema99 * 0.35) + (low24 * 0.20);
    else if (lowBB && ema25) supportBlend = (lowBB * 0.60) + (ema25 * 0.40);
    else if (ema99 && low24) supportBlend = (ema99 * 0.65) + (low24 * 0.35);

    let e1 = (supportBlend && isFinite(supportBlend)) ? supportBlend : e1FromPB;
    e1 = clamp(price * (1 - maxPullback), price * (1 - minPullback), e1);
    e1 = Math.min(e1, price * 0.999);

    const d = PUB.gap;
    const e2 = e1 * (1 - d);
    const e3 = e2 * (1 - d);
    const avg = mean3(e1, e2, e3);
    const r = PUB.sl;
    const sl = avg * (1 - r);

    let tp1, tp2;
    if (midBB && upBB) {
      tp1 = midBB; tp2 = upBB;
      if (tp1 <= avg) tp1 = avg * 1.001;
      if (tp2 <= tp1) tp2 = tp1 * 1.002;
    } else {
      const g1 = clamp(0.020, 0.060, 0.018 + atrPct * 1.20);
      tp1 = avg * (1 + g1);
      tp2 = avg * (1 + g1 * 1.85);
    }
    if (tp1 < e1 * 1.006) tp1 = e1 * 1.006;   // 1.8.2: LONG TP1 above Entry 1 (same as worker.js)
    if (tp2 <= tp1) tp2 = tp1 * 1.002;
    const highAnchor = Math.max(isFinite(x.h) ? x.h : 0, (high48 && isFinite(high48)) ? high48 : 0, tp2 || 0);
    const tp3 = Math.max(highAnchor, tp2 * (1 + clamp(0.045, 0.140, atrPct * 2.40)));

    // LAB ONLY: SHORT = mirror of the long formula (resistance blend above price, layers up, SL +9%, TP midBB / lowBB / extension)
    let short = null;
    if (midBB && lowBB && upBB && ema99 && isFinite(x.h)) {
      let s1 = upBB * 0.45 + ema99 * 0.35 + x.h * 0.20;
      s1 = Math.max(clamp(price * (1 + minPullback), price * (1 + maxPullback), s1), price * 1.001);
      const s2 = s1 * (1 + d), s3 = s2 * (1 + d), sAvg = mean3(s1, s2, s3);
      let st1 = midBB, st2 = lowBB;
      if (st1 >= s1 * 0.994) st1 = s1 * 0.994;   // TP1 below Entry 1 (same as worker.js 1.5.0)
      if (st2 >= st1) st2 = st1 * 0.998;
      const st3 = Math.min(isFinite(x.l) ? x.l : Infinity, low48 || Infinity, st2, st2 * (1 - clamp(0.045, 0.140, atrPct * 2.40)));
      short = { entries: [s1, s2, s3], avg: sAvg, sl: sAvg * (1 + r), targets: [st1, st2, st3] };
    }

    // 1.5.0: the card shows ONE side — SHORT when the coin's 1H EMA25 < EMA99 (same condition as worker.js)
    const side = (ema25 && ema99 && midBB && lowBB && upBB && ema25 < ema99 && isFinite(x.h)) ? "SHORT" : "LONG";

    // LAB ONLY: v1.5.1 candidate from the weekly sweep — layer gap 2.5%, SL 5%, pullback band ×0.7, all-out at TP1,
    // same side rule as 1.5.0 (the shadow skips LONG while BTC 1H trends up). Same formula otherwise.
    let v151 = null;
    {
      const g = V151.gap, mn = minPB0 * V151.pb, mx = maxPB0 * V151.pb;
      if (side === "SHORT") {
        let s1 = upBB * 0.45 + ema99 * 0.35 + x.h * 0.20;
        s1 = Math.max(clamp(price * (1 + mn), price * (1 + mx), s1), price * 1.001);
        const es = [s1, s1 * (1 + g), s1 * (1 + g) * (1 + g)], a = mean3(...es);
        let t1 = midBB, t2 = lowBB; if (t1 >= s1 * 0.994) t1 = s1 * 0.994; if (t2 >= t1) t2 = t1 * 0.998;
        const t3 = Math.min(isFinite(x.l) ? x.l : Infinity, low48 || Infinity, t2, t2 * (1 - clamp(0.045, 0.140, atrPct * 2.40)));
        v151 = { side, entries: es, avg: a, sl: a * (1 + V151.sl), targets: [t1, t2, t3] };
      } else {
        let l1 = (supportBlend && isFinite(supportBlend)) ? supportBlend : price * (1 - (mn + mx) / 2);
        l1 = Math.min(clamp(price * (1 - mx), price * (1 - mn), l1), price * 0.999);
        const es = [l1, l1 * (1 - g), l1 * (1 - g) * (1 - g)], a = mean3(...es);
        let t1 = midBB || a * (1 + clamp(0.020, 0.060, 0.018 + atrPct * 1.20)), t2 = upBB || t1 * 1.02;
        if (t1 <= a) t1 = a * 1.001; if (t2 <= t1) t2 = t1 * 1.002;
        const t3 = Math.max(isFinite(x.h) ? x.h : 0, high48 || 0, t2, t2 * (1 + clamp(0.045, 0.140, atrPct * 2.40)));
        v151 = { side, entries: es, avg: a, sl: a * (1 - V151.sl), targets: [t1, t2, t3] };
      }
    }

    const pubLv = side === "SHORT" && short ? short : { entries: [e1, e2, e3], avg, sl, targets: [tp1, tp2, tp3] };
    const grade = gradeOf({ side, price, e1: pubLv.entries[0], avg: pubLv.avg, sl: pubLv.sl, tp1: pubLv.targets[0], lowBB, upBB, atrPct });
    out.push({
      sym: x.sym, base: x.base, price, qfVersion: QF_VERSION, side, short, v151, grade,   // long + short levels both kept for lab comparison
      entries: [e1, e2, e3], avg, sl, risk: r * 100,
      targets: [tp1, tp2, tp3],
      ctx: {
        chg24: x.c, turnover: x.v, volRank: volRank.get(x.sym) || 999, volPct: x.volPct,
        atrPct, atr: atr14, rsi: rsi14, ema25, ema99, ema25Prev, midBB, lowBB, upBB, low24, high48,
        high24: x.h, low24h: x.l, low48, trend4h, funding: x.funding,
      },
    });
  }
  const wide = opts.wide ? out.filter(s => wideSet.has(s.sym)) : [];
  if (opts.wide) { const pub = out.filter(s => !wideSet.has(s.sym) || picked.slice(0, 12).some(m => m.sym === s.sym)); out.length = 0; out.push(...pub); }
  out.sort((a, b) => (a.grade || "C").localeCompare(b.grade || "C")); out.splice(6);
  return { ok: true, data: out, wide };
}

/** same as worker.js gradeSignal 1.9.6 (recalibrated for v1.5.1 levels) — keep in sync */
export function gradeOf({ side, price, e1, avg, sl, tp1, lowBB, upBB, atrPct }) {
  const isS = side === "SHORT"; let score = 0;
  const rr = Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl));
  score += rr < 0.8 ? 40 : rr < 1.0 ? 22 : rr < 1.3 ? 12 : 0;
  if (upBB && lowBB && upBB > lowBB) { const raw = (price - lowBB) / (upBB - lowBB), room = isS ? 1 - raw : raw; score += room >= 0.85 ? 30 : room >= 0.7 ? 22 : room >= 0.4 ? 10 : 0; }
  if (atrPct < 0.01) score += 10;
  if (isS) score += 8;
  if (Math.abs(e1 - price) / price > 0.05) score += 5;
  return score >= 70 ? "A" : score >= 39 ? "B" : "C";
}
