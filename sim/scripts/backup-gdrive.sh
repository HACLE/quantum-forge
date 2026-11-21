#!/bin/bash
# Daily off-site backup of the arena/LAB data (state, journal, playbooks, reports, evolution logs, KV copy).
# 1) always writes a dated .tar.gz to a LOCAL folder first (sim/backups-daily, keeps 14)
# 2) then copies it to the off-site destination set in sim/backup.conf (DEST="..."), keeps 30 there.
#    If DEST is empty, it falls back to Google Drive for desktop ("My Drive/QuantumForge-backup").
# Secrets (sim/.env) are NOT backed up. candles.db is skipped (re-downloadable).
# See sim/scripts/BACKUP-README.md for setup (macOS needs "Full Disk Access" for /bin/bash to write into CloudStorage).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; SIM="$ROOT/sim"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
node "$SIM/tools/kv-backup.mjs" || echo "$(date) kv backup failed (see above)" >&2
DEST=""; [ -f "$SIM/backup.conf" ] && source "$SIM/backup.conf"
if [ -z "${DEST:-}" ]; then
  DRIVE="$(ls -d "$HOME"/Library/CloudStorage/GoogleDrive-*/"My Drive" 2>/dev/null | head -1 || true)"
  [ -n "$DRIVE" ] && DEST="$DRIVE/QuantumForge-backup"
fi
STAMP="$(TZ=Asia/Jakarta date +%Y-%m-%d)"
LOCAL="$SIM/backups-daily"; mkdir -p "$LOCAL"
tar -czf "$LOCAL/qf-$STAMP.tar.gz" -C "$ROOT" --exclude 'sim/data/candles.db*' --exclude '*.tmp' --exclude 'sim/data/backups' sim/data sim/reports worker.js 2>/dev/null \
  || { echo "$(date) local archive failed" >&2; exit 1; }
ls -1t "$LOCAL"/qf-*.tar.gz | tail -n +15 | while read -r f; do rm -f "$f"; done
echo "$(date) local backup ok → $LOCAL/qf-$STAMP.tar.gz ($(du -h "$LOCAL/qf-$STAMP.tar.gz" | cut -f1))"
if [ -z "${DEST:-}" ]; then echo "$(date) no off-site DEST set (sim/backup.conf) and no Google Drive found — local copy only" >&2; exit 2; fi
mkdir -p "$DEST" 2>/dev/null
if cp "$LOCAL/qf-$STAMP.tar.gz" "$DEST/"; then
  ls -1t "$DEST"/qf-*.tar.gz 2>/dev/null | tail -n +31 | while read -r f; do rm -f "$f"; done
  echo "$(date) off-site backup ok → $DEST/qf-$STAMP.tar.gz"
else
  echo "$(date) off-site copy to $DEST FAILED (macOS permission?) — give /bin/bash Full Disk Access, see BACKUP-README.md. Local copy is safe." >&2; exit 3
fi
