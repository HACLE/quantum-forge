#!/bin/bash
# Installs a launchd job that runs backup-gdrive.sh every day at 03:30 WIB (Mac clock).
# Remove with: ./scripts/install-backup.sh uninstall
set -e
SIM="$(cd "$(dirname "$0")/.." && pwd)"; L=app.quantumforge.backup; P="$HOME/Library/LaunchAgents/$L.plist"
if [ "${1:-}" = "uninstall" ]; then launchctl bootout gui/$(id -u)/$L 2>/dev/null || true; rm -f "$P"; echo "removed $L"; exit 0; fi
mkdir -p "$SIM/logs"
cat > "$P" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$L</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$SIM/scripts/backup-gdrive.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>30</integer></dict>
  <key>StandardOutPath</key><string>$SIM/logs/backup.log</string>
  <key>StandardErrorPath</key><string>$SIM/logs/backup.err.log</string>
</dict></plist>
PL
launchctl bootout gui/$(id -u)/$L 2>/dev/null || true
launchctl bootstrap gui/$(id -u) "$P"
echo "installed $L (daily 03:30) — logs: $SIM/logs/backup.log"
