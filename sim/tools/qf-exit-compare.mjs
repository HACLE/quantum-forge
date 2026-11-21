// Exit-plan study: ladder vs breakeven-after-TP1 vs all-out TP1 on the 1-year archive (published side, filled entries only).
// Usage: node --no-warnings tools/qf-exit-compare.mjs [out.json]   — chosen on 9 months, judged on the last 3 (OOS).
import fs from "node:fs";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";
const { K, samples } = buildSamples(365);
const V = {
  "ladder (live)": { exit: "ladder" },
  "ladder + SL ke entry setelah TP1": { exit: "ladder", be: true },
  "TP1 50% / TP2 + BE": { exit: "tp12", be: true },
  "all-out TP1": { exit: "tp1" },
};
const cut = samples[Math.floor(samples.length * .75)].T, out = { at: Date.now(), cut, n: samples.length, variants: {} };
for (const [name, o] of Object.entries(V)) {
  const rs = samples.map(x => { const L = levels(x.I, DEFAULT), lv = L.pub; return { T: x.T, side: L.side, r: simulate(K[x.s], x.i, lv, x.I.atr, { exit: o.exit, be: !!o.be, sl: "qf", ttl: 24, hold: 72 }) }; });
  const S = a => { const s = summarize(a.map(z => z.r)); return { n: s.trades, fill: s.fill, wr: s.wr, tp1: s.tp1, sl: s.sl, avg: s.avg, perSignal: s.perSignal, pf: s.pf, mdd10: s.mdd10 }; };
  out.variants[name] = { all: S(rs), oos: S(rs.filter(z => z.T >= cut)), long: S(rs.filter(z => z.side !== "SHORT" && z.T >= cut)), short: S(rs.filter(z => z.side === "SHORT" && z.T >= cut)) };
}
const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%";
for (const [k, v] of Object.entries(out.variants)) console.log(k.padEnd(34), "OOS n", v.oos.n, "WR", P(v.oos.wr), "TP1", P(v.oos.tp1), "avg", P(v.oos.avg), "PF", v.oos.pf?.toFixed(2), "DD", P(v.oos.mdd10), "| all WR", P(v.all.wr), "PF", v.all.pf?.toFixed(2));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out));
