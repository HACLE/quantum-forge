# Draft worker.js — 2026-11-21

Status: **MENUNGGU PERSETUJUAN** — worker.js asli belum diubah.

## Perubahan
- **Jangan kirim LONG saat tren BTC 1H naik (EMA25 > EMA99)** — Win rate 61% → 64%, profit factor 1.52 → 1.63 (sinyal berkurang ±30%).
- **Skip LONG saat BTC RANGE** — n=732 · in-sample 77% vs 59% · out-of-sample 82% vs 80%

## Lolos uji, perlu ditulis manual
- Filter: hanya ambil sinyal bila "Within 2% of 48h high"
- Filter: hanya ambil sinyal bila "ATR in 0.3-1.6%"
- Filter: hanya ambil sinyal bila "ATR in 0.8-3%"
- Filter: hanya ambil sinyal bila "ATR in 0.5-2.5%"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 40"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 30"
- Filter: hanya ambil sinyal bila "BTC regime (not bear)"
- Filter: hanya ambil sinyal bila "R:R ≥ 1"
- Filter: hanya ambil sinyal bila "R:R ≥ 0.9"
- Filter: hanya ambil sinyal bila "24h ≥ +2%"
- Filter: hanya ambil sinyal bila "Price above EMA25"
- Filter: hanya ambil sinyal bila "Trend up (EMA25 > EMA99)"
- Filter: hanya ambil sinyal bila "Pullback ≥ 2%"
- Filter: hanya ambil sinyal bila "24h ≥ +1%"
- Filter: hanya ambil sinyal bila "24h ≥ +0.5%"
- Filter: hanya ambil sinyal bila "TP1 room ≥ 2%"
- Filter: hanya ambil sinyal bila "TP1 room ≥ 1.5%"
- Filter: hanya ambil sinyal bila "R:R ≥ 0.8"
- Filter: hanya ambil sinyal bila "Funding not crowded"
- Filter: hanya ambil sinyal bila "No negative news on coin"

## Catatan
- Kartu yang terfilter tidak diganti coin lain, jadi satu scan bisa menampilkan kurang dari 6 kartu.

## Diff
```diff
--- /Users/chandra/AI/Quantum Forge/worker.js	2026-11-18 02:09:19
+++ /Users/chandra/AI/Quantum Forge/sim/proposals/worker-draft-2026-11-21.js	2026-11-21 00:00:00
@@ -923,6 +923,8 @@
 
     if (reg && reg.up) continue;   // LAB 2026-11-10: no LONG while BTC 1H trends up (backtest)
     if (Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl)) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses
+    if (reg && reg.up) continue;   // LAB 2026-11-21: no LONG while BTC 1H trends up (backtest)
+    if (reg && reg.name === "RANGE") continue;   // LAB: Skip LONG saat BTC RANGE (n=732, lolos in- & out-of-sample)
     const gL = gradeSignal({ side: "LONG", price, e1, avg, sl, tp1, atrPct, midBB, lowBB, upBB, rank: volRank.get(x.sym) || 999, reg });
     out.push({
       ...gL,
```
