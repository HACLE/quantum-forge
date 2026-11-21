#!/bin/zsh
# Nightly lab job on the Mac mini: candle archive update + 1-year backtest + report (sim/reports/latest.md).
#   ./scripts/install-nightly.sh            install / reinstall (runs daily 02:30 local time)
#   ./scripts/install-nightly.sh uninstall
set -e
LABEL="app.quantumforge.lab-nightly"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SIM_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
if [[ "$1" == "uninstall" ]]; then launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "Removed $LABEL"; exit 0; fi
mkdir -p "$SIM_DIR/logs" "$SIM_DIR/reports"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>--no-warnings</string><string>$SIM_DIR/tools/nightly.mjs</string></array>
  <key>WorkingDirectory</key><string>$SIM_DIR</string>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>2</integer><key>Minute</key><integer>30</integer></dict>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>$SIM_DIR/logs/nightly.log</string>
  <key>StandardErrorPath</key><string>$SIM_DIR/logs/nightly.err.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL (daily 02:30) -> $SIM_DIR/reports/latest.md"
