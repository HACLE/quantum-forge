# Ringkasan pagi — 2026-11-21

_Ditulis AI lokal (llama3) di Mac mini, tanpa kredit Claude._

Berikut ringkasan pagi dalam Bahasa Indonesia, 5 poin bullet singkat:

• Arena 25 agent memiliki win rate 69.9% dari 452 trade selesai.
• Sinyal QF asli memiliki win rate 50.2% dengan rata-rata +0.56% per trade.
• Sinyal QF LONG memiliki win rate 45.1% dan Sinyal QF SHORT memiliki win rate 58.8%.
• Kronos 40–60% memiliki win rate 42.9% (n kecil) dan Kronos ≥ 60% memiliki win rate 61.8%.
• Filter terbaik adalah Hanya SHORT dengan win rate 70.4% (n 423) dan status LOLOS.

## Fakta (dihitung kode dari data asli)
- Arena 25 agent: win rate 69.9% dari 452 trade selesai.
- Sinyal QF asli (1x): 259 selesai, win rate 50.2%, rata-rata +0.56% per trade.
- Sinyal QF LONG: n 162, win rate 45.1%.
- Sinyal QF SHORT: n 97, win rate 58.8%.
- Kronos 40–60%: n 14, win rate 42.9% (n kecil).
- Kronos < 40%: n 44, win rate 31.8%.
- Kronos ≥ 60%: n 89, win rate 61.8%.
- Sinyal yang sudah dinilai Kronos: 390.
- Review per jam terakhir (2026-11-21T02:00 WIB): skill agent NAIK (87.5% → 100.0%), rumus QF TURUN.
- Uji filter WR (backtest, 3 bulan terakhir): dasar 60.9% (n 843). Filter LOLOS: Hanya SHORT 70.4% n 423; Hanya SHORT + R:R TP1 ≤ 0,45 (TP1 dekat) 76.0% n 171; Hanya SHORT + Skip LONG saat BTC UP 70.4% n 423; Hanya SHORT + ATR 0,6–3% 70.4% n 328; Hanya SHORT + Hanya grade A 69.6% n 112.
- Filter terbaik: Hanya SHORT, WR 70.4% (n 423), status LOLOS.
- Uji 7 ide: SL pindah ke entry setelah TP1 (LOLOS); Kronos sebagai filter (peluang TP1 sebelum SL) (LOLOS (sampel kecil)); Kombinasi: SL ke entry setelah TP1 + R:R TP1 ≥ 0,3 (LOLOS).
- Laporan mingguan 2026-11-15: 8 rule membantu, 5 rule merugikan (n ≥ 30).
- Watchdog hari ini: 3 masalah tercatat.
- Backup lokal terakhir: qf-2026-11-20.tar.gz (23 jam lalu).
