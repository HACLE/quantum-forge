"""FORGE VISION engine (runs on the Mac mini, localhost only).
For a coin: last closed 1H candles from Bybit -> Kronos-small draws AI futures, and a block-bootstrap
"replay" draws 1,000 futures from the coin's own last 30 days. Paths are cached per coin per hour;
odds for a card's levels (E1 / TP1 / SL) are computed per request on all cached paths.

GET /vision?sym=ETH&side=SHORT&e1=..&sl=..&tp1=..   -> {status:"ready", ...} or {status:"computing", eta}
GET /health
Simulation, not a prediction. Lab/product glue: sim/server.js proxies /api/vision here (secret header).
"""
import json, os, sys, threading, time, queue, urllib.request, math
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import qfk  # noqa: E402

PORT = int(os.environ.get("VISION_PORT", "8792"))
N_AI = int(os.environ.get("VISION_AI_PATHS", "64"))
N_RP = 1000
HRS = 48
TTL = 3600
cache, pending, lock = {}, {}, threading.Lock()
jobs = queue.Queue()
stats = {"served": 0, "computed": 0, "lastSecs": None, "startedAt": time.time()}


def bybit_bars(sym, n=760):
    url = f"https://api.bybit.com/v5/market/kline?category=linear&symbol={sym}&interval=60&limit={min(1000, n + 1)}"
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "qf-forge-vision"}), timeout=12) as r:
        lst = json.load(r)["result"]["list"]
    rows = [[int(x[0]), float(x[1]), float(x[2]), float(x[3]), float(x[4]), float(x[5]), float(x[6])] for x in lst][::-1]
    return rows[:-1]  # drop the hour still forming


def replay(rows, n=N_RP, hrs=HRS, block=6, seed=None):
    """block bootstrap of the last 30 days: each future hour copies a real hour's moves (open gap, high, low, close vs prev close)"""
    a = np.array(rows[-721:], dtype=float)
    pc = a[:-1, 4]; o, h, l, c = a[1:, 1] / pc, a[1:, 2] / pc, a[1:, 3] / pc, a[1:, 4] / pc
    m = len(c); rng = np.random.default_rng(seed)
    out = np.empty((n, hrs, 3)); last = np.full(n, a[-1, 4])
    for k in range(0, hrs, block):
        st = rng.integers(0, m - block, n)
        for j in range(min(block, hrs - k)):
            i = st + j
            out[:, k + j, 0] = last * h[i]; out[:, k + j, 1] = last * l[i]; out[:, k + j, 2] = last * c[i]
            last = out[:, k + j, 2]
    return out


def compute(sym):
    t0 = time.time()
    rows = bybit_bars(sym)
    if len(rows) < 200: raise RuntimeError("not enough history")
    ai = qfk.paths(rows, HRS, N_AI)[:, :, 1:]          # (n, hrs, [h,l,c])
    rp = replay(rows, seed=rows[-1][0] // 3600000)
    stats["computed"] += 1; stats["lastSecs"] = round(time.time() - t0, 1)
    return {"t": rows[-1][0], "at": time.time(), "hist": [r[:6] for r in rows[-168:]], "ai": ai, "rp": rp, "secs": stats["lastSecs"]}


def worker():
    qfk.predictor()
    while True:
        sym = jobs.get()
        try:
            res = compute(sym)
            with lock: cache[sym] = res
        except Exception as e:
            with lock: cache[sym] = {"error": str(e)[:120], "at": time.time()}
        finally:
            with lock: pending.pop(sym, None)
            if qfk.torch.backends.mps.is_available(): qfk.torch.mps.empty_cache()  # MPS keeps ~6 GB of buffers per run otherwise


def odds(p, side, e1, sl, tp1):
    """vectorised: per path fill E1 -> TP1 or SL first (SL first when both inside one hour = worst case)"""
    H, L = p[:, :, 0], p[:, :, 1]
    fav, bad = (H, L) if side > 0 else (-L, -H)
    E, S, T = (e1, sl, tp1) if side > 0 else (-e1, -sl, -tp1)
    n, hrs = H.shape; idx = np.arange(hrs)
    fill_at = np.where((bad <= E).any(1), (bad <= E).argmax(1), hrs)
    after = idx[None, :] >= fill_at[:, None]
    sl_hit = after & (bad <= S); tp_hit = after & (fav >= T)
    first_sl = np.where(sl_hit.any(1), sl_hit.argmax(1), hrs + 1)
    first_tp = np.where(tp_hit.any(1), tp_hit.argmax(1), hrs + 1)
    filled = fill_at < hrs
    tp = filled & (first_tp < first_sl); slf = filled & (first_sl <= first_tp) & (first_sl <= hrs)
    f = filled.mean()
    return {"fill": float(f), "tp1": float(tp.mean()), "sl": float(slf.mean()), "open": float((filled & ~tp & ~slf).mean()),
            "tp1GivenFill": float(tp.sum() / filled.sum()) if filled.any() else None}


def summary(p, now, side):
    c = p[:, :, 2]; out = {}
    for h in (24, HRS):
        x = c[:, h - 1]
        out[str(h)] = {"pUp": float((x > now).mean()), "p10": float(np.percentile(x, 10)), "p50": float(np.percentile(x, 50)), "p90": float(np.percentile(x, 90))}
    band = np.percentile(c, [10, 50, 90], axis=0)
    out["band"] = [[sig(v) for v in row] for row in band]
    return out


def sig(v): return float(f"{v:.6g}")


# Measured on real Bybit 1H candles, 72 coins, every 6h, fixed rules (tools/vision-check.mjs, data/vision-check.json).
# Only the upside events showed a reversal edge, and only out-of-sample; downside events showed none. Shown as info, never as a trade call.
EVIDENCE = {"falseBreakUp": "OOS 61.8% lebih rendah +24h vs 51.8% normal (n=275); in-sample hanya 54.8% vs 53.0%",
            "falseBreakDown": "tidak ada edge terukur (49.5% vs 48.2% normal, n=289)",
            "sweepHigh": "OOS 60.8% lebih rendah +24h vs 51.8% normal (n=306); in-sample hanya 55.7% vs 53.0%",
            "sweepLow": "tidak ada edge terukur (45.7% vs 48.2% normal, n=265)"}


def detect(hist):
    """false break / liquidity sweep on the LAST CLOSED candle. hist rows = [t,o,h,l,c,v]. Same rules as tools/vision-check.mjs."""
    if len(hist) < 50: return []
    a = np.array(hist, dtype=float); c = a[-1]; prev = a[-49:-1]
    prevHi, prevLo = prev[:, 2].max(), prev[:, 3].min(); hi24, lo24 = prev[-24:, 2].max(), prev[-24:, 3].min()
    pc = a[-15:-1, 4]; tr = np.maximum.reduce([a[-14:, 2] - a[-14:, 3], abs(a[-14:, 2] - pc), abs(a[-14:, 3] - pc)]); atr = tr.mean()
    vq = a[:, 5] * a[:, 4]; vAvg = vq[-25:-1].mean(); vNow = vq[-1]; rng = (c[2] - c[3]) or 1e-12
    ev = []
    if c[2] > prevHi and c[4] < prevHi and (c[2] - max(c[1], c[4])) / rng >= 0.5: ev.append({"type": "falseBreakUp", "lean": "DOWN", "level": sig(prevHi)})
    if c[3] < prevLo and c[4] > prevLo and (min(c[1], c[4]) - c[3]) / rng >= 0.5: ev.append({"type": "falseBreakDown", "lean": "UP", "level": sig(prevLo)})
    if c[2] > hi24 + 0.25 * atr and c[4] < hi24 and vNow >= 2 * vAvg: ev.append({"type": "sweepHigh", "lean": "DOWN", "level": sig(hi24)})
    if c[3] < lo24 - 0.25 * atr and c[4] > lo24 and vNow >= 2 * vAvg: ev.append({"type": "sweepLow", "lean": "UP", "level": sig(lo24)})
    for e in ev: e["evidence"] = EVIDENCE[e["type"]]; e["edge"] = e["type"] in ("falseBreakUp", "sweepHigh")
    return ev


def ema(n, x):
    k = 2 / (n + 1); e = x[0]
    for v in x[1:]: e = v * k + e * (1 - k)
    return e


def scan_summary(c, now):
    """plain-language read for the UI. Ranges come from the REPLAY (calibrated: real +24h inside p10-p90 79% of the time on 594
    past QF signals); the Kronos AI band held it only 36%, so it is too narrow to quote as a range. Direction from either is ~coin flip."""
    closes = [r[4] for r in c["hist"]]
    up = ema(25, closes) > ema(99, closes)
    rp24 = np.percentile(c["rp"][:, 23, 2], [10, 50, 90]); width = (rp24[2] - rp24[0]) / now
    events = detect(c["hist"])
    risk = "LOW" if width < 0.04 else "MEDIUM" if width < 0.08 else "HIGH"
    if any(e["edge"] for e in events): action = "AVOID_CHASING_LONG"
    elif risk == "HIGH": action = "REDUCE_SIZE"
    else: action = "WAIT_FOR_QF_LEVELS"
    return {"trend": "UP" if up else "DOWN", "trendBasis": "1H EMA25 vs EMA99",
            "range24": {"p10": sig(rp24[0]), "p50": sig(rp24[1]), "p90": sig(rp24[2]), "source": "replay", "coverage": 0.79},
            "risk": risk, "riskBasis": "lebar p10-p90 replay 24 jam = " + f"{width * 100:.1f}%",
            "action": action, "events": events,
            "accuracy": {"aiDirection24": 0.535, "replayDirection24": 0.515, "aiBandCoverage24": 0.36, "replayBandCoverage24": 0.79, "n": 594,
                         "note": "Arah 24 jam AI benar 53,5% (hampir lempar koin). Simulasi, bukan ramalan."}}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send(self, code, obj):
        b = json.dumps(obj, separators=(",", ":")).encode()
        self.send_response(code); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path == "/health":
            return self.send(200, {"ok": True, "cached": len(cache), "queue": jobs.qsize(), **stats})
        if u.path != "/vision": return self.send(404, {"ok": False})
        base = "".join(ch for ch in q.get("sym", "").upper() if ch.isalnum())[:20].removesuffix("USDT")
        if not base: return self.send(400, {"ok": False, "msg": "sym"})
        sym = base + "USDT"
        with lock:
            c = cache.get(sym)
            fresh = c and time.time() - c["at"] < (TTL if "error" not in c else 120)
            if not fresh and sym not in pending:
                if jobs.qsize() >= 6: return self.send(503, {"ok": False, "msg": "BUSY"})
                pending[sym] = time.time(); jobs.put(sym)
        if not fresh:
            ahead = jobs.qsize()
            return self.send(202, {"ok": True, "status": "computing", "eta": int((stats["lastSecs"] or 50) * (ahead + 1)), "queue": ahead})
        if "error" in c: return self.send(502, {"ok": False, "msg": c["error"]})
        stats["served"] += 1
        now = c["hist"][-1][4]
        side = -1 if q.get("side", "").upper() == "SHORT" else 1
        res = {"ok": True, "status": "ready", "sym": sym, "t": c["t"], "now": now, "hours": HRS, "secs": c["secs"],
               "nAi": int(c["ai"].shape[0]), "nReplay": int(c["rp"].shape[0]), "model": "Kronos-small 24.7M (MIT)",
               "hist": c["hist"], "ai": {**summary(c["ai"], now, side), "paths": [[sig(v) for v in pth[:, 2]] for pth in c["ai"]]},
               "replay": {**summary(c["rp"], now, side), "paths": [[sig(v) for v in pth[:, 2]] for pth in c["rp"][:300]]}, "summary": scan_summary(c, now)}
        try:
            e1, sl, tp1 = float(q["e1"]), float(q["sl"]), float(q["tp1"])
            if all(map(math.isfinite, (e1, sl, tp1))) and min(e1, sl, tp1) > 0:
                res["levels"] = {"side": "SHORT" if side < 0 else "LONG", "e1": e1, "sl": sl, "tp1": tp1}
                res["ai"]["odds"] = odds(c["ai"], side, e1, sl, tp1); res["replay"]["odds"] = odds(c["rp"], side, e1, sl, tp1)
                a, r = res["ai"]["odds"]["tp1GivenFill"], res["replay"]["odds"]["tp1GivenFill"]
                res["edge"] = round((a - r) * 100, 1) if a is not None and r is not None else None
        except (KeyError, ValueError): pass
        self.send(200, res)


if __name__ == "__main__":
    threading.Thread(target=worker, daemon=True).start()
    print(f"FORGE VISION on 127.0.0.1:{PORT} · {N_AI} AI paths + {N_RP} replay paths x {HRS}h", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
