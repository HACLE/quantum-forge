// Revisions #4–#6 check: SL width, entry depth (pullback) and layer gap, per published side, with the 1.9.5 exit rule (all-out TP1).
// 1-year archive, judged on the last 3 months (unseen). Usage: node --no-warnings tools/qf-param-check.mjs [out.json]
import fs from "node:fs";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";
const { K, samples } = buildSamples(365);
const V = { "live (gap 1.75%, SL 9%, pullback ×1)": {}, "SL 7%": { sl: 0.07 }, "SL 5%": { sl: 0.05 }, "entry lebih dangkal (pullback ×0.7)": { pb: 0.7 },
  "entry lebih dalam (pullback ×1.3)": { pb: 1.3 }, "layer gap 2.5%": { gap: 0.025 }, "SL 5% + gap 2.5% + pullback ×0.7 (v1.5.1)": { sl: 0.05, gap: 0.025, pb: 0.7 } };
const cut = samples[Math.floor(samples.length * .75)].T, out = { at: Date.now(), cut, variants: {} };
const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%";
for (const [name, o] of Object.entries(V)) {
  const rs = samples.filter(x => x.T >= cut).map(x => { const L = levels(x.I, { ...DEFAULT, ...o }); return { side: L.side, r: simulate(K[x.s], x.i, L.pub, x.I.atr, { exit: "tp1", sl: "qf", ttl: 24, hold: 72 }) }; });
  const S = a => { const s = summarize(a.map(z => z.r)); return { signals: s.signals, n: s.trades, fill: s.fill, wr: s.wr, sl: s.sl, perSignal: s.perSignal, pf: s.pf, mdd10: s.mdd10 }; };
  const v = out.variants[name] = { all: S(rs), long: S(rs.filter(z => z.side !== "SHORT")), short: S(rs.filter(z => z.side === "SHORT")) };
  for (const k of ["all", "long", "short"]) console.log((name + " · " + k).padEnd(52), "n", String(v[k].n).padStart(4), "fill", P(v[k].fill), "WR", P(v[k].wr), "SL", P(v[k].sl), "ret/sinyal", P(v[k].perSignal), "PF", v[k].pf?.toFixed(2), "DD", P(v[k].mdd10));
}
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out));
