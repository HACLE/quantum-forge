# Nightly Optuna walk-forward optimizer for QF entry depth (pb), SL width, ladder gap and TP1 distance (tpk).
# Tunes on TRAIN (older 70%) only, then reports on TEST (newest 30%, unseen) next to the live settings, per side and BTC regime.
# Objective = TP1 Wilson lower bound on train, but only if train PF and avg/trade are >= live (stops "wide SL + tiny TP" gaming)
# and n >= 60. Output: data/lab/optuna.json — proposals only, never written into worker.js.
# Usage: nice -n 15 sim/.venv/bin/python sim/tools/qf-optuna.py [trials=300]
import json, os, subprocess, sys, time
import optuna
optuna.logging.set_verbosity(optuna.logging.WARNING)
SIM = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TRIALS = int(sys.argv[1]) if len(sys.argv) > 1 else 300
ev = subprocess.Popen(["node", "--no-warnings", os.path.join(SIM, "tools", "qf-eval.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, cwd=SIM)
info = json.loads(ev.stdout.readline())
LIVE = info["live"]
def run(st, reg, cfg):
    ev.stdin.write(json.dumps({"set": st, "reg": reg, "cfg": cfg}) + "\n"); ev.stdin.flush()
    return json.loads(ev.stdout.readline())
t0, results = time.time(), []
for side in ["long", "short"]:
    for reg in ["all", "bull", "bear"]:
        base = {"side": side, "gate": "pub", "pb": LIVE["pb"], "sl": LIVE["sl"], "gap": LIVE["gap"], "tpk": 1}
        ltr = run("train", reg, base)
        if not ltr.get("n") or ltr["n"] < 60: continue
        def obj(tr):
            c = {**base, "pb": tr.suggest_float("pb", 0.4, 1.5, step=0.05), "sl": tr.suggest_float("sl", 0.03, 0.10, step=0.005),
                 "gap": tr.suggest_float("gap", 0.01, 0.04, step=0.005), "tpk": tr.suggest_float("tpk", 0.6, 1.4, step=0.05)}
            s = run("train", reg, c)
            if not s.get("n") or s["n"] < 60 or (s.get("pf") or 0) < (ltr.get("pf") or 0) or (s.get("avg") or -1) < (ltr.get("avg") or 0): return 0.0
            return s["tp1Lo"]
        study = optuna.create_study(direction="maximize", sampler=optuna.samplers.TPESampler(seed=42))
        study.enqueue_trial({"pb": base["pb"], "sl": base["sl"], "gap": base["gap"], "tpk": 1.0})
        study.optimize(obj, n_trials=TRIALS)
        bp = study.best_params; best = {**base, **bp}
        lte, bte = run("test", reg, base), run("test", reg, best)
        better = bool(bte.get("n", 0) >= 30 and lte.get("tp1") is not None and bte["tp1Lo"] > lte["tp1"] and (bte.get("pf") or 0) >= (lte.get("pf") or 0) and (bte.get("avg") or -1) >= (lte.get("avg") or 0))
        results.append({"side": side.upper() + " · " + reg, "name": "entry ×%.2f · SL %.1f%% · gap %.1f%% · TP1 ×%.2f" % (bp["pb"], bp["sl"] * 100, bp["gap"] * 100, bp["tpk"]),
                        "cfg": best, "live": lte, "best": bte, "trainBest": study.best_value, "better": better})
        print("%s %s: LIVE test TP1 %s n %s | optuna %s → test TP1 %s (lo %s, n %s) %s" % (side, reg, lte.get("tp1"), lte.get("n"), results[-1]["name"], bte.get("tp1"), bte.get("tp1Lo"), bte.get("n"), "USULAN" if better else ""), flush=True)
ev.stdin.close(); ev.wait()
os.makedirs(os.path.join(SIM, "data", "lab"), exist_ok=True)
json.dump({"at": int(time.time() * 1000), "trials": TRIALS, "cut": info["cut"], "secs": round(time.time() - t0), "results": results,
           "note": "Backtest, bukan jaminan. Dituning di 70% data lama, dinilai di 30% terbaru. USULAN hanya jika Wilson bawah test > TP1 live dan PF/avg tidak turun."},
          open(os.path.join(SIM, "data", "lab", "optuna.json"), "w"))
