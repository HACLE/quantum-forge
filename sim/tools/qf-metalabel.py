# Meta-labeling lab: QF keeps the side; a gradient-boosting model (sklearn HistGB = LightGBM-style) learns P(win | filled)
# from older signals and skips the weakest ones. Walk-forward with a 4-day embargo (TTL 24h + hold 72h) so no label leaks.
# Input: data/lab/metalabel.csv (tools/qf-metalabel-export.mjs). Output: data/lab/metalabel.json — lab evidence only, never worker.js.
# Usage: sim/.venv/bin/python tools/qf-metalabel.py            → walk-forward report
#        ... qf-metalabel.py --fit     → train ONE frozen model on all rows → data/lab/metalabel-model.pkl (shadow forward test)
#        ... qf-metalabel.py --score   → stdin: JSON list of feature dicts, stdout: JSON list of {p, keep}
import csv, json, math, os, pickle, sys
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

FEAT = ["isS", "reg", "btc4", "btc24", "rr", "dist", "pos", "atrPct", "rank", "emaGap", "pos24", "hour", "g183"]
EMBARGO = 96 * 3600 * 1000
FOLDS, SKIP = 6, 0.30          # 6 sequential test blocks over the newest 60%; skip the 30% lowest-P signals (fixed up front)
MODEL = "data/lab/metalabel-model.pkl"
new_clf = lambda: HistGradientBoostingClassifier(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=40, l2_regularization=1.0, random_state=0)

if "--score" in sys.argv:
    m = pickle.load(open(MODEL, "rb"))
    q = json.load(sys.stdin)
    p = m["clf"].predict_proba(np.array([[float(f[k]) for k in FEAT] for f in q]).reshape(-1, len(FEAT)))[:, 1] if q else []
    print(json.dumps([{"p": round(float(v), 4), "keep": bool(v >= m["thr"]), "model": m["at"]} for v in p])); sys.exit()

rows = list(csv.DictReader(open("data/lab/metalabel.csv")))
rows.sort(key=lambda r: int(r["T"]))
T = np.array([int(r["T"]) for r in rows]); X = np.array([[float(r[k]) for k in FEAT] for r in rows])
fill = np.array([int(r["filled"]) for r in rows]); ret = np.array([float(r["ret"]) for r in rows])


def stats(m):
    f = m & (fill == 1); r = ret[m]; w = ret[f]
    gain, loss = w[w > 0].sum(), -w[w < 0].sum()
    wins, nf = int((w > 0).sum()), int(f.sum())
    lb = None
    if nf:  # Wilson lower bound of win rate | filled
        p, z = wins / nf, 1.96
        lb = (p + z*z/(2*nf) - z*math.sqrt(p*(1-p)/nf + z*z/(4*nf*nf))) / (1 + z*z/nf)
    return {"n": int(m.sum()), "filled": nf, "wr": round(wins / nf * 100, 1) if nf else None, "wrLB": round(lb * 100, 1) if lb is not None else None,
            "perSig": round(r.mean() * 100, 3) if len(r) else None, "sum": round(r.sum() * 100, 1), "pf": round(gain / loss, 2) if loss else None}


if "--fit" in sys.argv:
    tr = fill == 1; clf = new_clf().fit(X[tr], ret[tr] > 0)
    m = {"clf": clf, "thr": float(np.quantile(clf.predict_proba(X[tr])[:, 1], SKIP)), "at": int(T.max()), "n": int(tr.sum()), "feat": FEAT}
    pickle.dump(m, open(MODEL, "wb")); print(f"model: {m['n']} filled signals, thr {m['thr']:.4f}"); sys.exit()

edges = np.linspace(int(len(rows) * 0.4), len(rows), FOLDS + 1).astype(int)
test_all = np.zeros(len(rows), bool); keep = np.zeros(len(rows), bool); prob = np.full(len(rows), np.nan); folds = []
for a, b in zip(edges[:-1], edges[1:]):
    tr = (T < T[a] - EMBARGO) & (fill == 1)
    assert T[tr].max() < T[a] - EMBARGO  # self-check: no training label can overlap the test block
    clf = new_clf()
    clf.fit(X[tr], ret[tr] > 0)
    thr = np.quantile(clf.predict_proba(X[tr])[:, 1], SKIP)   # threshold from TRAIN only
    p = clf.predict_proba(X[a:b])[:, 1]; prob[a:b] = p
    te = np.zeros(len(rows), bool); te[a:b] = True; test_all |= te
    k = te.copy(); k[a:b] = p >= thr; keep |= k
    folds.append({"from": int(T[a]), "to": int(T[b - 1]), "trainFilled": int(tr.sum()), "all": stats(te), "meta": stats(k)})

g = X[:, FEAT.index("g183")]
out = {"at": int(__import__("time").time() * 1000), "signals": len(rows), "skip": SKIP, "folds": folds,
       "oos": {"all": stats(test_all), "gradeA": stats(test_all & (g >= 70)), "gradeAB": stats(test_all & (g >= 45)),
               "meta": stats(keep), "meta+AB": stats(keep & (g >= 45))}}
os.makedirs("data/lab", exist_ok=True)
json.dump(out, open("data/lab/metalabel.json", "w"), indent=1)
print(f"{'OOS (newest 60%)':<12} {'n':>6} {'filled':>7} {'WR%':>6} {'WR-LB':>6} {'ret/sig%':>9} {'sum%':>8} {'PF':>5}")
for k, s in out["oos"].items():
    print(f"{k:<12} {s['n']:>6} {s['filled']:>7} {s['wr'] or 0:>6} {s['wrLB'] or 0:>6} {s['perSig'] or 0:>9} {s['sum']:>8} {s['pf'] or 0:>5}")
print("per fold ret/sig%  all → meta:", " | ".join(f"{f['all']['perSig']}→{f['meta']['perSig']}" for f in folds))
