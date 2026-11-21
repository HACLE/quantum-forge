// Persistent evaluator for the Optuna optimizer: loads the archive once, then answers one JSON config per stdin line.
// In:  {"set":"train"|"test","reg":"all|bull|bear|crash","cfg":{side,gate,pb,sl,gap,tpk}}   Out: one JSON summary per line.
import readline from "node:readline";
import { labSamples, runCfg, LIVE } from "../lib/qflab.js";
const { K, train, test, cut } = labSamples(+(process.argv[2] || 365));
process.stdout.write(JSON.stringify({ ready: true, cut, train: train.length, test: test.length, live: LIVE }) + "\n");
const pick = (xs, r) => !r || r === "all" ? xs : xs.filter(x => x.reg === r);
readline.createInterface({ input: process.stdin }).on("line", l => {
  try { const q = JSON.parse(l), s = runCfg(K, pick(q.set === "test" ? test : train, q.reg), { exit: "tp1", ...q.cfg });
    process.stdout.write(JSON.stringify({ n: s.tp1N, tp1: s.tp1, tp1Lo: s.tp1Lo, pf: s.pf, avg: s.avg, fill: s.fill, signals: s.signals }) + "\n");
  } catch (e) { process.stdout.write(JSON.stringify({ error: String(e) }) + "\n"); }
});
