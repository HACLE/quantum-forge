# Draft worker.js — 2026-11-17

Status: **MENUNGGU PERSETUJUAN** — worker.js asli belum diubah.

## Perubahan
- **Jangan kirim LONG saat tren BTC 1H naik (EMA25 > EMA99)** — Win rate 62% → 64%, profit factor 1.53 → 1.59 (sinyal berkurang ±30%).
- **Skip LONG saat BTC RANGE** — n=1344 · in-sample 40% vs 32% · out-of-sample 88% vs 84%

## Lolos uji, perlu ditulis manual
- Filter: hanya ambil sinyal bila "RSI in 52-72"
- Filter: hanya ambil sinyal bila "Market mood ≥ -0.1"
- Filter: hanya ambil sinyal bila "EMA25 rising"
- Filter: hanya ambil sinyal bila "24h ≥ +0.5%"
- Filter: hanya ambil sinyal bila "Price above EMA25"
- Filter: hanya ambil sinyal bila "24h ≥ +1%"
- Filter: hanya ambil sinyal bila "24h ≥ +2%"
- Filter: hanya ambil sinyal bila "BTC regime (not bear)"
- Filter: hanya ambil sinyal bila "4H trend up (MTF)"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 80"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 25"
- Filter: hanya ambil sinyal bila "No negative news on coin"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 60"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 40"
- Filter: hanya ambil sinyal bila "Funding not crowded"
- Filter: hanya ambil sinyal bila "RSI not overbought"
- Filter: hanya ambil sinyal bila "Volume rank ≤ 30"

## Catatan
- Kartu yang terfilter tidak diganti coin lain, jadi satu scan bisa menampilkan kurang dari 6 kartu.

## Diff
```diff
--- /Users/chandra/AI/Quantum Forge/worker.js	2026-11-16 17:10:17
+++ /Users/chandra/AI/Quantum Forge/sim/proposals/worker-draft-2026-11-17.js	2026-11-17 00:00:00
@@ -921,6 +921,8 @@
 
     if (reg && reg.up) continue;   // LAB 2026-11-10: no LONG while BTC 1H trends up (backtest)
     if (Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl)) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses
+    if (reg && reg.up) continue;   // LAB 2026-11-17: no LONG while BTC 1H trends up (backtest)
+    if (reg && reg.name === "RANGE") continue;   // LAB: Skip LONG saat BTC RANGE (n=1344, lolos in- & out-of-sample)
     const gL = gradeSignal({ side: "LONG", price, e1, avg, sl, tp1, atrPct, midBB, lowBB, upBB, rank: volRank.get(x.sym) || 999, reg });
     out.push({
       ...gL,
```
