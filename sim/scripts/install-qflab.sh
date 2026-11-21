#!/bin/bash
# QF accuracy lab on the Mac mini (no Claude, never touches worker.js; output = /lab proposals only).
#  - qflab-monitor : every hour at :17 → 7-day accuracy vs backtest (data/lab/accuracy.json, alert in /lab + status)
#  - qflab-nightly : 01:30 → SHORT search + Optuna walk-forward (300 trials), Nice 15 + low-priority IO
# Usage: bash sim/scripts/install-qflab.sh      Remove: launchctl bootout gui/$(id -u)/app.quantumforge.qflab-{monitor,nightly}
set -e
SIM="$(cd "$(dirname "$0")/.." && pwd)"; LA="$HOME/Library/LaunchAgents"; NODE="$(command -v node)"; mkdir -p "$LA" "$SIM/logs"
[ -x "$SIM/.venv/bin/python" ] || { python3 -m venv "$SIM/.venv"; "$SIM/.venv/bin/pip" install -q optuna; }
cat > "$SIM/scripts/qflab-nightly.sh" <<SH
#!/bin/bash
cd "$SIM"; echo "== \$(date) =="
"$NODE" --no-warnings tools/qf-short-search.mjs
"$SIM/.venv/bin/python" tools/qf-optuna.py 300
"$NODE" --no-warnings tools/qf-gap.mjs 30
"$NODE" --no-warnings tools/qf-accuracy-monitor.mjs
SH
chmod +x "$SIM/scripts/qflab-nightly.sh"
mk() { # id, program-args-xml, calendar-xml
cat > "$LA/app.quantumforge.$1.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>app.quantumforge.$1</string>
<key>ProgramArguments</key><array>$2</array>
<key>WorkingDirectory</key><string>$SIM</string>
<key>StartCalendarInterval</key>$3
<key>Nice</key><integer>15</integer><key>LowPriorityIO</key><true/><key>ProcessType</key><string>Background</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>$(dirname "$NODE"):/usr/bin:/bin</string></dict>
<key>StandardOutPath</key><string>$SIM/logs/$1.log</string><key>StandardErrorPath</key><string>$SIM/logs/$1.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/app.quantumforge.$1" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$LA/app.quantumforge.$1.plist"; echo "✓ app.quantumforge.$1"
}
mk qflab-monitor "<string>$NODE</string><string>--no-warnings</string><string>$SIM/tools/qf-accuracy-monitor.mjs</string>" "<dict><key>Minute</key><integer>17</integer></dict>"
mk qflab-nightly "<string>/bin/bash</string><string>$SIM/scripts/qflab-nightly.sh</string>" "<dict><key>Hour</key><integer>1</integer><key>Minute</key><integer>30</integer></dict>"
echo "Selesai. Cek: node sim/tools/status.mjs · log: sim/logs/qflab-*.log"
