# Hemat kredit Claude — Quantum Forge

Semua kerja berat (backtest, belajar per jam, evolusi harian, skor Kronos, ringkasan pagi) sudah jalan di Mac mini tanpa Claude.
Claude cukup dipakai untuk **keputusan dan perubahan kode**.

## 1 file untuk diserahkan ke Claude
`sim/reports/summary-latest.md` — dibuat tiap malam oleh AI lokal (Ollama llama3), berisi 5 poin + **fakta asli** yang dihitung kode.
Contoh prompt hemat:
> "Baca sim/reports/summary-latest.md. Apa 1 hal yang perlu saya putuskan?"

Jangan minta Claude menghitung ulang win rate / backtest — angkanya sudah ada di file itu, di /lab dan di /recap.

## Kebiasaan yang paling menghemat
1. **Satu sesi baru per tugas.** Percakapan panjang = setiap pesan membawa semua riwayat → makin mahal.
2. **Sebut file yang tepat** ("ubah sim/public/lab.js, kartu Fokus WR") supaya Claude tidak menjelajah seluruh folder.
3. **Model murah untuk hal kecil:** Sonnet/Haiku untuk ganti teks, warna, typo. Opus hanya untuk desain/logika baru.
4. **Gabungkan permintaan kecil jadi satu pesan** daripada lima pesan terpisah.
5. **Cek sendiri dulu:** /lab (ringkasan pagi, Fokus WR, evolusi), /recap (sinyal asli), `reports/weekly-*.md`.
6. Restart arena sendiri tanpa Claude:
   `launchctl kickstart -k gui/$(id -u)/app.quantumforge.agent-arena`
7. Jalankan ringkasan manual kapan saja (gratis, ~20 detik):
   `cd sim && node --no-warnings tools/daily-summary.mjs`
