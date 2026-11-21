#!/bin/zsh
# Talent Scout -> Academy nightly job on the Mac mini. PAPER / backtest only, never touches worker.js.
#   ./scripts/install-academy.sh            install / reinstall (runs every hour, 24/7, and once at load)
#   ./scripts/install-academy.sh uninstall
# Runs academy-nightly.mjs (generate + walk-forward backtest candidates) then academy-promote.mjs
# (checks whether any graduate ALSO shows a live edge in the Scout Tower arena; writes /lab proposal data).
set -e
LABEL="app.quantumforge.academy"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SIM_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
if [[ "$1" == "uninstall" ]]; then launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "Removed $LABEL"; exit 0; fi
mkdir -p "$SIM_DIR/logs" "$SIM_DIR/data/academy"
cat > "$SIM_DIR/scripts/academy-run.sh" <<SH
#!/bin/zsh
cd "$SIM_DIR"
"$NODE" --no-warnings tools/academy-nightly.mjs
"$NODE" --no-warnings tools/academy-promote.mjs
SH
chmod +x "$SIM_DIR/scripts/academy-run.sh"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$SIM_DIR/scripts/academy-run.sh</string></array>
  <key>WorkingDirectory</key><string>$SIM_DIR</string>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>$SIM_DIR/logs/academy.log</string>
  <key>StandardErrorPath</key><string>$SIM_DIR/logs/academy.err.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL (tiap jam, 24/7; hari Scout tetap dihitung 1x per hari kalender) -> sim/data/academy/latest.json, lihat di /academy"
echo "Jalankan sekali sekarang untuk tes: $SIM_DIR/scripts/academy-run.sh"
