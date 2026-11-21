#!/bin/bash
# Rekam 1 klip arena 5 detik (1080x1920) tiap dijalankan; launchd memanggil ini tiap 5 jam.
# Berhenti sendiri setelah 10 klip: reels/arena-5s/arena-5s-XX.mp4
SIM="/Users/chandra/AI/Quantum Forge/sim"; DIR="$SIM/reels/arena-5s"; MAX=10
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
n=$(ls "$DIR"/arena-5s-*.mp4 2>/dev/null | wc -l | tr -d ' ')
if [ "$n" -ge "$MAX" ]; then
  echo "$(date) selesai: $n klip" ; launchctl bootout gui/$(id -u)/app.quantumforge.arena-5s 2>/dev/null; exit 0
fi
i=$(printf "%02d" $((n+1)))
echo "$(date) rekam klip $i"
cd "$SIM" && REEL_DUR=5 REEL_SPECS="$DIR/spec.json" REEL_OUT="$DIR/arena-5s-$i-$(date +%Y%m%d-%H%M).mp4" node tools/reel-rec.mjs arena-5s
