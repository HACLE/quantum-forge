// Long-history backtest of QF v1.5.0 on the local candle archive (sim/data/candles.db).
// Usage: node --no-warnings tools/qf-backtest-1y.mjs [days=365] [out.json]
// Replays QF every 6h: top-60 by QF score, 6 random coins (seeded), levels from data up to t only, walk forward 1H.
import fs from "node:fs";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";

const days = +(process.argv[2] || 365), outFile = process.argv[3];
const H = 3600000;
const { K, samples: raw, btc } = buildSamples(days);
const samples = raw.map(x => ({ ...x, sig: { ...x.I, ...levels(x.I, DEFAULT) } }));

const base = { exit: "ladder", sl: "qf", ttl: 24, hold: 72 };
const run = (pickLv, v, filter = () => true) => samples.filter(filter).map(x => ({ ...simulate(K[x.s], x.i, pickLv(x.sig), x.sig.atr, v), x }));
const PUB = x => x.pub, LONG = x => x.long, SHORT = x => x.short;

const pubL = run(PUB, base), pubT = run(PUB, { ...base, exit: "tp1" });
const variants = {
  "v1.5.0 as published (ladder)": pubL,
  "v1.5.0 as published, all-out TP1": pubT,
  "v1.5.0, ATR stop 2x": run(PUB, { ...base, sl: "atr" }),
  "LONG on every coin (1.4.4)": run(LONG, base),
  "SHORT on every coin": run(SHORT, base),
  "v1.5.0 + skip LONG when BTC up": run(PUB, base, x => !(x.sig.side === "LONG" && x.btcUp)),
  "v1.5.0 + skip SHORT when BTC down": run(PUB, base, x => !(x.sig.side === "SHORT" && !x.btcUp)),
};
const sumV = Object.fromEntries(Object.entries(variants).map(([k, v]) => [k, summarize(v)]));

const by = (rs, f) => { const m = {}; for (const r of rs) { const k = f(r); (m[k] = m[k] || []).push(r); } return Object.fromEntries(Object.entries(m).sort().map(([k, v]) => [k, summarize(v)])); };
const month = r => new Date(r.x.T + 7 * H).toISOString().slice(0, 7);
const cut = samples.length ? samples[Math.floor(samples.length * 0.75)].T : 0;
const out = {
  at: Date.now(), version: "1.5.0", days, coins: Object.keys(K).length, samples: samples.length,
  from: btc[0][0], to: btc[btc.length - 1][0], btcUpShare: samples.filter(x => x.btcUp).length / Math.max(1, samples.length),
  variants: sumV,
  pubBySide: by(pubL, r => r.x.sig.side),
  pubByBtc: by(pubL, r => (r.x.sig.side) + " · BTC " + (r.x.btcUp ? "up" : "down")),
  pubByMonth: by(pubL, month),
  outOfSample: { cutoff: cut, inSample: summarize(pubL.filter(r => r.x.T < cut)), lastQuarter: summarize(pubL.filter(r => r.x.T >= cut)) },
};
if (outFile) fs.writeFileSync(outFile, JSON.stringify(out));
console.log(JSON.stringify(out, null, 1));
