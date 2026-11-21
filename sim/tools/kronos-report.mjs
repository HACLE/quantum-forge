// Does the Kronos time-machine score separate good QF signals from bad ones? (reads data/kronos-bt.jsonl)
// Splits signals into thirds by each score and compares actual results; then tests "skip the worst third" as a filter.
// Usage: node --no-warnings tools/kronos-report.mjs [out.json]
import fs from "node:fs";
const rows = fs.readFileSync("data/kronos-bt.jsonl", "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l));
const stat = (rs, key = "ladder") => {
  const f = rs.filter(r => r[key].filled), w = f.filter(r => r[key].net >= 0);
  const gw = w.reduce((a, r) => a + r[key].ret, 0), gl = -f.filter(r => r[key].net < 0).reduce((a, r) => a + r[key].ret, 0);
  return { signals: rs.length, trades: f.length, fill: rs.length ? f.length / rs.length : null, wr: f.length ? w.length / f.length : null,
    avg: f.length ? f.reduce((a, r) => a + r[key].ret, 0) / f.length : null, perSignal: rs.length ? f.reduce((a, r) => a + r[key].ret, 0) / rs.length : null, pf: gl > 0 ? gw / gl : null };
};
const scores = { tp1: r => r.k.tp1, tp1GivenFill: r => r.k.tp1GivenFill ?? 0, fill: r => r.k.fill, drift: r => r.k.drift };
const out = { n: rows.length, all: stat(rows), allTp1: stat(rows, "tp1Exit"), byScore: {}, filters: {} };
for (const [name, fn] of Object.entries(scores)) {
  const s = [...rows].sort((a, b) => fn(a) - fn(b)), t = Math.floor(s.length / 3);
  out.byScore[name] = { low: stat(s.slice(0, t)), mid: stat(s.slice(t, 2 * t)), high: stat(s.slice(2 * t)) };
  const keep = s.slice(t);                                   // skip the worst third
  out.filters[name] = { ladder: stat(keep), tp1Exit: stat(keep, "tp1Exit") };
}
// does Kronos at least know if the entry fills?
const fillHit = rows.filter(r => (r.k.fill >= 0.5) === !!r.ladder.filled).length / rows.length;
out.fillAccuracy = fillHit;
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out));
const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%", F = x => x == null ? "—" : x.toFixed(2);
const line = (n, s) => `${n.padEnd(34)} n ${String(s.signals).padStart(4)} trades ${String(s.trades).padStart(4)} fill ${P(s.fill).padStart(6)} win ${P(s.wr).padStart(6)} avg ${P(s.avg).padStart(6)} /signal ${P(s.perSignal).padStart(6)} PF ${F(s.pf)}`;
console.log(line("ALL v1.5.0 (ladder)", out.all));
for (const [n, b] of Object.entries(out.byScore)) { console.log(`\nby Kronos ${n}:`); for (const k of ["low", "mid", "high"]) console.log(line("  " + k + " third", b[k])); console.log(line("  => skip worst third", out.filters[n].ladder)); }
console.log(`\nKronos says fill>=50% correct in ${P(fillHit)} of signals`);
