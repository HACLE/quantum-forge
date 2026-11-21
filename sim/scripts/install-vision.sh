#!/bin/zsh
# FORGE VISION engine on the Mac mini (Kronos-small + replay), localhost:8792, kept alive by launchd.
#   ./scripts/install-vision.sh            install / reinstall
#   ./scripts/install-vision.sh uninstall
set -e
LABEL="app.quantumforge.forge-vision"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SIM_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PY="$SIM_DIR/kronos/.venv/bin/python"
if [[ "$1" == "uninstall" ]]; then launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "Removed $LABEL"; exit 0; fi
mkdir -p "$SIM_DIR/logs"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$PY</string><string>-W</string><string>ignore</string><string>$SIM_DIR/kronos/vision_server.py</string></array>
  <key>WorkingDirectory</key><string>$SIM_DIR</string>
  <key>EnvironmentVariables</key><dict><key>HF_HUB_OFFLINE</key><string>1</string><key>HF_HUB_DISABLE_TELEMETRY</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$SIM_DIR/logs/vision.log</string>
  <key>StandardErrorPath</key><string>$SIM_DIR/logs/vision.err.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL -> http://127.0.0.1:8792/health"
