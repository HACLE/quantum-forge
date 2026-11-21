#!/bin/zsh
# Watchdog on the Mac mini: checks arena, tunnel, nightly report, disk every 5 min; safe-restarts the arena; macOS notifications.
#   ./scripts/install-watchdog.sh            install / reinstall (runs every 5 min)
#   ./scripts/install-watchdog.sh uninstall
set -e
LABEL="app.quantumforge.lab-watchdog"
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
  <key>ProgramArguments</key><array><string>$NODE</string><string>--no-warnings</string><string>$SIM_DIR/tools/watchdog.mjs</string></array>
  <key>WorkingDirectory</key><string>$SIM_DIR</string>
  <key>StartInterval</key><integer>300</integer><key>RunAtLoad</key><true/>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>$SIM_DIR/logs/watchdog.out.log</string>
  <key>StandardErrorPath</key><string>$SIM_DIR/logs/watchdog.err.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL (every 5 min) -> $SIM_DIR/logs/watchdog.log"
