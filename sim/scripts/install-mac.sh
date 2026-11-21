#!/bin/zsh
# Install Agent Arena as a macOS LaunchAgent: starts at login, restarts if it crashes.
#   cd sim && ./scripts/install-mac.sh          (install / reinstall)
#   ./scripts/install-mac.sh uninstall
set -e
LABEL="app.quantumforge.agent-arena"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SIM_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node || true)"

if [[ "$1" == "uninstall" ]]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Removed $LABEL"
  exit 0
fi

[[ -z "$NODE" ]] && { echo "node not found. Install Node 20+ first (brew install node)."; exit 1; }
[[ -f "$SIM_DIR/.env" ]] || { echo "Missing $SIM_DIR/.env — copy .env.example to .env and set ADMIN_PWD."; exit 1; }
mkdir -p "$SIM_DIR/logs" "$HOME/Library/LaunchAgents"

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$SIM_DIR/server.js</string></array>
  <key>WorkingDirectory</key><string>$SIM_DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$SIM_DIR/logs/arena.log</string>
  <key>StandardErrorPath</key><string>$SIM_DIR/logs/arena.err.log</string>
</dict></plist>
EOF

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL -> http://localhost:$(grep -E '^PORT=' "$SIM_DIR/.env" | cut -d= -f2 || echo 8787)"
echo "Logs: $SIM_DIR/logs/"
