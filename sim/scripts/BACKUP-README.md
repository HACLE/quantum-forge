# Backup & monitoring di Mac mini

## Backup harian (03:30 WIB) — `app.quantumforge.backup`
1. Selalu membuat arsip lokal dulu: `sim/backups-daily/qf-YYYY-MM-DD.tar.gz` (disimpan 14 hari).
   Isi: `sim/data` (state, journal, playbook agent, evolusi, arsip aktivitas, salinan KV), `sim/reports`, `worker.js`.
   Tidak termasuk: `sim/.env` (rahasia) dan `candles.db` (bisa diunduh ulang).
2. Lalu menyalin ke tujuan off-site (disimpan 30 hari).

### Mengatur tujuan off-site
Buat file `sim/backup.conf`:
```
DEST="/Users/chandra/Library/CloudStorage/GoogleDrive-.../My Drive/QuantumForge-backup"
```
Boleh folder cloud apa saja yang tersinkron ke Mac (Google Drive, iCloud Drive, Dropbox, OneDrive) atau disk eksternal.
Kosong = otomatis pakai Google Drive for desktop bila ada.

### Wajib sekali: izin macOS
Sejak 10/11 salinan ke Google Drive gagal dengan "Operation not permitted" — macOS memblokir proses launchd menulis ke folder cloud.
Perbaikan: System Settings → Privacy & Security → Full Disk Access → `+` → tekan Cmd+Shift+G, ketik `/bin/bash` → aktifkan.
Tes manual: `bash sim/scripts/backup-gdrive.sh` lalu lihat `sim/logs/backup.log`.

## Watchdog (tiap 5 menit) — `app.quantumforge.lab-watchdog`
- Arena mati / tidak menulis state → restart otomatis (`launchctl kickstart`, maks 1× per 15 menit).
- Tunnel cloudflared mati → hanya notifikasi macOS, karena tunnel berjalan sebagai service sistem dan restart butuh password admin:
  `sudo launchctl kickstart -k system/com.cloudflare.cloudflared`
- Log: `sim/logs/watchdog.log`. Pasang ulang: `./sim/scripts/install-watchdog.sh`.
