"""QF Time Machine backtest: score past QF signals with Kronos, resumable.
For each signal in data/kronos-samples.json: take the coin's last 120 1H bars up to the signal hour (nothing after it),
let Kronos draw N future paths, and measure on those paths: P(E1 fills), P(TP1 before SL), P(TP1 | fill).
Writes one JSON line per signal to data/kronos-bt.jsonl (skips signals already done).
Usage: kronos/.venv/bin/python kronos/tm_backtest.py [paths=12] [hours=48]
"""
import json, os, sys, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import qfk

N = int(sys.argv[1]) if len(sys.argv) > 1 else 12
HRS = int(sys.argv[2]) if len(sys.argv) > 2 else 48
LB = int(sys.argv[3]) if len(sys.argv) > 3 else qfk.LOOKBACK   # >~200h makes Kronos snap back to the window mean
SIM = qfk.SIM
src = json.load(open(os.path.join(SIM, "data", "kronos-samples.json")))
outf = os.path.join(SIM, "data", "kronos-bt.jsonl")
done = set()
if os.path.exists(outf):
    for ln in open(outf):
        try: d = json.loads(ln); done.add((d["sym"], d["t"]))
        except Exception: pass
qfk.predictor()
t0 = time.time(); k = 0
for s in src:
    if (s["sym"], s["t"]) in done: continue
    rows = qfk.bars(s["sym"], s["t"], max(LB, 200))
    if len(rows) < LB or rows[-1][0] != s["t"]: continue
    pp = qfk.paths(rows[-LB:], HRS, N)
    side = -1 if s["side"] == "SHORT" else 1
    o = qfk.odds(pp, s["entries"], s["sl"], s["tp1"], side)
    last = rows[-1][4]; ends = pp[:, -1, 3]
    o["drift"] = float(((ends / last) - 1).mean() * side)          # expected move in the trade's favour
    fut = qfk.bars(s["sym"], s["t"] + 24 * 3600000, 24)            # calibration: real close 24h later inside AI p10-p90?
    if len(fut) == 24 and fut[-1][0] == s["t"] + 24 * 3600000:
        c24 = pp[:, 23, 3]; real = fut[-1][4]
        o["cover24"] = bool(np.percentile(c24, 10) <= real <= np.percentile(c24, 90)); o["dirOk24"] = bool((np.median(c24) > last) == (real > last))
    with open(outf, "a") as f: f.write(json.dumps({**s, "k": o, "paths": N, "hours": HRS, "lookback": LB}) + "\n")
    k += 1
    if k % 10 == 0: print(f"{k + len(done)}/{len(src)} · {(time.time() - t0) / k:.1f}s/signal", flush=True)
print("done", k + len(done))
