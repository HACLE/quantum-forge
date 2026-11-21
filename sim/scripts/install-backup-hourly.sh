#!/bin/bash
# Installs a launchd job that runs tools/backup-local.mjs every hour at :07 -> ~/QF-Backups (hourly 48 h, daily 90 days).
# Remove with: ./scripts/install-backup-hourly.sh uninstall
set -e
SIM="$(cd "$(dirname "$0")/.." && pwd)"; L=app.quantumforge.backup-hourly; P="$HOME/Library/LaunchAgents/$L.plist"
if [ "${1:-}" = "uninstall" ]; then launchctl bootout gui/$(id -u)/$L 2>/dev/null || true; rm -f "$P"; echo "removed $L"; exit 0; fi
NODE="$(command -v node || echo /opt/homebrew/bin/node)"
mkdir -p "$SIM/logs"
cat > "$P" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$L</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>--no-warnings</string><string>$SIM/tools/backup-local.mjs</string></array>
  <key>WorkingDirectory</key><string>$SIM</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>StartCalendarInterval</key><dict><key>Minute</key><integer>7</integer></dict>
  <key>StandardOutPath</key><string>$SIM/logs/backup-hourly.log</string>
  <key>StandardErrorPath</key><string>$SIM/logs/backup-hourly.err.log</string>
</dict></plist>
PL
launchctl bootout gui/$(id -u)/$L 2>/dev/null || true
launchctl bootstrap gui/$(id -u) "$P"
echo "installed $L — every hour at :07, backups in ~/QF-Backups"
