"""QF x Kronos helper (lab only).
Loads Kronos-small once and generates N independent future 1H candle paths for a coin,
by batching the same history N times (Kronos' own predict() averages its samples, we want each path).
Vendor code: sim/vendor/Kronos (MIT), weights from Hugging Face NeoQuasar/*.
"""
import os, sys, sqlite3, time
import numpy as np, pandas as pd, torch

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(SIM, "vendor", "Kronos"))
from model import Kronos, KronosTokenizer, KronosPredictor  # noqa: E402

DB = os.path.join(SIM, "data", "candles.db")
LOOKBACK = 120   # hours of history fed to Kronos; with ~400h it regresses hard to the window mean (tested 2026-11-09)
_P = None


def predictor(device=None, size="small"):
    global _P
    if _P is None:
        torch.manual_seed(0)
        tok = KronosTokenizer.from_pretrained("NeoQuasar/Kronos-Tokenizer-base")
        mdl = Kronos.from_pretrained(f"NeoQuasar/Kronos-{size}")
        tok.eval(); mdl.eval()
        _P = KronosPredictor(mdl, tok, device=device, max_context=512)
    return _P


def bars(sym, end_ms=None, n=400, db=DB):
    """last n closed 1H bars of sym up to end_ms (inclusive), oldest first, from the local archive"""
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    q = "SELECT t,o,h,l,c,v,q FROM k1h WHERE sym=? AND t<=? ORDER BY t DESC LIMIT ?"
    rows = con.execute(q, (sym, end_ms or 2**62, n)).fetchall()[::-1]
    con.close()
    return rows


def paths(rows, pred_len=72, n_paths=16, T=1.0, top_p=0.9):
    """only the last LOOKBACK rows are used · rows: [[t,o,h,l,c,v,q],...] oldest first -> array (n_paths, pred_len, 4) of OHLC"""
    P = predictor()
    rows = rows[-LOOKBACK:]
    df = pd.DataFrame(rows, columns=["t", "open", "high", "low", "close", "volume", "amount"])
    ts = pd.to_datetime(df["t"], unit="ms")
    y_ts = pd.Series(pd.date_range(ts.iloc[-1] + pd.Timedelta(hours=1), periods=pred_len, freq="h"))
    x = df[["open", "high", "low", "close", "volume", "amount"]]
    with torch.no_grad():
        out = P.predict_batch([x] * n_paths, [ts] * n_paths, [y_ts] * n_paths, pred_len=pred_len,
                              T=T, top_p=top_p, sample_count=1, verbose=False)
    return np.stack([o[["open", "high", "low", "close"]].values for o in out])


def odds(pths, entries, sl, tp1, side=1):
    """per path: fill E1? then TP1 before SL? -> dict of probabilities (worst case: SL first inside a bar)"""
    n = len(pths); filled = tp = sl_hit = 0
    for p in pths:
        H, L = p[:, 1], p[:, 2]
        f = False; res = None
        for i in range(len(p)):
            fav, bad = (H[i], L[i]) if side > 0 else (L[i], H[i])
            if not f and (bad <= entries[0] if side > 0 else bad >= entries[0]): f = True
            if not f: continue
            if (bad <= sl if side > 0 else bad >= sl): res = "sl"; break
            if (fav >= tp1 if side > 0 else fav <= tp1): res = "tp"; break
        filled += f; tp += res == "tp"; sl_hit += res == "sl"
    return {"fill": filled / n, "tp1": tp / n, "sl": sl_hit / n, "tp1GivenFill": tp / filled if filled else None}


if __name__ == "__main__":
    t0 = time.time(); P = predictor(); print("loaded", P.device, f"{time.time()-t0:.1f}s")
    r = bars("BTCUSDT")
    t0 = time.time(); pp = paths(r, 72, 16); dt = time.time() - t0
    last = r[-1][4]
    ends = pp[:, -1, 3]
    print(f"BTC last close {last:.0f} · 16 paths x 72h in {dt:.1f}s · 72h close median {np.median(ends):.0f} "
          f"(p10 {np.percentile(ends,10):.0f} / p90 {np.percentile(ends,90):.0f}) · up in {np.mean(ends>last)*100:.0f}% of paths")
