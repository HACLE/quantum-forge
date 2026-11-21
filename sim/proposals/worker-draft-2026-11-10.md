# Draft worker.js — 2026-11-10

Status: **DISETUJUI 2026-11-10** — disalin ke worker.js (backup: archive/worker-before-draft-2026-11-10.js). Tinggal deploy ke Cloudflare.

## Perubahan
- **Jangan kirim LONG saat tren BTC 1H naik (EMA25 > EMA99)** — Win rate 62% → 66%, profit factor 1.56 → 1.68 (sinyal berkurang ±30%).
- **Buang kartu dengan R:R ke TP1 < 0.15** — 90 sinyal dengan R:R < 0.25 hampir selalu rugi di backtest.

## Catatan
- Kartu yang terfilter tidak diganti coin lain, jadi satu scan bisa menampilkan kurang dari 6 kartu.

## Diff
```diff
--- /Users/chandra/AI/Quantum Forge/worker.js	2026-11-09 23:24:47
+++ /Users/chandra/AI/Quantum Forge/sim/proposals/worker-draft-2026-11-10.js	2026-11-10 02:18:35
@@ -749,6 +749,7 @@
       if (st2 >= st1) st2 = st1 * 0.998;
       const st3 = Math.min(isFinite(x.l) ? x.l : Infinity, low48 || Infinity, st2, st2 * (1 - clamp(0.045, 0.140, atrPct * 2.40)));
       const gS = gradeSignal({ side: "SHORT", price, e1: s1, avg: sAvg, sl: sAvg * (1 + r), tp1: st1, atrPct, midBB, lowBB, upBB, rank: volRank.get(x.sym) || 999, reg });
+      if (Math.abs(st1 - sAvg) / Math.max(1e-12, sAvg * r) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses
       out.push({
         ...gS,
         s: x.base,
@@ -762,6 +763,8 @@
       continue;
     }
 
+    if (reg && reg.up) continue;   // LAB 2026-11-10: no LONG while BTC 1H trends up (backtest)
+    if (Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl)) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses
     const gL = gradeSignal({ side: "LONG", price, e1, avg, sl, tp1, atrPct, midBB, lowBB, upBB, rank: volRank.get(x.sym) || 999, reg });
     out.push({
       ...gL,
@@ -1037,7 +1040,7 @@
   if (chg4h < -0.025 || chg24h < -0.06) name = "CRASH";
   else if (!up && chg24h < -0.015) name = "DOWN";
   else if (up && chg24h > 0.01) name = "UP";
-  return { name, chg4h, chg24h };
+  return { name, chg4h, chg24h, up };
 }
 
 async function recordHistory(env, k, data) {
```
