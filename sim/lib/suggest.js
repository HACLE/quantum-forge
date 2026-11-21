// LAB suggestions: what to build/change in QF to raise accuracy and win rate, ranked by evidence.
// Sources: 1-year backtest (data/backtest-1y.json), weekly sweep (data/sweep.json),
// grade validation (data/grade.json, refreshed every 12h by tools/qf-grade-validate.mjs) and the live journal.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "data", f), "utf8")); } catch (_) { return null; } };
const p = (x, d = 0) => x == null ? "—" : (x * 100).toFixed(d) + "%";
const pp = x => (x >= 0 ? "+" : "") + (x * 100).toFixed(1) + " poin";

let gradeRun = 0;
function refreshGrade() {
  const g = rd("grade.json");
  if ((g && Date.now() - g.at < 12 * 3600000) || Date.now() - gradeRun < 3600000) return;
  gradeRun = Date.now();
  try { spawn(process.execPath, ["--no-warnings", path.join(ROOT, "tools", "qf-grade-validate.mjs"), "365", path.join(ROOT, "data", "grade.json")], { stdio: "ignore", detached: true }).unref(); } catch (_) {}
}

export function suggestions(journalLab) {
  refreshGrade();
  const out = [], add = (prio, title, evidence, action, tag, id) => out.push({ prio, title, evidence, action, tag, id: id || null });
  const bt = rd("backtest-1y.json"), sw = rd("sweep.json"), gr = rd("grade.json");

  if (bt && bt.variants) {
    const V = bt.variants, base = V["v1.5.0 as published (ladder)"], tp1 = V["v1.5.0 as published, all-out TP1"], noL = V["v1.5.0 + skip LONG when BTC up"];
    if (base && tp1 && tp1.wr > base.wr + 0.03)
      add(1, "Tutup semua posisi di TP1 (bukan bertahap TP1→TP3)", `Backtest ${bt.days} hari: win rate ${p(base.wr)} → ${p(tp1.wr)}, profit factor ${base.pf.toFixed(2)} → ${tp1.pf.toFixed(2)}.`, "Jadikan mode TP1 default di kartu sinyal rumus QF; TP2/TP3 hanya sebagai opsi lanjutan.", "exit", "exit-tp1");
    if (base && noL && noL.pf > base.pf + 0.05)
      add(2, "Jangan kirim LONG saat BTC 1H sedang naik kuat", `Win rate ${p(base.wr)} → ${p(noL.wr)}, profit factor ${base.pf.toFixed(2)} → ${noL.pf.toFixed(2)} (sinyal berkurang ±${p(1 - noL.signals / base.signals)}).`, "Tambah filter sisi di handleGlobalScan: skip/turunkan grade LONG ketika EMA25 BTC > EMA99 dan coin sudah jauh di atas EMA.", "filter", "no-long-btc-up");
    const atr = V["v1.5.0, ATR stop 2x"];
    if (base && atr && atr.wr < base.wr - 0.05)
      add(9, "Jangan ganti SL ke ATR 2x", `Win rate turun ${p(base.wr)} → ${p(atr.wr)}. SL 9% tetap lebih baik untuk formula ini.`, "Pertahankan SL sekarang; kecilkan risiko lewat leverage ≤5x.", "risk");
  }
  if (sw && sw.pickRisk && sw.base) {
    const a = sw.base.test, b = sw.pickRisk.test, P = sw.pickRisk.P;
    if (b && a && b.pf > a.pf)
      add(1, `Kandidat v1.5.1: jarak layer ${(P.gap * 100).toFixed(1)}%, SL ${(P.sl * 100).toFixed(0)}%, pullback ×${P.pb}`, `Diuji di 3 bulan terakhir (data yang tidak dipakai memilih): win rate ${p(a.wr)} → ${p(b.wr)}, PF ${a.pf.toFixed(2)} → ${b.pf.toFixed(2)}, drawdown ${p(a.mdd10)} → ${p(b.mdd10)}.` + (sw.pickRisk.holdsUp === false ? " Catatan: setting tetangga kurang stabil — uji di shadow dulu." : ""), "Jalankan sebagai shadow 2–4 minggu di arena; kalau tetap unggul, salin ke rumus QF.", "params");
  }
  if (gr && gr.grade) {
    const G = gr.grade, A = G.A && G.A.tp1, C = G.C && G.C.tp1;
    if (A && C && A.wr < C.wr)
      add(2, "Perbaiki skor A/B/C: sekarang grade A justru paling jarang menang", `Win rate A ${A.wr}% vs C ${C.wr}% — grade A hanya lebih sering ter-entry (fill ${A.fill}% vs ${C.fill}%).`, "Ubah arti grade menjadi 'peluang entry & hasil per sinyal', kecilkan bobot tren BTC & posisi Bollinger, beri label 'hindari' bila R:R TP1 < 0.15.", "grade");
    const rr = gr.factors && gr.factors.rr, low = rr && Object.entries(rr).filter(([k]) => +k <= 8).reduce((s, [, v]) => s + v.n, 0);
    if (low) add(3, "Buang sinyal dengan R:R ke TP1 sangat kecil", `${low} sinyal dengan R:R < 0.25 hampir selalu rugi di backtest.`, "Di rumus QF: jangan tampilkan kartu jika |TP1−avg| / |avg−SL| < 0.15.", "filter", "min-rr");
  }
  for (const s of (journalLab && journalLab.insights) || []) add(5, "Temuan dari jurnal live 25 agent", s, "Cek ulang setelah 100+ trade selesai sebelum diterapkan.", "live");
  if (journalLab && journalLab.rules) for (const r of journalLab.rules.filter(x => x.nTrue >= 20 && x.edge > 0.08).slice(0, 2))
    add(4, `Kondisi menang: "${r.rule}"`, `Win ${p(r.wrTrue)} saat benar vs ${p(r.wrFalse)} saat salah (n=${r.nTrue}, edge ${pp(r.edge)}).`, "Kandidat filter/bobot tambahan di skor sinyal.", "live");
  add(6, "Tambah data yang belum dipakai QF", "Saat ini QF hanya melihat harga 1H/4H. Funding rate, open interest dan order-book imbalance tersedia gratis di Bybit.", "Catat funding & OI di jurnal dulu (sudah ada funding di ctx), lalu ukur edge-nya di tabel 'kondisi menang'.", "data");
  return out.sort((a, b) => a.prio - b.prio);
}
