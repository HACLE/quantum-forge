// Usage (from project root): node sim/tools/qf-backtest.mjs "$PWD" majors   — or "hot" for current top-volume coins
// Historical replay of worker.js v1.4.3 handleGlobalScan on Bybit 1H data.
// At each replay time t: rebuild 24h ticker stats from klines, select 6 coins exactly like QF,
// compute entries/SL/TPs with data up to t only, then walk forward bar by bar.
const root = process.argv[2];
const { clamp, rand, mean3, sma, stdev, ema, atr } = await import(root + "/sim/lib/indicators.js");

const BY = "https://api.bybit.com/v5/market";
const j = async u => (await fetch(u)).json();
const sleep = ms => new Promise(r => setTimeout(r, ms));

const tick = await j(`${BY}/tickers?category=linear`);
const MAJORS = ["BTCUSDT","ETHUSDT","SOLUSDT","XRPUSDT","DOGEUSDT","ADAUSDT","LINKUSDT","AVAXUSDT","DOTUSDT","LTCUSDT","BCHUSDT","TRXUSDT","NEARUSDT","APTUSDT","ARBUSDT","OPUSDT","SUIUSDT","UNIUSDT","AAVEUSDT","ATOMUSDT","FILUSDT","INJUSDT","TIAUSDT","SEIUSDT","ETCUSDT","XLMUSDT","HBARUSDT","ICPUSDT","LDOUSDT","WLDUSDT"];
const universe = process.argv[3] === "majors" ? MAJORS : tick.result.list.filter(m => m.symbol.endsWith("USDT") && +m.turnover24h > 20e6)
  .sort((a, b) => b.turnover24h - a.turnover24h).slice(0, 70).map(m => m.symbol);
if (!universe.includes("BTCUSDT")) universe.unshift("BTCUSDT");

const K = {};
for (const s of universe) {
  const r = await j(`${BY}/kline?category=linear&symbol=${s}&interval=60&limit=1000`);
  const rows = (r.result && r.result.list || []).map(x => x.map(Number)).reverse(); // [t,o,h,l,c,v,turnover]
  if (rows.length >= 900) K[s] = rows;
  await sleep(60);
}
const syms = Object.keys(K);
const N = Math.min(...syms.map(s => K[s].length));
for (const s of syms) K[s] = K[s].slice(-N);
console.error(`coins ${syms.length}, bars ${N} (${(N / 24).toFixed(0)} days)`);

const FEE = 0.0002 * 2 + 0.00055 * 0;   // maker in / maker out (SL adds taker below)
function signalAt(s, t) {
  const rows = K[s].slice(Math.max(0, t - 199), t + 1);
  const closes = rows.map(r => r[4]), highs = rows.map(r => r[2]), lows = rows.map(r => r[3]);
  const last24 = rows.slice(-24);
  const p = closes[closes.length - 1], h = Math.max(...last24.map(r => r[2])), l = Math.min(...last24.map(r => r[3]));
  const ema25 = ema(25, closes), ema99 = ema(99, closes), midBB = sma(20, closes), sd = stdev(20, closes);
  const lowBB = midBB - 2 * sd, upBB = midBB + 2 * sd, atr14 = atr(14, highs, lows, closes);
  const low24 = Math.min(...lows.slice(-24)), high48 = Math.max(...highs.slice(-48));
  const volPct = (h - l) / p;
  const atrPct = atr14 ? atr14 / p : clamp(0.01, 0.05, volPct * 0.45);
  const minPB = clamp(0.012, 0.040, 0.006 + atrPct * 1.25), maxPB = clamp(minPB + 0.015, 0.085, 0.020 + atrPct * 2.80);
  const V144 = process.env.QF_VERSION !== "1.4.3";   // default: current worker.js (1.4.4 deterministic)
  let e1 = p * (1 - (V144 ? (minPB + maxPB) / 2 : rand(minPB, maxPB)));
  const blend = lowBB * 0.45 + ema99 * 0.35 + low24 * 0.20;
  if (isFinite(blend) && (V144 || Math.random() < 0.62)) e1 = V144 ? blend : blend * (1 + rand(-0.004, 0.002));
  e1 = Math.min(clamp(p * (1 - maxPB), p * (1 - minPB), e1), p * 0.999);
  const d = V144 ? 0.0175 : rand(0.015, 0.020), e2 = e1 * (1 - d), e3 = e2 * (1 - d), avg = mean3(e1, e2, e3);
  const r = V144 ? 0.09 : rand(0.08, 0.10), sl = avg * (1 - r);
  let tp1 = midBB, tp2 = upBB; if (tp1 <= avg) tp1 = avg * 1.001; if (tp2 <= tp1) tp2 = tp1 * 1.002;
  const tp3 = Math.max(h, high48, tp2, tp2 * (1 + clamp(0.045, 0.140, atrPct * 2.40)));
  const high24 = Math.max(...highs.slice(-24)), low48 = Math.min(...lows.slice(-48));
  return { s, t, p, dir: 1, entries: [e1, e2, e3], avg, sl, tps: [tp1, tp2, tp3], atr: atr14, trendUp: ema25 > ema99, rsiish: (p - lowBB) / (upBB - lowBB),
    short: shortLevels({ p, h, l, ema99, midBB, lowBB, upBB, high24, low48, atrPct, minPB, maxPB, s, t, atr14 }) };
}

// SHORT = exact mirror of the long formula: entries at a resistance blend ABOVE price, layers going up,
// SL 9% above avg, TP1 = midBB, TP2 = lower BB, TP3 = 48h-low / ATR extension below TP2.
function shortLevels({ p, h, l, ema99, midBB, lowBB, upBB, high24, low48, atrPct, minPB, maxPB, s, t, atr14 }) {
  let e1 = p * (1 + (minPB + maxPB) / 2);
  const blend = upBB * 0.45 + ema99 * 0.35 + high24 * 0.20;
  if (isFinite(blend)) e1 = blend;
  e1 = Math.max(clamp(p * (1 + minPB), p * (1 + maxPB), e1), p * 1.001);
  const d = 0.0175, e2 = e1 * (1 + d), e3 = e2 * (1 + d), avg = mean3(e1, e2, e3);
  const sl = avg * (1 + 0.09);
  let tp1 = midBB, tp2 = lowBB; if (tp1 >= e1 * 0.994) tp1 = e1 * 0.994; if (tp2 >= tp1) tp2 = tp1 * 0.998;
  const tp3 = Math.min(l, low48, tp2, tp2 * (1 - clamp(0.045, 0.140, atrPct * 2.40)));
  return { s, t, p, dir: -1, entries: [e1, e2, e3], avg, sl, tps: [tp1, tp2, tp3], atr: atr14 };
}

// walk forward. variant: {exit:"ladder"|"tp1", sl:"qf"|"atr", ttl:24, hold:72}
function simulate(sig, v) {
  const rows = K[sig.s];
  const legs = sig.entries.map(px => ({ px, f: false }));
  let qty = 0, cost = 0, closedQty = 0, pnl = 0, fees = 0, tpHit = 0, openedAt = -1, deepest = 0;
  const plannedAvg = sig.avg;
  const D = sig.dir || 1;                                   // +1 long, -1 short
  const below = (a, b) => D > 0 ? a <= b : a >= b;          // price moved against/into level for this side
  let sl = v.sl === "atr" ? (D > 0 ? Math.max(plannedAvg - 2 * sig.atr, plannedAvg * 0.9) : Math.min(plannedAvg + 2 * sig.atr, plannedAvg * 1.1)) : sig.sl;
  const tps = v.exit === "tp1" ? [[sig.tps[0], 1]] : [[sig.tps[0], 1 / 3], [sig.tps[1], 1 / 3], [sig.tps[2], 1]];
  for (let i = sig.t + 1; i < Math.min(rows.length, sig.t + 1 + v.hold); i++) {
    const [, o, H, L, c] = rows[i];
    const h = D > 0 ? H : L, l = D > 0 ? L : H;              // h = favourable extreme, l = adverse extreme
    if (qty === 0 && closedQty === 0) {
      if (i - sig.t > v.ttl) return { filled: false, reason: "EXPIRED" };
      if (below(sig.tps[2], h) && !below(l, legs[0].px)) return { filled: false, reason: "MISSED" };
    }
    // fills (unit notional per leg = 1/3)
    if (tpHit === 0) for (const [k, lg] of legs.entries()) if (!lg.f && below(l, lg.px)) { lg.f = true; const q = (1 / 3) / lg.px; qty += q; cost += q * lg.px; fees += (1 / 3) * 0.0002; deepest = k + 1; if (openedAt < 0) openedAt = i; }
    if (qty <= 0) continue;
    const avg = cost / (qty + closedQty === 0 ? 1 : (qty + closedQty)) ;
    const avgE = cost / legs.filter(x => x.f === true).reduce((s, x) => s + (1 / 3) / x.px, 0);
    // worst case inside a bar: stop before targets
    if (below(l, sl)) { pnl += (sl - avgE) * qty * D; fees += sl * qty * 0.00055; closedQty += qty; qty = 0; break; }
    const filledQty = legs.filter(x => x.f === true).reduce((s, x) => s + (1 / 3) / x.px, 0);
    for (let k = tpHit; k < tps.length; k++) {
      if (below(h, tps[k][0]) && h !== tps[k][0] || qty <= 0) break;
      const q = k === tps.length - 1 ? qty : Math.min(qty, filledQty * tps[k][1]);
      pnl += (tps[k][0] - avgE) * q * D; fees += tps[k][0] * q * 0.0002; qty -= q; closedQty += q; tpHit = k + 1;
      if (k === 0) for (const lg of legs) if (!lg.f) lg.f = "x";
    }
    if (qty <= 1e-12) break;
    if (i === Math.min(rows.length, sig.t + 1 + v.hold) - 1) { pnl += (c - avgE) * qty * D; fees += c * qty * 0.00055; closedQty += qty; qty = 0; }
  }
  const filledN = legs.filter(x => x.f === true).length;
  if (!filledN) return { filled: false, reason: "EXPIRED" };
  if (qty > 0) { const c = rows[rows.length - 1][4]; const avgE = cost / legs.filter(x => x.f === true).reduce((s, x) => s + (1 / 3) / x.px, 0); pnl += (c - avgE) * qty * D; qty = 0; }
  const margin = filledN / 3;                    // notional actually deployed (1x)
  const net = pnl - fees;
  const reason = tpHit === 3 || (v.exit === "tp1" && tpHit === 1) ? "TP" + (v.exit === "tp1" ? 1 : 3) : tpHit ? `TP${tpHit}+exit` : "SL/hold";
  return { filled: true, net, ret: net / margin, tpHit, legs: filledN, reason, slHit: net < 0 && tpHit === 0 };
}

// replay: every 6 hours, QF picks 6 coins (top 60 by QF score, shuffled)
const samples = [];
for (let t = 210; t < N - 80; t += 6) {
  const cands = syms.map(s => {
    const r = K[s].slice(t - 23, t + 1), p = r[23][4];
    const h = Math.max(...r.map(x => x[2])), l = Math.min(...r.map(x => x[3])), v = r.reduce((a, x) => a + x[6], 0), c = p / r[0][1] - 1;
    const volPct = (h - l) / p, score = (v * (0.15 + Math.abs(c))) * (0.25 + clamp(0, 1, volPct * 6));
    return { s, score, v };
  }).filter(x => x.v > 1e6).sort((a, b) => b.score - a.score).slice(0, 60).sort(() => Math.random() - 0.5).slice(0, 6);
  const btc = K.BTCUSDT.slice(t - 199, t + 1).map(r => r[4]);
  const btcUp = ema(25, btc) > ema(99, btc), btc24 = btc[btc.length - 1] / btc[btc.length - 25] - 1;
  for (const c of cands) samples.push({ sig: signalAt(c.s, t), btcUp, btc24 });
}

function report(name, v, filter = () => true, side = "long") {
  const rs = samples.filter(filter).map(x => ({ ...simulate(side === "short" ? x.sig.short : x.sig, v), x }));
  const f = rs.filter(r => r.filled), w = f.filter(r => r.net >= 0);
  const gw = w.reduce((a, r) => a + r.ret, 0), gl = -f.filter(r => r.net < 0).reduce((a, r) => a + r.ret, 0);
  const avg = f.reduce((a, r) => a + r.ret, 0) / f.length;
  const tp = k => f.filter(r => r.tpHit >= k).length / f.length;
  const deep = f.filter(r => r.legs >= 2), e1 = f.filter(r => r.legs === 1);
  const wr = a => a.length ? (a.filter(r => r.net >= 0).length / a.length * 100).toFixed(0) + "%" : "-";
  return {
    variant: name, signals: rs.length, fillRate: (f.length / rs.length * 100).toFixed(0) + "%", trades: f.length,
    winRate: wr(f), avgRetPerTrade1x: (avg * 100).toFixed(2) + "%", profitFactor: (gw / gl).toFixed(2),
    reachTP1: (tp(1) * 100).toFixed(0) + "%", reachTP2: (tp(2) * 100).toFixed(0) + "%", reachTP3: (tp(3) * 100).toFixed(0) + "%",
    slRate: (f.filter(r => r.slHit).length / f.length * 100).toFixed(0) + "%",
    wrE1only: wr(e1), wrDeepFill: wr(deep), deepShare: (deep.length / f.length * 100).toFixed(0) + "%",
    worst: (Math.min(...f.map(r => r.ret)) * 100).toFixed(1) + "%",
  };
}
const base = { exit: "ladder", sl: "qf", ttl: 24, hold: 72 };
const out = [
  report("QF as-is (ladder 1/3, SL 8-10%)", base),
  report("QF + BTC uptrend filter", base, x => x.btcUp),
  report("QF in BTC downtrend only", base, x => !x.btcUp),
  report("QF, all-out at TP1", { ...base, exit: "tp1" }),
  report("QF, ATR stop (2xATR)", { ...base, sl: "atr" }),
  report("QF + BTC filter + TP1 + ATR stop", { ...base, exit: "tp1", sl: "atr" }, x => x.btcUp),
  report("SHORT mirror (ladder, SL 9%)", base, undefined, "short"),
  report("SHORT, all-out at TP1", { ...base, exit: "tp1" }, undefined, "short"),
  report("SHORT in BTC uptrend only", base, x => x.btcUp, "short"),
  report("SHORT in BTC downtrend only", base, x => !x.btcUp, "short"),
  report("SHORT, coin 1H trend down only", base, x => !x.sig.trendUp, "short"),
  report("SHORT, ATR stop (2xATR)", { ...base, sl: "atr" }, undefined, "short"),
];
// leverage view on the as-is variant
const asIs = samples.map(x => simulate(x.sig, base)).filter(r => r.filled);
const liq = lev => (asIs.filter(r => r.ret <= -(1 / lev - 0.005)).length / asIs.length * 100).toFixed(0) + "%";
if (process.argv[4]) (await import("node:fs")).writeFileSync(process.argv[4], JSON.stringify({ at: Date.now(), version: process.env.QF_VERSION || "1.4.4", universe: process.argv[3] || "hot", days: (N / 24).toFixed(0), coins: syms.length, out }));
console.log(JSON.stringify({ days: (N / 24).toFixed(0), coins: syms.length, out, liqShareIfLev: { "5x": liq(5), "10x": liq(10) } }, null, 1));
