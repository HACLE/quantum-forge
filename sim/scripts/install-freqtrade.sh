#!/bin/zsh
# freqtrade DRY-RUN (paper) with QFStrategy on 20 Bybit majors, kept alive by launchd. No exchange keys, no real orders.
#   ./scripts/install-freqtrade.sh            install / reinstall
#   ./scripts/install-freqtrade.sh uninstall
set -e
LABEL="app.quantumforge.freqtrade-paper"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SIM_DIR="$(cd "$(dirname "$0")/.." && pwd)"
FT="$SIM_DIR/freqtrade"
if [[ "$1" == "uninstall" ]]; then launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "Removed $LABEL"; exit 0; fi
grep -q '"dry_run": true' "$FT/user_data/config.json" || { echo "config is not dry_run — refusing"; exit 1; }
mkdir -p "$SIM_DIR/logs"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$FT/.venv/bin/freqtrade</string><string>trade</string><string>--dry-run</string><string>-c</string><string>$FT/user_data/config.json</string><string>--userdir</string><string>$FT/user_data</string><string>-s</string><string>QFStrategy</string><string>--logfile</string><string>$SIM_DIR/logs/freqtrade.log</string></array>
  <key>WorkingDirectory</key><string>$FT</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>Nice</key><integer>5</integer>
  <key>StandardErrorPath</key><string>$SIM_DIR/logs/freqtrade.err.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL (dry-run) -> http://127.0.0.1:8794"
