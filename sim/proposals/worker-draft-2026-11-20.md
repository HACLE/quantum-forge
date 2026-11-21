# Draft worker.js — 2026-11-20

Status: **MENUNGGU PERSETUJUAN** — worker.js asli belum diubah.

## Perubahan
- **Jangan kirim LONG saat tren BTC 1H naik (EMA25 > EMA99)** — Win rate 64% → 66%, profit factor 1.63 → 1.75 (sinyal berkurang ±30%).

## Lolos uji, perlu ditulis manual
- Filter: hanya ambil sinyal bila "ATR in 0.8-3%"
- Filter: hanya ambil sinyal bila "ATR in 0.3-1.6%"
- Filter: hanya ambil sinyal bila "ATR in 0.5-2.5%"
- Filter: hanya ambil sinyal bila "Within 2% of 48h high"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 25"
- Filter: hanya ambil sinyal bila "RSI in 52-72"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 30"
- Filter: hanya ambil sinyal bila "BTC regime (not bear)"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 60"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 80"
- Filter: hanya ambil sinyal bila "RSI not overbought"
- Filter: hanya ambil sinyal bila "Trend up (EMA25 > EMA99)"
- Filter: hanya ambil sinyal bila "Price above EMA25"
- Filter: hanya ambil sinyal bila "Funding not crowded"
- Filter: hanya ambil sinyal bila "RSI in 38-55"
- Filter: hanya ambil sinyal bila "EMA25 rising"

## Catatan
- Kartu yang terfilter tidak diganti coin lain, jadi satu scan bisa menampilkan kurang dari 6 kartu.

## Diff
```diff
--- /Users/chandra/AI/Quantum Forge/worker.js	2026-11-18 02:09:19
+++ /Users/chandra/AI/Quantum Forge/sim/proposals/worker-draft-2026-11-20.js	2026-11-20 00:00:00
@@ -923,6 +923,7 @@
 
     if (reg && reg.up) continue;   // LAB 2026-11-10: no LONG while BTC 1H trends up (backtest)
     if (Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl)) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses
+    if (reg && reg.up) continue;   // LAB 2026-11-20: no LONG while BTC 1H trends up (backtest)
     const gL = gradeSignal({ side: "LONG", price, e1, avg, sl, tp1, atrPct, midBB, lowBB, upBB, rank: volRank.get(x.sym) || 999, reg });
     out.push({
       ...gL,
```
